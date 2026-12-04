---
title: 快速开始
description: 用 @gamepadly/sdk 为新的网页游戏接入手柄输入、自适应扳机与触觉反馈。
sidebar:
  order: 2
---

本页为一个新游戏搭建输入层：移动、同时支持手柄 / 键盘 / 鼠标的开火键、DualSense 自适应扳机，以及在所有其他手柄上自动降级的触觉反馈。如果你已有一个键盘游戏，请看[改造键盘游戏](/sdk/docs/zh/start/retrofit-keyboard-game)。

## 1. 创建 hub

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly();
const p1 = hub.player(0); // P1；hub.player(1) 是 P2，以此类推
```

`createGamepadly()` 会监听手柄的插拔，并在页面关闭时复位扳机与震动。这一步不会弹出任何授权，属于 L0 档，支持浏览器能识别的所有手柄。

## 2. 把输入映射成动作

```ts
const actions = p1.createActions({
  actions: {
    fire: ['r2', 'Space', 'MouseLeft'],
    jump: ['south', 'KeyW', 'ArrowUp'],
  },
  axes: {
    moveX: { stick: 'lx', negativeKeys: ['KeyA', 'ArrowLeft'], positiveKeys: ['KeyD', 'ArrowRight'] },
  },
});
```

每个动作列出所有能触发它的输入：手柄按键、扳机、摇杆方向、键盘 `event.code` 和鼠标按键。`south` 指所有手柄上位于最下方的那个面键（Xbox 的 A、PlayStation 的 Cross、Nintendo 的 B）。

## 3. 在游戏循环里读取动作

```ts
import { createGameLoop } from '@gamepadly/sdk/loop';

const loop = createGameLoop({
  fixedStep: 1 / 60,
  onUpdate(dt, now) {
    actions.update(p1.input.getState(), now);

    player.x += actions.axis('moveX') * SPEED * dt;
    if (actions.justPressed('jump')) player.jump();
    if (actions.justPressed('fire')) {
      const tier = p1.haptics.playPreset('recoil', { pan: 0.4 });
      // tier 告诉你实际用了哪种输出：'4ch_vcm' | 'hd_rumble' | 'impulse_triggers' | 'dual_rumble' | 'none'
    }
  },
  onRender() {
    draw();
  },
});
loop.start();
```

`createGameLoop` 是可选的，也可以在你已有的循环里调用 `actions.update()`。

## 4. 提供 WebHID 升级

```ts
connectButton.addEventListener('click', () => hub.connectWebHID());

const syncTriggers = () => p1.triggers.applyPreset('weapon', 'right');
syncTriggers();
hub.onCapabilitiesChange(syncTriggers);
```

`connectWebHID()` 必须在点击事件里调用。玩家选中 DualSense 后，hub 会把它升级到 L1：自适应扳机、陀螺仪、触控板与灯条。扳机效果只有在 WebHID 连接建立后才会生效，所以要在 `onCapabilitiesChange` 里重新设置。在其他手柄上，`applyPreset` 不会产生任何效果。

## 5. 清理

```ts
function destroy() {
  loop.dispose();
  actions.dispose();
  hub.dispose(); // 停止震动，并复位所有手柄的扳机与灯条
}
```

游戏卸载时一定要清理。扳机效果如果没有复位，会一直留在手柄上。

## 下一步

- [触觉反馈](/sdk/docs/zh/guides/haptics)与[自适应扳机](/sdk/docs/zh/guides/adaptive-triggers)列出了全部预设（英文）。
- [游戏与测试](/sdk/docs/zh/guides/games-and-testing)介绍如何在 CI 中不接手柄测试这些代码（英文）。
- [示例](/sdk/docs/zh/examples)里有可以直接复制的完整单文件页面。
