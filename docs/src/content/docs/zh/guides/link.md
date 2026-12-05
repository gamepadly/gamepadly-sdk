---
title: 可选的 Link（L2）
description: 在 Windows 上把 DualSense 扬声器和音圈触觉当作四声道音频来驱动，通过浏览器或开源的 Gamepadly Link 伴侣软件。
sidebar:
  order: 11
---

:::note
这一页的所有内容都是可选的。没有它，游戏在 L0 和 L1 也能完整运行。L2 需要 **Windows 和用 USB 连接的 DualSense**。蓝牙、macOS 和 Linux 会回退到标准震动和扳机效果。
:::

USB 连接的 DualSense 会暴露一个四声道音频设备：声道 0 和 1 驱动扬声器，声道 2 和 3 驱动左右两个音圈，也就是让 DualSense 触觉细腻的那两个执行器。`@gamepadly/sdk/link` 把音频流式传输到这个设备，让触觉预设在音圈上播放（`'4ch_vcm'`），音频样本也能使用手柄扬声器。

```ts
import { createGamepadly } from '@gamepadly/sdk';
import {
  LINK_RELEASES_URL,
  connectDualSenseViaBrowser,
  connectDualSenseViaCompanion,
  createLinkAudio,
} from '@gamepadly/sdk/link';

const audio = createLinkAudio();
const hub = createGamepadly({ audio, teardownAudioOnExit: true });
```

有两种方式连接这个设备，都必须从一次点击开始。

## 通过浏览器

```ts
import { connectDualSenseViaBrowser } from '@gamepadly/sdk/link';

browserButton.onclick = async () => {
  const res = await connectDualSenseViaBrowser(audio);
  if (res.ok) hub.syncCapabilities();
};
```

Chrome 和 Edge 可以用 `setSinkId()` 把音频输出到指定设备。这不需要安装任何东西，但 Windows 必须把 DualSense 设为**四声道（Quadraphonic）**扬声器配置，而且浏览器会请求一次读取音频设备名称的权限。

## 通过 Gamepadly Link

[Gamepadly Link](https://github.com/gamepadly/gamepadly-link) 是一个开源（MIT）的 Windows 托盘程序，通过本地连接传输四声道音频。在 gamepadly.com 以外的网站上，它会先请用户在托盘里批准这个网站。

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

不要在页面加载时连接 Link：浏览器的本地网络访问规则要求用户手势，而且没有运行 Link 的玩家不应该因此看到任何错误。

## 你自己的伴侣软件

[`protocol/v1.1`](https://github.com/gamepadly/gamepadly-link/blob/main/protocol/v1.1.md) 规范是公开的。可以 fork Link 或自己写一个伴侣软件，再用 `createLinkAudio({ httpBase, wsBase })` 让 SDK 指向它。如果你的内容安全策略（CSP）禁止 `blob:` worklet，就自己托管音频 worklet，并传入 `workletUrl`。
