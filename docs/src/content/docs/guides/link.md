---
title: DualSense 4-channel audio (L2)
description: Drive the DualSense speaker and voice-coil haptics directly in Chrome or Edge as 4-channel audio on Windows, with no companion install required.
sidebar:
  order: 11
---

:::note
Everything on this page is optional. Games work fully at L0 and L1 without it. L2 needs **Windows and a
DualSense connected by USB**. Bluetooth, macOS, and Linux fall back to standard rumble and triggers.
:::

A USB DualSense exposes a 4-channel audio device: channels 0 and 1 drive its speaker, channels 2 and 3 its left
and right voice coils, the actuators that make DualSense haptics feel detailed. `@gamepadly/sdk/link` streams
audio to that device so haptic presets play on the voice coils (`'4ch_vcm'`) and samples can use the controller
speaker.

## Browser direct (recommended)

Desktop Chrome and Edge can route 4-channel audio straight to the DualSense via `AudioContext.setSinkId()`. No
desktop companion install is required.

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

Two Windows and browser prerequisites apply:

- **Windows speaker layout**: Open Sound Control Panel (`mmsys.cpl`), select `Speakers (DualSense Wireless Controller)`,
  click **Configure**, and choose **Quadraphonic (4-channel)** with **Full-range speakers** enabled. If Windows stays
  on Stereo (2-channel), `res.bind.isQuadraphonicReady` is `false`.
- **One-time permission**: `connectDualSenseViaBrowser()` must run inside a user click. The browser asks once for
  microphone permission so it can read audio output device labels; the capture track is released immediately and nothing
  is recorded.

To test USB-C DualSense 4-channel haptics and controller speaker playback directly in the browser first, open the
[PS5 controller tester](https://gamepadly.com/ps5-controller-tester).

## Archived companion & custom WASAPI bridges

:::caution
The standalone [Gamepadly Link](https://github.com/gamepadly/gamepadly-link) Windows tray companion (`v0.4.1`) is
**archived and no longer actively maintained**, because desktop Chrome and Edge now handle USB-C DualSense 4-channel
audio natively via `setSinkId()`. New apps should use `connectDualSenseViaBrowser()` above instead of asking players to
install a tray app.
:::

The open [`protocol/v1.1`](https://github.com/gamepadly/gamepadly-link/blob/main/protocol/v1.1.md) specification,
existing MIT source code, and `@gamepadly/sdk/link` companion client remain available for legacy integrations or
self-hosted custom WASAPI bridges:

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

Never connect to a local companion on page load: Chrome's Local Network Access rules require a user gesture, and
players without a local bridge should never see an error. To point the SDK at your own Protocol v1.1 companion, pass
`createLinkAudio({ httpBase, wsBase })`. If your Content Security Policy blocks `blob:` worklets, host the audio
worklet yourself and pass `workletUrl`.
