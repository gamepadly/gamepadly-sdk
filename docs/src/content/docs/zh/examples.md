---
title: 示例
description: 四个完整的 @gamepadly/sdk 单文件 HTML 示例，内置模拟模式，托管在 gamepadly.com 与 GitHub Pages。
---

每个示例都是**一个 HTML 文件**，从 CDN 加载 SDK，不需要构建，也不需要伴侣软件。打开源码复制下来就能运行。手边没有手柄？每个示例都内置了模拟模式。

这些文件也原样托管在 GitHub Pages 上，地址与仓库的 `examples/` 目录一一对应。

## 触觉演练场

![模拟 DualSense 的触觉演练场：触觉预设按钮、左右声像滑块、扳机预设与灯条颜色](../../../assets/example-playground.png)

试用每个触觉预设并调节左右声像，设置 DualSense 扳机效果与灯条颜色，查看每种手柄实际走的触觉通道。折叠面板里还有可选的 L2 四声道音频。

- 在线：[gamepadly.com/sdk/examples/playground](https://gamepadly.com/sdk/examples/playground)
- GitHub Pages：[gamepadly.github.io/gamepadly-sdk/examples/playground.html](https://gamepadly.github.io/gamepadly-sdk/examples/playground.html)
- 源码：[`examples/playground.html`](https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/playground.html)

## 键盘游戏改造

![以手柄模式运行的键盘街机射击小游戏](../../../assets/example-bridge-arcade.png)

一个只支持键盘的 Canvas 射击小游戏。bridge 用约 20 行代码加上了摇杆移动、DualSense 扳机阻力，以及按射击和命中位置左右声像的触觉，没有改动游戏主循环。这些代码就是源码里单独标注出来的一个 `<script>` 块。

- 在线：[gamepadly.com/sdk/examples/bridge-arcade](https://gamepadly.com/sdk/examples/bridge-arcade)
- GitHub Pages：[gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html](https://gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html)
- 源码：[`examples/bridge-arcade.html`](https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/bridge-arcade.html)

## 虚拟掌机外壳

![横屏 Switch 风格 Shadow DOM 虚拟掌机外壳包裹画布游戏，带线性 ZR 扳机提示与底部边框条](../../../assets/example-handheld.png)

用 `@gamepadly/sdk/handheld` 零遮挡包裹任意网页游戏容器。可在线切换横屏 Switch 分体握把与竖屏 Pocket 布局、三套工业主题、折叠透传模式，以及可选的 `navigator.getGamepads()` 标准手柄注入。参见[虚拟掌机外壳指南](/sdk/zh/guides/handheld)。

- 在线：[gamepadly.com/sdk/examples/handheld](https://gamepadly.com/sdk/examples/handheld)
- GitHub Pages：[gamepadly.github.io/gamepadly-sdk/examples/handheld.html](https://gamepadly.github.io/gamepadly-sdk/examples/handheld.html)
- 源码：[`examples/handheld.html`](https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/handheld.html)

## 手柄诊断

![模拟两个摇杆的诊断示例：圆度轨迹、正常的左摇杆和漂移的右摇杆](../../../assets/example-diagnostics.png)

基于 `@gamepadly/sdk/diagnostics` 自建的手柄检测页：原始轴数值、360° 圆度轨迹、静置漂移、原生频率 WebHID 原始数据包遥测（`onRawInput()`）、按键回弹，以及按已连接手柄品牌显示按键名的测试清单。

- 在线：[gamepadly.com/sdk/examples/diagnostics](https://gamepadly.com/sdk/examples/diagnostics)
- GitHub Pages：[gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html](https://gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html)
- 源码：[`examples/diagnostics.html`](https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/diagnostics.html)
