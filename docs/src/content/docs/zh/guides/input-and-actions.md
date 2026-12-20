---
title: 输入与动作
description: 读取零死区原始手柄状态，或用 createActions() 将手柄、键盘与鼠标融合映射为命名动作、长按连发菜单操作及模拟轴输入。
sidebar:
  order: 1
---

## 动作映射

`createActions()` 把手柄、键盘和鼠标合并成有名字的动作。游戏代码只需要问“玩家跳了吗？”，不用分别检查三种输入设备。

```ts
const actions = p1.createActions({
  actions: {
    jump: ['south', 'Space'],
    fire: ['r2', 'MouseLeft'],
    pause: ['start', 'Escape'],
    aimUp: ['ry-'],
  },
  axes: {
    moveX: { stick: 'lx', negativeKeys: ['KeyA'], positiveKeys: ['KeyD'] },
    moveY: { stick: 'ly', negativeButtons: ['up'], positiveButtons: ['down'], negativeKeys: ['KeyW'], positiveKeys: ['KeyS'] },
  },
});
```

可以绑定的输入：

| 类型 | 示例 |
| :--- | :--- |
| 按键名 | `'south'`、`'east'`、`'l1'`、`'r3'`、`'up'`、`'start'`（见[按键与布局](/sdk/zh/guides/buttons-and-layouts)） |
| 模拟扳机 | `'l2'`、`'r2'`（超过 `analogThreshold` 算按下，默认 `0.45`） |
| 摇杆方向 | `'lx+'`、`'lx-'`、`'ly+'`、`'ly-'`、`'rx+'`、`'rx-'`、`'ry+'`、`'ry-'` |
| 键盘 | 任意 `KeyboardEvent.code`：`'Space'`、`'KeyW'`、`'ArrowLeft'` |
| 鼠标 | `'MouseLeft'`、`'MouseRight'`、`'MouseMiddle'` |

每帧调用一次 `actions.update(p1.input.getState(), now)`，然后读取：

```ts
actions.justPressed('jump'); // 只在按下的第一帧为 true
actions.isPressed('fire');
actions.justReleased('fire');
actions.action('fire'); // { pressed, justPressed, justReleased, heldMs, repeated, value }，value 为 0..1（扳机按下深度）
actions.repeated('jump'); // 按下时为 true，按住时会反复触发：用于菜单
actions.axis('moveX'); // -1..1，取摇杆、按键和键盘中最强的那个
```

`repeated()` 在按下 400 ms 后开始重复触发，之后每 100 ms 一次；可以在映射里用 `repeat: { delayMs, intervalMs }` 修改。`ignoreHeldOnStart: true` 让创建映射时已经按住的动作在放开之前不会触发。玩家可以在游戏运行时用 `getBindings()`、`setBindings()` 和 `lastPressed()` 改键。[手柄体验](/sdk/zh/guides/controller-ux)介绍了菜单和改键界面的写法。

轴上的摇杆默认有 `0.08` 的死区，可以在轴上设置 `deadzone` 修改；`invert: true` 会反转符号。

默认情况下，动作映射在 `window` 上监听键盘和鼠标事件，并对空格、方向键和 Tab 调用 `preventDefault()`（焦点在表单里时除外），这样页面不会滚动。源自可编辑表单（`<input>`、`<textarea>`、`<select>`、`contentEditable`，包括 Shadow DOM 内）的按键和点击会被自动忽略，获得焦点的交互控件（`<button>`、`<a>`、`<summary>`）也保留原生的空格和回车激活行为，同时不影响游戏里的 `Escape` 暂停键。传 `attachWindowListeners: false`、`mouseTarget` 或 `preventDefaultKeys: false` 可以改变监听行为。

如果游戏打开弹窗或切走焦点时可能拦住 `keyup`，可以调用 `actions.clearHeld()`：它会清空按住的键鼠状态和长按计时器，但保留 DOM 监听；在 `clearHeld()` 或失焦期间仍被按住的实体手柄按键也会保持边沿抑制，松开前不会再次触发 `justPressed()` 或 `repeated()`。

## 原始状态

`p1.input.getState()` 返回一个 `UnifiedInputState` 快照，所有手柄的结构都一样：

```ts
const s = p1.input.getState();
s.connected; // 玩家在页面上按下按键之前为 false
s.source; // 'webhid' | 'gamepad' | 'keyboard_mouse' | 'none'
s.lx; s.ly; s.rx; s.ry; // -1..1，原始值，没有死区
s.l2; s.r2; // 0..1
s.buttons.cross; // SDK 按键名，见“按键与布局”
s.gyro; s.accel; s.touch; s.touch2; s.battery; // 通过 WebHID 连接时才有
s.mapping; // 'standard' | 'nonstandard' | 'custom' | 'hid' | 'none'
```

摇杆是原始值，没有任何软件死区。检测工具需要这样，但游戏通常不需要。自己处理一下：

```ts
const x = p1.input.applyDeadzone(s.lx, 0.12);
```

## 多名玩家

`hub.player(1)` 是 P2，`hub.player(2)` 是 P3，依此类推。每个句柄都有自己的 `input`、`haptics`、`triggers` 和 `createActions()`。见[多名玩家](/sdk/zh/guides/multiplayer)。
