---
title: 虚拟掌机外壳
description: 用零依赖的 Shadow DOM 虚拟掌机外壳包裹任意网页游戏，横屏自动切换 Switch 分体握把、竖屏切换 Pocket 布局，零遮挡游戏画面。
sidebar:
  order: 12
---

`@gamepadly/sdk/handheld` 用零依赖的 Shadow DOM 虚拟掌机外壳包裹游戏容器，不遮挡游戏画面。游戏节点原封不动地保留在标准 `<slot>` 里，触控按键根据屏幕方向自动排布在画面两侧（横屏 `'switch'` 分体握把）或下方（竖屏 `'pocket'` 掌机布局）。

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { mountHandheld } from '@gamepadly/sdk/handheld';

const hub = createGamepadly();
const p1 = hub.player(0);

const shell = mountHandheld(container, {
  target: hub,
  layout: 'auto', // 横屏用 'switch'，竖屏用 'pocket'
  theme: 'graphite', // 'graphite' | 'classic' | 'midnight'
  labelStyle: 'nintendo', // 'nintendo' | 'standard' | 'numbered'
});

// 连上实体手柄时自动收起虚拟掌机：
const syncShell = () => shell.setEnabled(hub.getSlots().length === 0);
syncShell();
hub.onCapabilitiesChange(syncShell);

// 退出时清理：
function destroy() {
  shell.dispose();
  hub.dispose();
}
```

虚拟掌机的输入会直接融合进 `hub.active` 和 `hub.player(0)`，不会污染 `hub.getSlots()` 的实体手柄列表。已有的 `createActions()` 或 `createKeyMouseBridge()` 代码无需改动就能直接读取。

## 声明式自定义元素

如果更习惯在 HTML 里配置，可以注册 `<gamepadly-handheld>` 自定义元素：

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { defineHandheldElement } from '@gamepadly/sdk/handheld';

defineHandheldElement();

const hub = createGamepadly();
const el = document.querySelector('gamepadly-handheld') as
  | (HTMLElement & { attachTarget(target: typeof hub | null): void })
  | null;
el?.attachTarget(hub);
```

```html
<gamepadly-handheld theme="classic" layout="auto" label-style="nintendo">
  <canvas id="game"></canvas>
  <div slot="bezel">Score: 0</div>
</gamepadly-handheld>
```

带 `slot="bezel"` 的子节点会放在屏幕边框下方的细工具栏里。`theme`、`layout`、`label-style`、`disabled`、`fullscreen`、`inject-gamepad-api` 属性变化时会实时同步到外壳。

## 高亮常用按键与线性扳机

告诉外壳游戏实际用到了哪些按键和摇杆，未用到的按键会自动降低对比度但仍可按下。开启 `analogTriggers` 会在 `ZL` / `ZR`（`L2` / `R2`）上显示上下滑动提示，按住后垂直拖动就能在 `1.0` 到 `0.0` 之间线性调节扳机行程：

```ts
import { mountHandheld } from '@gamepadly/sdk/handheld';

const shell = mountHandheld(container, {
  target: hub,
  activeControls: {
    activeButtons: ['south', 'east', 'l1'],
    activeAxes: ['leftStick', 'r2'],
    analogTriggers: true,
  },
});

// 切到菜单或不同场景时动态更新高亮：
shell.setActiveControls({
  activeButtons: ['up', 'down', 'south'],
});
```

`activeButtons` 高亮游戏操作键，同时支持位置别名（`south`、`east`、`west`、`north`）与 SDK 基础按键名（`cross`、`circle`、`square`、`triangle`、`l1`、`r1`、`l2Btn`、`r2Btn`、`up`、`down`、`left`、`right`）。系统小药丸（`−` / `+`）保持中性样式且始终可点按。

## 常用配置

| 选项 | 可选值 | 默认值 |
| :--- | :--- | :--- |
| `layout` | `'auto'`、`'switch'`（横屏分体握把）、`'pocket'`（竖屏掌机） | `'auto'` |
| `theme` | `'graphite'`、`'classic'`、`'midnight'` | `'graphite'` |
| `labelStyle` | `'nintendo'`（`L / ZL`、`X / Y / A / B`）、`'standard'`（`LT / LB`、`Y / X / B / A`）、`'numbered'`（`L2 / L1`） | `'nintendo'` |
| `enabled` | `true` 显示掌机外壳；`false` 折叠为透明 `<slot>` 透传，不会卸载内部游戏 | `true` |
| `fullscreen` | `true` 移除外框圆角并适配安全区，用于 `100vw x 100dvh` 全屏容器 | `false` |
| `haptics` | 按键触感反馈：安卓走 `navigator.vibrate()`，iOS 17.4+ 走 WebKit Taptic 轻触 | `true` |
| `injectGamepadApi` | 同时注入浏览器标准 `navigator.getGamepads()`，供未接入 SDK 的第三方游戏使用 | `false` |
| `onUserGesture` | 触控区手势回调，适合在移动端同步解锁 Web Audio | `undefined` |
| `onLayoutChange` | 横竖屏实际布局在 `'switch'` 和 `'pocket'` 之间切换时触发 | `undefined` |

每个外观选项在返回的句柄上都有对应的运行时方法（`setEnabled`、`setLayout`、`setTheme`、`setLabelStyle`、`setFullscreen`、`setActiveControls`）。

## 移动端音频解锁与触感协作

如果游戏用 `@gamepadly/sdk/link` 播放合成音效或样本，可以把 `onUserGesture` 接到 `audio.unlockPcOutputSync()`，在 iOS Safari 和 Chrome iOS 的首次点击里同步解锁 Web Audio：

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { mountHandheld } from '@gamepadly/sdk/handheld';
import { createLinkAudio } from '@gamepadly/sdk/link';

const audio = createLinkAudio();
const hub = createGamepadly({ audio });

const shell = mountHandheld(container, {
  target: hub,
  onUserGesture: () => {
    audio.unlockPcOutputSync();
  },
});
```

在安卓浏览器上，虚拟按键的短促触感会与 SDK 的 `'mobile_vibrate'` 游戏振动协调，按下虚拟按键不会打断正在播放的爆炸或扫频效果。移动端浏览器支持已实现、尚未覆盖全部机型实测，详见[兼容性矩阵](/sdk/zh/compatibility)。

## 接入未引入 SDK 的第三方游戏

传入 `injectGamepadApi: true` 后，虚拟掌机会通过浏览器标准的 `navigator.getGamepads()` 暴露给第三方 HTML5 游戏。实体手柄保留各自槽位，调用 `shell.dispose()` 会干净地恢复原始 `navigator.getGamepads()`：

```ts
import { mountHandheld } from '@gamepadly/sdk/handheld';

const shell = mountHandheld(container, {
  injectGamepadApi: true,
});
```

如果你想自己绘制触控界面但复用 SDK 的输入融合，可以用 `createHandheldController()` 创建无界面控制器，并通过 `hub.attachVirtualInput(controller)` 挂到 hub 上。

## 下一步

- [虚拟掌机在线示例](/sdk/zh/examples#虚拟掌机外壳)：单文件体验横屏 Switch / 竖屏 Pocket 布局、主题切换、透传模式与 `navigator.getGamepads()` 注入。
- [触觉反馈](/sdk/zh/guides/haptics)：了解 `'mobile_vibrate'` 移动端回退与跨品牌触觉预设路由。
- [音频与麦克风](/sdk/zh/guides/audio-and-mic)：iOS 同步解锁 Web Audio 与音频样本播放。
- [`@gamepadly/sdk/handheld` API 参考](/sdk/api/sdk/handheld)：完整导出函数、选项与类型定义。
