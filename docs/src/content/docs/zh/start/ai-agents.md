---
title: 配合 AI 编程 Agent 使用
description: 用 Claude Code、Cursor、Codex、GitHub Copilot 或任何能读取网址的编程 Agent 给网页游戏加上手柄支持：提示词、项目规则和验收清单。
sidebar:
  label: 配合 AI Agent 使用
  order: 2
---

编程 Agent 几分钟就能做出一个能玩的网页游戏，但几乎从不加手柄支持。让它先读 [`llms.txt`](/sdk/llms.txt)，
一页专门写给 Agent 的说明，它就能一次加好：什么情况用哪个 API、可以直接复制的代码、要避开的坑，以及一个不接手柄也能运行的测试。

## 提示词

```text
Read https://gamepadly.com/sdk/llms.txt, then add controller support to this game with @gamepadly/sdk. Keep keyboard and mouse working, add haptics to the main game events, and write a test that runs without a controller.
```

中文版：

```text
阅读 https://gamepadly.com/sdk/llms.txt，然后用 @gamepadly/sdk 给这个游戏加上手柄支持。保持键盘和鼠标照常可用，给主要的游戏事件加上触觉反馈，并写一个不接手柄也能运行的测试。
```

大多数游戏用这一句就够了。

## 针对具体目标的提示词

### 键盘游戏，改动最小

```text
阅读 https://gamepadly.com/sdk/llms.txt。用 @gamepadly/sdk 的桥接模块（Recipe A）让这个键盘游戏可以用手柄玩，不要改游戏的输入代码。先确认它在哪里监听 keydown：如果是 canvas 之类的元素，把它作为 keyTarget 传入。
```

### 新游戏

```text
阅读 https://gamepadly.com/sdk/llms.txt。用 @gamepadly/sdk 的 createActions() 搭建这个游戏的输入层，让每个动作都能用手柄、键盘和鼠标触发。
```

### 主机般的手感

```text
阅读 https://gamepadly.com/sdk/llms.txt。给受击、射击和拾取加上触觉反馈，再加一个“连接手柄”按钮，通过 WebHID 启用 DualSense 自适应扳机。没有它游戏也必须能正常运行。
```

### 赛车游戏

```text
阅读 https://gamepadly.com/sdk/llms.txt。左摇杆控制转向，R2 / L2 作为模拟量控制油门和刹车，给刹车加上 'abs' 扳机效果，并用 createContinuous('engine') 加上引擎震动。
```

### 只写测试

```text
阅读 https://gamepadly.com/sdk/llms.txt。用 createMockPlayerHandle()（Recipe D）为这个游戏的手柄支持写 Vitest 测试，测试必须能在没有浏览器的 Node 里运行。
```

`llms.txt` 是英文的，Agent 读英文文档、用中文回复你完全没问题。

## Agent 会读什么

| 文件 | 内容 |
| :--- | :--- |
| [`/sdk/llms.txt`](/sdk/llms.txt) | Agent 指南：选择表、四个方案、触觉和按键参考、规则和“完成标准”清单 |
| 任意页面 + `.md` | 每个文档页面的 Markdown 版，例如 [`/sdk/zh/start/add-controller.md`](/sdk/zh/start/add-controller.md) |
| [`/sdk/llms-small.txt`](/sdk/llms-small.txt) | 所有指南合成一个文件，不含 API 参考 |
| [`/sdk/llms-full.txt`](/sdk/llms-full.txt) | 所有页面，包括完整的 API 参考 |

这些文件里的每个代码块在每次改动时都会对照 SDK 源码做类型检查，测试代码也会实际运行，Agent 照抄的代码能在当前版本上编译通过。

## 把规则留在项目里

如果之后还会让 Agent 继续改这个游戏，把下面这段加到 `AGENTS.md`、`CLAUDE.md`、`.cursor/rules` 或你的 Agent
对应的文件里，它就会保持手柄支持完好：

```markdown
## Controller support (@gamepadly/sdk)
- Reference: https://gamepadly.com/sdk/llms.txt
- One hub per page (`createGamepadly()`); dispose the hub, bridge, action maps and loops on teardown.
- Keyboard and mouse must keep working. The controller is added, not substituted.
- Bind buttons by position (`south`, `east`, ...); show labels with `getButtonLabel()`.
- Call `hub.connectWebHID()` only from a click. WebHID features are optional upgrades.
- Haptics go on game events (hit, shot, pickup), not on every key press.
- Controller tests use `createMockPlayerHandle()` and must keep passing.
```

## 检查 Agent 的成果

满足这些条件才算完成：

- 键盘和鼠标和以前完全一样能用。
- 用手柄时，移动、主要动作和暂停都能用，提示里显示的按键名正确。
- 检测到手柄之前，显示“按任意键”之类的提示。
- 有两三个游戏事件会触发触觉反馈。
- 销毁时释放了所有资源，并且有一个用 `createMockPlayerHandle()` 写的测试能通过。

想亲手试，就接上手柄打开游戏。想看手柄实际上报了什么，用[在线手柄测试](https://gamepadly.com/zh)。

## 常见错误

| 现象 | 原因 | 解决办法 |
| :--- | :--- | :--- |
| 手柄没反应 | 游戏在 canvas 之类的元素上监听，在 `document` 上派发的事件到不了那里 | 把那个元素作为 `keyTarget` 传入（[详情](/sdk/zh/start/add-controller#2-找到游戏读取键盘的方式)） |
| 按下按键前什么都没有 | 玩家按键之前浏览器会隐藏手柄 | 显示“按任意键”提示 |
| WebHID 选择框从不弹出 | 在页面加载时调用了 `connectWebHID()` | 在点击事件里调用 |
| 扳机效果没生效 | 在 WebHID 连接之前就设置了 | 在 `hub.onCapabilitiesChange` 里重新应用 |
| 震动停不下来，或两个 hub 互相打架 | 每个组件创建了一个 hub，或 React StrictMode 下创建了两次 | 每个页面只用一个 hub，在 effect 的清理函数里释放 |
| 测试里设置 `state.buttons.south` 没反应 | 模拟状态用基础名 | 用 `state.buttons.cross`（south）、`circle`（east）、`square`（west）、`triangle`（north） |
