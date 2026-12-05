---
title: 开发新游戏
description: 用 @gamepadly/sdk 搭建新网页游戏的输入层，让每个动作都能用手柄、键盘和鼠标触发，并加上触觉反馈、DualSense 自适应扳机和一个不接手柄也能运行的测试。
sidebar:
  order: 3
---

自己写游戏的输入代码时，绑定动作而不是按键：每个动作列出所有能触发它的手柄按键、键盘按键和鼠标按键，游戏每帧问一次“玩家跳了吗？”。这一页搭建这样一个输入层，包含移动、开火键、触觉反馈、自适应扳机和测试。要给已有的游戏加手柄？先看 [5 分钟接入手柄](/sdk/zh/start/add-controller)。

## 1. 创建 hub

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly();
const p1 = hub.player(0); // 1P；hub.player(1) 是 2P，最多四名玩家
```

每个页面创建一个 hub。它跟踪手柄的插拔，并在页面关闭时复位震动和扳机。不会弹出授权框：浏览器通过 Gamepad API 暴露的所有手柄都能直接用。

## 2. 把输入映射成动作

```ts
const actions = p1.createActions({
  actions: {
    fire: ['r2', 'Space', 'MouseLeft'],
    jump: ['south', 'KeyW', 'ArrowUp'],
    pause: ['start', 'Escape'],
  },
  axes: {
    moveX: { stick: 'lx', negativeKeys: ['KeyA', 'ArrowLeft'], positiveKeys: ['KeyD', 'ArrowRight'] },
  },
});
```

一个绑定可以是按键名（`south` 在 Xbox 上是 A，在 PlayStation 上是叉键，在 Nintendo 上是 B；见[按键与布局](/sdk/zh/guides/buttons-and-layouts)）、模拟扳机（`l2`、`r2`）、摇杆方向（`lx+`、`ly-` 等）、`KeyboardEvent.code`，或者 `MouseLeft` / `MouseRight` / `MouseMiddle`。

## 3. 在循环里读取动作

```ts
import { createGameLoop } from '@gamepadly/sdk/loop';

const SPEED = 240;
const player = { x: 0, jump() {}, fire() {} };

const loop = createGameLoop({
  fixedStep: 1 / 60,
  onUpdate(dt, now) {
    actions.update(p1.input.getState(), now); // 每次更新调用一次，在读取动作之前

    player.x += actions.axis('moveX') * SPEED * dt; // -1..1，摇杆或按键
    if (actions.justPressed('jump')) player.jump();
    if (actions.justPressed('fire')) {
      player.fire();
      p1.haptics.playPreset('recoil', { pan: 0.3 }); // 返回实际播放的输出
    }
  },
  onRender() {
    // 绘制
  },
});
loop.start();
```

`createGameLoop` 是可选的：在你已有的任何循环里调用 `actions.update()` 都可以，比如 Three.js 的 `renderer.setAnimationLoop` 回调或 Phaser 场景的 `update`。`axis()` 带一个小死区，原始摇杆值在 `p1.input.getState()` 里。

## 4. 告诉玩家该按什么

玩家按下按键之前，浏览器会隐藏手柄。在手柄出现之前显示一条提示，并按玩家手里手柄上印的名字来称呼按键：

```ts
import { getButtonLabel } from '@gamepadly/sdk';

function renderHint() {
  const brand = p1.getCapabilities().identity.brand;
  hint.textContent = p1.input.getState().connected
    ? `${getButtonLabel('south', brand)} 跳跃，${getButtonLabel('r2Btn', brand)} 开火` // "A … RT" 或 "Cross … R2"
    : '按手柄上任意键开始';
}
renderHint();
hub.onCapabilitiesChange(renderHint);
```

## 5. 提供主机特性

DualSense 的自适应扳机、陀螺仪和触摸板，以及 Switch Pro 的 HD 震动，需要在桌面版 Chrome 或 Edge 里授权一次 WebHID。浏览器只会在点击后打开设备选择框：

```ts
connectButton.hidden = !('hid' in navigator);
connectButton.addEventListener('click', () => void hub.connectWebHID());
void hub.reconnectAuthorized(); // 之前授权过的手柄不会再弹窗

const applyTriggers = () => p1.triggers.applyPreset('weapon', 'right');
applyTriggers();
hub.onCapabilitiesChange(applyTriggers); // WebHID 连接后扳机效果才会生效
```

在没有自适应扳机的手柄上，这些调用什么也不做，所以同一份代码到处都能跑。

## 6. 不用手柄测试

```ts
import { expect, it } from 'vitest';
import { createMockPlayerHandle } from '@gamepadly/sdk/game';

it('jumps on the south button and fires with haptics', () => {
  const pad = createMockPlayerHandle({ brand: 'sony' });
  const actions = pad.createActions({
    actions: { jump: ['south', 'Space'], fire: ['r2', 'MouseLeft'] },
  });

  pad.state.buttons.cross = true; // south
  pad.state.r2 = 1;
  actions.update(pad.input.getState(), 16);

  expect(actions.justPressed('jump')).toBe(true);
  expect(actions.justPressed('fire')).toBe(true);
  expect(pad.haptics.playPreset('recoil')).toBe('4ch_vcm'); // 带四声道音频的 DualSense
});
```

`createMockPlayerHandle({ brand })` 为 `'sony'`、`'xbox'`、`'nintendo'` 和 `'generic'` 提供贴近真机的能力，测试在纯 Node 下运行。按可移植游戏契约编写的游戏也可以用 `createMockGameSDK()`：见[游戏与测试](/sdk/zh/guides/games-and-testing)。

## 7. 清理

```ts
function destroy() {
  loop.dispose();
  actions.dispose();
  hub.dispose(); // 停止震动，复位所有手柄的扳机和灯条
}
```

在 React 里，在 `useEffect` 中创建 hub，并在它的清理函数里调用 `destroy()`。开发模式下 StrictMode 会把 effect 执行两次，在 effect 之外创建的东西会多泄漏出一个 hub。

## 下一步

- [触觉反馈](/sdk/zh/guides/haptics)和[自适应扳机](/sdk/zh/guides/adaptive-triggers)列出了所有预设。
- [多名玩家](/sdk/zh/guides/multiplayer)介绍 2P 到 4P 和热插拔。
- [示例](/sdk/zh/examples)里有可以直接复制的完整单文件页面。
