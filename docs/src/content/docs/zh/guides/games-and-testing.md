---
title: 游戏与测试
description: 按照 @gamepadly/sdk/game 契约编写可移植网页游戏，用 createGameHost 管理多人与软重置，并通过模拟手柄完成无硬件单元测试。
sidebar:
  order: 9
---

`@gamepadly/sdk/game` 在游戏和承载它的页面之间定义了一个小契约。按照它编写的游戏可以在任何宿主里运行，测试时可以把宿主换成模拟手柄。

## 编写游戏

```ts
import { defineGame } from '@gamepadly/sdk/game';
import { createCanvasStage, createGameLoop } from '@gamepadly/sdk/loop';

export default defineGame({
  manifest: { id: 'my-game', maxPlayers: 1 },
  mount(container, sdk) {
    const stage = createCanvasStage(container);
    const actions = sdk.createActions({ actions: { fire: ['r2', 'Space'] } });

    const loop = createGameLoop({
      fixedStep: 1 / 60,
      onUpdate(_dt, now) {
        actions.update(sdk.input.getState(), now);
        if (actions.justPressed('fire')) sdk.haptics.playPreset('recoil');
      },
      onRender() {
        stage.ctx.clearRect(0, 0, stage.width, stage.height);
      },
    });
    loop.start();

    return {
      reset() {
        // 可选的软重置钩子：原地重开一局，无需销毁重建 Canvas 或 WebGL 上下文。
      },
      unmount() {
        loop.dispose();
        stage.dispose();
      },
    };
  },
});
```

`sdk` 提供活动玩家的 `input`、`haptics`、`triggers`、`audio` 和 `lightbar`，以及用于本地多人的 `players.get(n)`、`createActions()`、`createMicBlowSensor()`、保存最高分的 `storage`（首次读取后会缓存到内存，在 60 fps 循环里读取也不会反复读 `localStorage`）和 `locale`。通过 `sdk` 创建的动作映射和传感器会随游戏一起释放。

## 运行游戏

```ts
import { createGameHost } from '@gamepadly/sdk/game';
import game from './my-game';

const host = createGameHost({ gameId: 'my-game', locale: 'en' });
const instance = await game.mount(container, host.sdk);

connectButton.onclick = () => host.hub.connectWebHID();

// 之后
instance.unmount();
host.dispose();
```

默认情况下，标签页隐藏或失去焦点时，宿主会静音手柄的输入和输出，并与同一网站的其他标签页协调，确保只有一个游戏在控制手柄（`pauseWhenUnfocused`、`tabChannelName`）。

## 不用硬件测试

```ts
import { describe, expect, it } from 'vitest';
import { createMockGameSDK } from '@gamepadly/sdk/game';
import game from './my-game';

describe('my-game', () => {
  it('fires with R2 and plays voice-coil haptics on a DualSense', async () => {
    const sdk = createMockGameSDK({ gameId: 'my-game', locale: 'en', players: [{ brand: 'sony' }] });
    const instance = await game.mount(document.createElement('div'), sdk);

    sdk.mockPlayers[0].state.r2 = 1; // 按下 R2
    expect(sdk.haptics.playPreset('recoil')).toBe('4ch_vcm');

    instance.unmount();
  });
});
```

`mockPlayers[n].state` 就是 `input.getState()` 返回的可修改输入快照，直接设置摇杆、扳机和 `buttons` 即可。每个模拟品牌都报告真实的能力和触觉路由：`'sony'` 走 `'4ch_vcm'`，`'nintendo'` 走 `'hd_rumble'`，`'xbox'` 走 `'impulse_triggers'`，`'generic'` 走 `'dual_rumble'`。传入 `tier` 可以测试更受限的环境，比如 `'dualsense_hid_only'`；传入 `players: []` 则只有键盘。

测试要在 `jsdom` 或 `happy-dom` 这样的 DOM 环境里运行。

## 循环工具

| 工具 | 用途 |
| :--- | :--- |
| `createGameLoop({ fixedStep, onUpdate, onRender })` | 与屏幕刷新率无关的固定步长更新，限制帧间隔，标签页隐藏时暂停，`step(now)` 用于确定性测试 |
| `createCanvasStage(container, options)` | 填满容器的 canvas，跟踪尺寸变化，并限制设备像素比 |
| `createDisposables()` | 收集监听器、定时器和清理函数，按相反顺序释放 |

想看基于这套契约运行的完整实例，可以直接体验 [Gamepadly 手柄小游戏](https://gamepadly.com/zh/mini-games)。
