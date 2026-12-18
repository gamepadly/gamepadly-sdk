---
title: DualSense 四声道音频（L2）
description: 在 Windows 上通过桌面版 Chrome 或 Edge 原生驱动 DualSense 扬声器和音圈触觉四声道音频，无需安装伴侣软件。
sidebar:
  order: 11
---

:::note
这一页的所有内容都是可选的。没有它，游戏在 L0 和 L1 也能完整运行。L2 需要 **Windows 和用 USB 连接的 DualSense**。蓝牙、macOS 和 Linux 会回退到标准震动和扳机效果。
:::

USB 连接的 DualSense 会暴露一个四声道音频设备：声道 0 和 1 驱动扬声器，声道 2 和 3 驱动左右两个音圈，也就是让 DualSense 触觉细腻的那两个执行器。`@gamepadly/sdk/link` 把音频流式传输到这个设备，让触觉预设在音圈上播放（`'4ch_vcm'`），音频样本也能使用手柄扬声器。

## 浏览器直连（推荐）

桌面版 Chrome 和 Edge 可以通过 `AudioContext.setSinkId()` 直接把四声道音频路由到 DualSense，不需要安装任何桌面软件。

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { connectDualSenseViaBrowser, createLinkAudio } from '@gamepadly/sdk/link';

const audio = createLinkAudio();
const hub = createGamepadly({ audio, teardownAudioOnExit: true });

browserButton.onclick = async () => {
  const res = await connectDualSenseViaBrowser(audio);
  if (res.ok) hub.syncCapabilities();
};
```

使用时需要满足两个前提：

- **Windows 扬声器配置**：打开声音控制面板（`mmsys.cpl`），选中 `Speakers (DualSense Wireless Controller)`，点击「配置」，设为**四声道**（Quadraphonic）并勾选「全频扬声器」。如果系统仍是立体声（2 声道），`res.bind.isQuadraphonicReady` 会返回 `false`。
- **一次性权限授权**：`connectDualSenseViaBrowser()` 必须在用户点击回调里调用。浏览器会请求一次麦克风权限以读取音频输出设备名称；采集轨会立即释放，不会录音。

想先在浏览器里直接试听 DualSense 扬声器和四声道音圈触觉，可以打开 [PS5 手柄测试](https://gamepadly.com/zh/ps5-controller-tester) 实机体验。

## 已归档的伴侣软件与自定义 WASAPI 桥接

:::caution
独立的 [Gamepadly Link](https://github.com/gamepadly/gamepadly-link) Windows 托盘程序（`v0.4.1`）已**归档并停止主动维护**，因为桌面版 Chrome 和 Edge 现已支持通过 `setSinkId()` 原生直连 USB-C DualSense 四声道音频。新项目请直接使用上面的 `connectDualSenseViaBrowser()`，无需再让玩家安装托盘客户端。
:::

开放的 [`protocol/v1.1`](https://github.com/gamepadly/gamepadly-link/blob/main/protocol/v1.1.md) 协议、MIT 源码以及 `@gamepadly/sdk/link` 的伴侣连接方法仍保留，用于维护既有集成或对接自建的本地 WASAPI 桥接程序：

```ts
import { LINK_RELEASES_URL, connectDualSenseViaCompanion } from '@gamepadly/sdk/link';

linkButton.onclick = async () => {
  const res = await connectDualSenseViaCompanion(audio, { minProtocolVersion: 1.1 });
  if (!res.ok) {
    // 'link_not_running' | 'link_outdated' | 'user_denied' | 'consent_timeout' | 'consent_busy'
    // | 'origin_not_allowed' | 'dualsense_audio_not_found' | 'failed'
    showError(res.error, res.retryAfterSec, LINK_RELEASES_URL);
    return;
  }
  hub.syncCapabilities();
};
```

不要在页面加载时连接本地伴侣：浏览器的本地网络访问规则要求用户手势，而且没有运行伴侣程序的玩家不应该看到报错。要让 SDK 指向你自己的 Protocol v1.1 伴侣程序，传入 `createLinkAudio({ httpBase, wsBase })` 即可。如果你的内容安全策略（CSP）禁止 `blob:` worklet，就自己托管音频 worklet 并传入 `workletUrl`。
