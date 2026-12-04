---
title: 5 分钟给游戏接入手柄
description: 用十来行代码让已有的键盘鼠标网页游戏支持 Xbox、PlayStation 和 Switch 手柄，不用改游戏代码；再加上触觉反馈，以及一个不接手柄也能运行的测试。
sidebar:
  label: 5 分钟接入手柄
  order: 1
---

你的游戏已经能用键盘玩。读完这一页，它还能用 Xbox、PlayStation 和 Switch 手柄玩，游戏里发生事情时手柄会震动，
并且有一个不接手柄也能通过的测试来证明这一切。游戏本身的代码不用改：`@gamepadly/sdk/bridge` 读取手柄，
然后按下游戏本来就在监听的按键。

:::tip[在用编程 Agent？]
把这句提示词交给它，它会按同样的步骤来做：
`Read https://gamepadly.com/sdk/llms.txt, then add controller support to this game with @gamepadly/sdk.`
详见[配合 AI Agent 使用](/sdk/zh/start/ai-agents)。
:::

## 1. 安装

```bash
npm install @gamepadly/sdk
```

不用打包工具？在 `<script type="module">` 里从 `https://esm.sh/@gamepadly/sdk@0.6.0/browser` 导入即可。
详见[安装](/sdk/zh/start/installation)。

## 2. 找到游戏读取键盘的方式

在游戏代码里搜索 `keydown`，记下两件事：

1. **它读取哪些按键**，比如方向键和空格，或者 WASD、J 和 K。
2. **它在哪里监听**。这是最容易出错的一步：

| 游戏代码里写的是 | 传给桥接模块的参数 |
| :--- | :--- |
| `window.addEventListener('keydown', …)` | 不用传（默认目标就是 `window`） |
| `document.addEventListener('keydown', …)` | `keyTarget: document` |
| `canvas.addEventListener('keydown', …)` | `keyTarget: canvas` |

桥接模块在 `keyTarget` 上派发事件，事件从那里向上冒泡：在 `document` 上派发的事件也会到达 `window` 上的监听器，
但在 `window` 上派发的事件永远到不了 `document`。拿不准的话，用 `keyTarget: document`，两种情况都能覆盖。

事件同时带有 `code`、`key` 和 `keyCode`，游戏检查哪一个都没关系。

## 3. 把手柄映射到这些按键

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({
  player: hub,
  keyTarget: document,
  profile: {
    name: 'My game',
    keys: {
      up: 'KeyW',
      down: 'KeyS',
      left: 'KeyA',
      right: 'KeyD', // 十字键
      'ly-': 'KeyW',
      'ly+': 'KeyS',
      'lx-': 'KeyA',
      'lx+': 'KeyD', // 左摇杆
      south: 'Space', // Xbox 的 A、PlayStation 的叉键、Nintendo 的 B
      west: 'KeyJ', // X / 方块 / Y
      r2: { code: 'KeyK', threshold: 0.3 }, // 右扳机，按下超过 30%
      start: 'Escape',
    },
  },
});
bridge.start();
```

每一项把一个手柄输入映射到一个 [`KeyboardEvent.code`](https://developer.mozilla.org/zh-CN/docs/Web/API/KeyboardEvent/code)。
输入可以是按位置命名的按键（`south`、`east`、`west`、`north`、`l1`、`r1`、`start`、`select`，十字键
`up` / `down` / `left` / `right`；见[按键与布局](/sdk/guides/buttons-and-layouts)），模拟扳机 `l2` / `r2`，
以及摇杆方向 `lx-`、`lx+`、`ly-`（上）、`ly+`（下），右摇杆同理。值也可以是一条规则
`{ code, threshold, repeatMs, hapticOnPress }`，或者一个数组，一次按下多个键。

如果游戏刚好用的是下面某种布局，可以直接用内置配置：

| `profile` | 按下的按键 |
| :--- | :--- |
| `'platformer'` | 方向键；south → 空格，west → Z，east → X，R2 → Shift，start → Escape |
| `'arcade-4way'` | 带自动连发的方向键，适合格子和益智游戏；south → 空格，east → Escape，start → Enter |
| `'racing'` | 左右方向键转向，R2 → ArrowUp，L2 → ArrowDown；south → 空格，west → Shift，start → Escape |
| `'twin-stick'` | WASD；south → 空格，west → R，start → Escape；右摇杆移动虚拟鼠标光标，R2 / L2 点击 |

### 用鼠标瞄准的游戏

在配置里加上 `pointer`，右摇杆就会移动一个虚拟光标，并发送指针和鼠标事件：

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({
  player: hub,
  keyTarget: document,
  pointerTarget: canvas, // 游戏监听鼠标事件的元素
  onCursorUpdate: (cursor) => drawCrosshair(cursor.x, cursor.y),
  profile: {
    name: 'My shooter',
    keys: { 'lx-': 'KeyA', 'lx+': 'KeyD', 'ly-': 'KeyW', 'ly+': 'KeyS' },
    pointer: { stick: 'right', clickButton: 'r2', secondaryClickButton: 'l2' },
  },
});
```

## 4. 让游戏里的事件可以被感觉到

按键只告诉桥接模块玩家做了什么。要让玩家感受到游戏里发生了什么，在游戏自己处理受击、射击、拾取的地方调用
`triggerHaptic`：

```ts
function onPlayerHit(fromLeft: boolean) {
  bridge.triggerHaptic('heavy_impact', { pan: fromLeft ? -0.6 : 0.6 });
}
function onCoin() {
  bridge.triggerHaptic('click');
}
```

`pan` 的范围是 `-1`（左）到 `1`（右）。可以从这些预设开始：

| 时机 | 预设 |
| :--- | :--- |
| 菜单和界面 | `'click'`、`'ratchet'` |
| 射击 | `'recoil'` |
| 受到伤害 | `'heavy_impact'` |
| 撞墙 | `'wall_hit'` |
| 冲刺或加速 | `'boost'` |
| 无效操作 | `'error_buzz'` |

每次调用都会选用手柄最好的输出，并返回实际播放的是哪一路。详见[触觉反馈](/sdk/guides/haptics)。

## 5. 告诉玩家该按什么

在玩家按下按键之前，浏览器不会把手柄暴露给页面。所以在手柄出现之前显示一条提示，并按玩家手里手柄上印的名字来称呼按键：

```ts
import { getButtonLabel } from '@gamepadly/sdk';

function renderControllerHint() {
  const connected = hub.getSlots().length > 0;
  const brand = hub.active.getCapabilities().identity.brand; // 'xbox' | 'sony' | 'nintendo' | ...
  hint.textContent = connected
    ? `按 ${getButtonLabel('south', brand)} 跳跃` // "A"、"Cross" 或 "B"
    : '按手柄上任意键开始';
}
renderControllerHint();
hub.onCapabilitiesChange(renderControllerHint);
```

## 6. 可选：DualSense 扳机和 Switch Pro HD 震动

通过标准 Gamepad API，所有手柄都能用，也都有震动。DualSense 的自适应扳机、陀螺仪和触摸板，以及 Switch Pro
手柄的 HD 震动，需要在桌面版 Chrome 或 Edge 里授权一次 WebHID。浏览器只会在点击后弹出设备选择框，所以要提供一个按钮：

```ts
connectButton.hidden = !('hid' in navigator);
connectButton.addEventListener('click', () => void hub.connectWebHID());
void hub.reconnectAuthorized(); // 重新连接玩家之前授权过的手柄，不会弹窗
```

在配置里加上扳机效果，桥接模块运行时会自动应用：

```ts
bridge.setProfile({
  name: 'My game',
  keys: { south: 'Space', r2: { code: 'KeyK', threshold: 0.3 } },
  triggers: { right: 'weapon' }, // 一道会被压穿的阻力墙，像扣扳机
});
```

所有效果见[自适应扳机](/sdk/guides/adaptive-triggers)。

## 7. 不用手柄测试

`createMockPlayerHandle()` 是一个用代码按键的假手柄。下面的测试在纯 Node 下用 Vitest 或 Jest 运行，不需要浏览器环境：

```ts
import { describe, expect, it } from 'vitest';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';
import { createMockPlayerHandle } from '@gamepadly/sdk/game';

describe('controller support', () => {
  it('presses Space for the south button and arrows for the left stick', () => {
    const pad = createMockPlayerHandle({ brand: 'xbox' });
    const target = new EventTarget();
    const pressed: string[] = [];
    target.addEventListener('keydown', (e) => pressed.push((e as KeyboardEvent).code));

    const bridge = createKeyMouseBridge({
      player: pad,
      profile: 'platformer',
      keyTarget: target,
      pointerTarget: null,
      autoRaf: false, // 用 tick() 驱动，而不是 requestAnimationFrame
    });
    bridge.start();

    pad.state.buttons.cross = true; // 模拟状态用基础名：south 是 `cross`
    bridge.tick(1 / 60, 16);
    pad.state.lx = -1;
    bridge.tick(1 / 60, 32);

    expect(pressed).toEqual(['Space', 'ArrowLeft']);
    expect(bridge.triggerHaptic('heavy_impact')).toBe('impulse_triggers'); // Xbox 手柄实际播放的输出
    bridge.dispose();
  });
});
```

模拟状态里的基础名：`cross`（south）、`circle`（east）、`square`（west）、`triangle`（north）、`options`（start）、
`create`（select）。摇杆是 `lx`、`ly`、`rx`、`ry`，范围 `-1` 到 `1`；扳机是 `l2`、`r2`，范围 `0` 到 `1`。

## 8. 清理

如果游戏可以不刷新页面就被销毁（单页应用的路由切换、React 组件卸载、重新开始），要释放所有资源：

```ts
bridge.dispose(); // 松开按住的键，复位扳机
hub.dispose(); // 停止震动，复位所有手柄
```

正常关闭页面时，SDK 会自动复位震动和扳机。

## 下一步

- [配合 AI Agent 使用](/sdk/zh/start/ai-agents)：给编程 Agent 的提示词和项目规则。
- [开发新游戏](/sdk/zh/start/quick-start)：自己写的代码里，动作映射比模拟按键更灵活。
- [键盘游戏示例](/sdk/zh/examples#键盘游戏改造)：一个 HTML 文件里的完整前后对比。
