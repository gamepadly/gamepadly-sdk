---
title: 安装
description: 通过 npm 安装 @gamepadly/sdk，或在单个 HTML 文件中从 CDN 直接加载，无需构建。
sidebar:
  order: 1
---

## npm

```bash
npm install @gamepadly/sdk
# 或
pnpm add @gamepadly/sdk
```

这个包只提供 ESM，自带 TypeScript 类型，**零运行时依赖**。各功能拆分在独立的子路径里，打包工具只会打包你实际导入的部分：

| 导入路径 | 用途 |
| :--- | :--- |
| `@gamepadly/sdk` | 核心：玩家、输入、动作映射、触觉、扳机、灯条、体感、触控板 |
| `@gamepadly/sdk/bridge` | 用手柄驱动现有的键盘鼠标游戏 |
| `@gamepadly/sdk/loop` | 固定步长游戏循环、自适应像素比的画布与资源清理工具 |
| `@gamepadly/sdk/game` | 可移植小游戏契约、参考宿主与测试用模拟 SDK |
| `@gamepadly/sdk/diagnostics` | 自建手柄检测工具（圆度、漂移、回弹） |
| `@gamepadly/sdk/audio` | 在任意 `AudioContext` 上播放与分路采样 |
| `@gamepadly/sdk/mic` | 麦克风吹气检测与音量电平 |
| `@gamepadly/sdk/link` | 可选的 L2 DualSense 四声道音频 |
| `@gamepadly/sdk/browser` | 以上全部打成一个浏览器 ESM 文件 |

## 单个 HTML 文件，无需构建

在 module 脚本中从 CDN 加载浏览器单文件包：

```html
<script type="module">
  import { createGamepadly } from 'https://esm.sh/@gamepadly/sdk@0.6.0/browser';

  const hub = createGamepadly();
  // ...
</script>
```

请在地址里固定版本号，避免以后的新版本改变你的页面。所有[在线示例](/sdk/docs/zh/examples)都是这样写成的单个 HTML 文件。

## 浏览器要求

- **安全上下文。** Gamepad API 和 WebHID 只能在 HTTPS（或 `localhost`）下使用。
- **WebHID 需要用户手势。** `hub.connectWebHID()` 会打开浏览器的设备选择框，必须在点击事件里调用，不能在页面加载时调用。
- **按下按键后才有输入。** 玩家在页面上按下手柄按键之前，浏览器不会暴露已连接的手柄。在
  `p1.input.getState().connected` 变为 true 之前，请显示“按任意键”之类的提示。

浏览器与操作系统的支持情况见[兼容性](/sdk/docs/zh/compatibility)。
