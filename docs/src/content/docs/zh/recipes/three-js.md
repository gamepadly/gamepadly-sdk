---
title: 在 Three.js 中接入手柄
description: 用 @gamepadly/sdk 给 Three.js 游戏接入手柄。左摇杆或 WASD 移动，右摇杆转动镜头，在 renderer.setAnimationLoop 里读取输入，按事件在屏幕上的位置设置触觉声像，最后清理资源。
sidebar:
  label: Three.js
  order: 1
---

这一页给一个 Three.js 场景接入手柄：左摇杆（或 WASD）让玩家相对镜头移动，右摇杆（或左右方向键）转动镜头，下方的面键（或空格）跳跃，落地时手柄震动。键盘照常可用，SDK 也不依赖 Three.js。

```bash
npm install @gamepadly/sdk three
```

## 完整代码

```ts
import * as THREE from 'three';
import { createGamepadly } from '@gamepadly/sdk';

// 1. 输入：每个页面一个 hub，以及游戏读取的动作。
const hub = createGamepadly();
const p1 = hub.player(0);
const actions = p1.createActions({
  actions: {
    jump: ['south', 'Space'], // Xbox 的 A、PlayStation 的叉键、Switch 的 B
  },
  axes: {
    moveX: { stick: 'lx', negativeButtons: ['left'], positiveButtons: ['right'], negativeKeys: ['KeyA'], positiveKeys: ['KeyD'] },
    moveZ: { stick: 'ly', negativeButtons: ['up'], positiveButtons: ['down'], negativeKeys: ['KeyW'], positiveKeys: ['KeyS'] },
    turn: { stick: 'rx', negativeKeys: ['ArrowLeft'], positiveKeys: ['ArrowRight'] },
  },
});

// 2. 场景：一块地面和一个可以移动的方块。
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 3));
scene.add(new THREE.GridHelper(40, 40));
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
const player = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x0a84ff }));
player.position.y = 0.5;
scene.add(player);

// 3. 游戏循环。Three.js 传入的帧时间以毫秒为单位。
const UP = new THREE.Vector3(0, 1, 0);
const CAMERA_OFFSET = new THREE.Vector3(0, 4, 8);
const move = new THREE.Vector3();
let yaw = 0;
let velocityY = 0;
let last = performance.now();

renderer.setAnimationLoop((time) => {
  const dt = Math.min(0.05, (time - last) / 1000);
  last = time;
  actions.update(p1.input.getState(), time); // 每帧一次，在读取动作之前

  yaw -= actions.axis('turn') * 2.5 * dt;
  // 摇杆向上推得到 -1，在 Three.js 里就是向前（-Z）。再旋转到跟随镜头的方向。
  move.set(actions.axis('moveX'), 0, actions.axis('moveZ')).clampLength(0, 1).applyAxisAngle(UP, yaw);
  player.position.addScaledVector(move, 6 * dt);

  const onGround = player.position.y <= 0.5;
  if (actions.justPressed('jump') && onGround) velocityY = 7;
  velocityY -= 20 * dt;
  player.position.y += velocityY * dt;
  if (player.position.y < 0.5) {
    // 落地：落得越重，震动越强。
    if (velocityY < -3) p1.haptics.playPreset('heavy_impact', { intensity: Math.min(1, -velocityY / 10) });
    player.position.y = 0.5;
    velocityY = 0;
  }

  camera.position.copy(CAMERA_OFFSET).applyAxisAngle(UP, yaw).add(player.position);
  camera.lookAt(player.position);
  renderer.render(scene, camera);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
```

## 在动画循环里读取输入

`renderer.setAnimationLoop()` 是读取输入的合适位置：它每显示一帧运行一次，并且在 WebXR 里也会继续运行，而 `requestAnimationFrame` 在那里会停止。在回调开头调用一次 `actions.update()`，传入回调的 `time`，它是以毫秒为单位的 `performance.now()` 时间戳。

`justPressed()` 只在按下后的那一次更新里为 true，所以要每帧读取。如果游戏用固定步长跑物理，就在固定步长里更新动作，否则按键可能落在一个没有执行物理步的帧里。 [`@gamepadly/sdk/loop`](/sdk/zh/start/quick-start#3-在循环里读取动作) 的 `createGameLoop()` 会替你处理好。

## 摇杆、镜头和鼠标

- 手柄摇杆向上是 `-1`。Three.js 里向前是 `-Z`，所以 `ly` 直接映射到 `moveZ`，不用反转。
- `axis()` 返回 -1 到 1，已经合并了按键并带有 0.08 的死区。乘上 `dt`，让速度不受帧率影响。如果磨损的摇杆让镜头漂移，调高这个轴的 `deadzone`。
- 鼠标视角不是动作。保留你现有的指针锁定代码，把它的移动量加到同一个 `yaw` 上：

```ts
let yaw = 0;
renderer.domElement.addEventListener('click', () => renderer.domElement.requestPointerLock());
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement) yaw -= e.movementX * 0.003;
});
```

## 按事件发生的位置设置声像

每个触觉调用都接受 `pan`，范围从 -1（左）到 1（右）。对于 3D 世界里的事件，把它的位置投影到屏幕上：投影后的 `x` 已经在 -1 到 1 之间。

```ts
import * as THREE from 'three';

const projected = new THREE.Vector3();
function panOf(object: THREE.Object3D, camera: THREE.Camera): number {
  projected.setFromMatrixPosition(object.matrixWorld).project(camera);
  return THREE.MathUtils.clamp(projected.x, -1, 1);
}

// 屏幕左边发生爆炸，玩家在手柄左边感觉到：
p1.haptics.playPreset('heavy_impact', { pan: panOf(explosion, camera) });
```

在有四声道音频的 DualSense 上，声像在两个音圈之间移动；在其他手柄上，它调整左右马达之间的力度分配。所有预设见[触觉反馈](/sdk/zh/guides/haptics)。

## 清理

```ts
function destroy() {
  renderer.setAnimationLoop(null);
  actions.dispose();
  hub.dispose(); // 停止所有手柄的震动并复位扳机
  renderer.dispose();
}
```

游戏的页面或视图被移除时调用 `destroy()`。用 Vite 时，也要在 `import.meta.hot.dispose()` 里调用它，否则每次热更新都会多出一个 hub。

## 下一步

- [开发新游戏](/sdk/zh/start/quick-start)介绍了按键提示、“按任意键”提示、DualSense 自适应扳机，以及不接手柄也能运行的测试。这些在 Three.js 游戏里都可以原样使用。
- 在用 React Three Fiber？按 [React](/sdk/zh/recipes/react) 配方创建 hub，并在 `useFrame` 里读取动作。
