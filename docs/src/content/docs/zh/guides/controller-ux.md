---
title: 手柄体验
description: 让网页游戏用手柄玩起来顺手：提示玩家按键、显示玩家手柄上的按键名、手柄断开时暂停、用按住的方向键操作菜单，以及让玩家改键并保存设置。
sidebar:
  order: 3
---

读到手柄输入只是一半。这一页讲玩家接下来会注意到的事：游戏有没有告诉他们该按什么、手柄没电时会不会出问题、菜单能不能用手柄操作、不喜欢的按键能不能换。所有代码片段里的 `hub` 和 `p1` 都来自[开发新游戏](/sdk/zh/start/quick-start)。

## 提示玩家按一下按键

在玩家按下手柄上的按键之前，浏览器不会把手柄暴露给页面。在那之前，告诉玩家：

```ts
function renderHint() {
  const connected = p1.input.getState().connected;
  hint.textContent = connected ? '' : '按手柄上任意键开始';
}
renderHint();
hub.onCapabilitiesChange(renderHint);
```

键盘玩家可以不理这条提示，所以它要小，也不要因为它挡住游戏。

## 显示玩家手柄上的按键名

同一个位置的按键，在 Xbox 上是 A，在 PlayStation 上是叉键，在 Nintendo 上是 B。按玩家手里的手柄称呼按键，玩家换手柄时更新提示：

```ts
import { getButtonLabel } from '@gamepadly/sdk';

function renderPrompts() {
  const brand = p1.getCapabilities().identity.brand;
  jumpPrompt.textContent = `${getButtonLabel('south', brand)} 跳跃`;
  firePrompt.textContent = `${getButtonLabel('r2', brand)} 开火`; // RT、R2 或 ZR
}
renderPrompts();
hub.onCapabilitiesChange(renderPrompts);
```

## 手柄断开时暂停

手柄随时可能断开：没电、线被拔掉、蓝牙超出范围。这时应该暂停游戏，而不是让角色继续跑：

```ts
let hadController = false;

hub.onCapabilitiesChange(({ slots }) => {
  if (slots.length > 0) {
    hadController = true;
  } else if (hadController) {
    pauseGame('手柄已断开。重新连接，或者继续用键盘玩。');
  }
});
```

`hadController` 让从没用过手柄的玩家不会被暂停。多名玩家时要逐个检查，见[多名玩家](/sdk/zh/guides/multiplayer#手柄断开时)。

## 菜单

菜单需要单独的动作映射，方向在按住时要能连续触发。`repeated()` 在按下时为 true，400 ms 后再触发一次，之后每 100 ms 一次，所以按住向下可以匀速滚过一个列表：

```ts
const menu = p1.createActions({
  actions: {
    up: ['up', 'ly-', 'ArrowUp'],
    down: ['down', 'ly+', 'ArrowDown'],
    confirm: ['south'], // 回车和空格本来就会点击获得焦点的按钮
    back: ['east', 'Escape'],
  },
});
const items = Array.from(document.querySelectorAll<HTMLButtonElement>('#menu button'));

function updateMenu() {
  // 从当前获得焦点的按钮开始，这样 Tab 键和鼠标也照常可用。
  let index = Math.max(0, items.indexOf(document.activeElement as HTMLButtonElement));
  if (menu.repeated('down')) index = (index + 1) % items.length;
  if (menu.repeated('up')) index = (index + items.length - 1) % items.length;
  if (index !== items.indexOf(document.activeElement as HTMLButtonElement)) items[index]?.focus();

  if (menu.justPressed('confirm')) items[index]?.click();
  if (menu.justPressed('back')) closeMenu();
}
```

菜单项用真正的 `<button>` 元素，在它们之间移动焦点。这样浏览器会画出焦点框，读屏软件能跟上，键盘和鼠标也不用额外写代码。`confirm` 不要绑定回车和空格：按钮获得焦点时，浏览器已经会把它们变成一次点击，再绑定就会点两次。

### 从菜单进入游戏

开始游戏的按键，往往也是跳跃键。如果菜单一关闭游戏就读取动作，它会看到下方的面键正被按住，于是第一帧就跳了起来。有两种办法避免：

- 每帧更新所有动作映射，包括当前不读取的那些。这样游戏开始读取时，这次按下已经算作“按住中”：

  ```ts
  function frame(now: number) {
    const state = p1.input.getState();
    menu.update(state, now);
    actions.update(state, now);
    if (menuOpen) updateMenu();
    else updateGame();
    requestAnimationFrame(frame);
  }
  ```

- 或者，如果游戏的动作映射是在游戏开始时才创建的，传入 `ignoreHeldOnStart: true`。创建时正被按住的动作会保持松开状态，直到玩家放开。
- 如果游戏进行中弹出宿主弹窗或浮层并可能拦截 `keyup`，调用 `actions.clearHeld()` 可以清掉残留按键与连发计时器，同时让此刻仍被按住的手柄键在放开前保持抑制。

## 让玩家改键

有些玩家想把跳跃换到另一个键上，或者必须这样才能玩。动作映射可以在游戏运行时修改绑定，并把绑定以普通数据的形式交给你保存：

```ts
import { getButtonLabel, isControllerBinding, type ActionBinding } from '@gamepadly/sdk';

type Action = 'jump' | 'fire';
const SAVE_KEY = 'my-game:bindings';

const actions = p1.createActions<Action>({
  actions: { jump: ['south', 'Space'], fire: ['r2', 'KeyJ'] },
});
const saved = localStorage.getItem(SAVE_KEY);
if (saved) actions.setBindings(JSON.parse(saved));

let remapping: Action | null = null;
let listening = false;

function startRemap(action: Action) {
  remapping = action;
  listening = false;
  remapPrompt.textContent = `请为 ${action} 按一个手柄键或键盘键，按 Escape 取消。`;
}

// 改键期间，每帧在 actions.update() 之后调用一次，代替菜单和游戏代码。
function updateRemap() {
  if (!remapping) return;
  if (!listening) {
    listening = true; // 跳过一帧：打开这个界面的点击、回车或按键不算选择
    return;
  }
  const input = actions.lastPressed();
  if (!input || input.startsWith('Mouse')) return;
  if (input !== 'Escape') {
    // 只替换手柄这一侧或只替换键盘这一侧，另一侧继续可用。
    const kept = actions.getBindings().actions[remapping].filter((b) => isControllerBinding(b) !== isControllerBinding(input));
    actions.setBindings({ actions: { [remapping]: [input, ...kept] } });
    localStorage.setItem(SAVE_KEY, JSON.stringify(actions.getBindings()));
  }
  remapping = null;
  remapPrompt.textContent = '';
}

function bindingLabel(binding: ActionBinding): string {
  return getButtonLabel(binding, p1.getCapabilities().identity.brand); // 'Cross'、'RT'；键盘键保持 'KeyJ'
}
```

动作映射替你处理了这些：

- `lastPressed()` 报告最近一次 `update()` 里新按下的输入：按位置命名的按键（`'south'`、`'east'`……）、`'l2'` / `'r2'`、摇杆方向（`'lx-'`……）、键盘键码或鼠标按键。示例跳过了改键界面打开的那一帧，并忽略鼠标按键，所以打开界面的那次点击、回车或按键永远不会被当成新绑定。
- 调用 `setBindings()` 之后，这个动作会保持松开，直到新按键被放开，所以用来选键的那一下不会同时让角色跳起来。
- `setBindings()` 会忽略映射里没有声明的动作，所以旧版本游戏保存的绑定也能正常加载。改了名字的动作会回到默认绑定。

移动也可以这样改，在 `setBindings()` 里传 `axes` 即可。再提供一个“恢复默认”：删掉保存的绑定，重新创建动作映射。

## 检查清单

- 检测到手柄之前显示“按任意键”提示，并且不挡住键盘玩家。
- 提示使用玩家手柄上的按键名，换手柄时随之更新。
- 游戏中手柄断开时会暂停。
- 菜单可以用十字键和左摇杆操作，按住时连续移动，键盘和鼠标照常可用。
- 关闭菜单不会触发游戏里的动作。
- 玩家可以改键，游戏会记住。
- 触觉只用在重要时刻，而不是每一帧都震：见[触觉反馈](/sdk/zh/guides/haptics)。
