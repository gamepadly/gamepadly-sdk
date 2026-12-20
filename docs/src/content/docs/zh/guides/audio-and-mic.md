---
title: 音频与麦克风
description: 播放合成音调与音频样本并路由至电脑扬声器或 DualSense 四声道输出，支持 iOS 同步音频解锁以及麦克风吹气与音量检测。
sidebar:
  order: 11
---

## 音调和噪声

合成的音调通过 hub 的 `audio` 引擎播放。`@gamepadly/sdk/link` 的 `createLinkAudio()` 提供了一个，它的电脑输出不需要 Gamepadly Link，也不需要 DualSense。没有 `audio` 引擎时，这些调用什么都不做。

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createLinkAudio } from '@gamepadly/sdk/link';

const audio = createLinkAudio();
const hub = createGamepadly({ audio });
const p1 = hub.player(0);

soundButton.onclick = () => {
  audio.unlockPcOutputSync(); // 同步解锁，兼容 iOS Safari / Chrome iOS 和桌面浏览器
};

p1.audio.playPcTone({ freqHz: 880, durationMs: 80, intensity: 0.4 });
p1.audio.playPcNoise({ durationMs: 200, freqHz: 1200, filterType: 'bandpass', pan: -0.3 });
p1.audio.playControllerSpeakerTone({ freqHz: 660, durationMs: 120 }); // 有四声道音频时从 DualSense 扬声器播放
```

建议在 `pointerdown`、`touchend`、`click` 或 `keydown` 回调里同步调用 `audio.unlockPcOutputSync()`。与跨 `await` 微任务的异步初始化不同，它会在当前用户手势调用栈里直接建好 PC 总线、在 iOS 上同步 `navigator.audioSession.type` 为 `'playback'`（未静音时不受硬件静音拨片影响）、预热 `AudioContext`，并从 `'interrupted'` 或 `'closed'` 状态恢复。如果需要指定桌面输出设备（`sinkId`），再使用 `await audio.initPcOutput(sinkId)`。当 `AudioContext` 尚未进入 `'running'` 状态时，`playPcTone()`、`playPcNoise()` 和非循环 PC `playSample()` 会自动跳过，不会积压在解锁瞬间同时炸响。

## 音频样本

不用 Link 引擎播放音频文件，可以给 hub 一个包装了普通 `AudioContext` 的样本库（`createLinkAudio()` 已经自带一个）：

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createPcAudioRouting, createSampleBank } from '@gamepadly/sdk/audio';

const ctx = new AudioContext();
const hub = createGamepadly({ samples: createSampleBank(createPcAudioRouting(ctx)) });
const p1 = hub.player(0);

await p1.audio.loadSample('door', '/sfx/door.ogg');
const handle = p1.audio.playSample('door', { route: 'pc', pan: 0.5, gain: 0.8 });
// 循环播放的声音用 handle.stop() 停止
```

浏览器创建的 `AudioContext` 一开始是暂停状态，所以要在第一个声音之前，从点击里调用 `ctx.resume()`。

`route` 选择输出：

| 路由 | 输出 |
| :--- | :--- |
| `'pc'` | 电脑扬声器或耳机（默认） |
| `'speaker'` | DualSense 扬声器，不可用时回退到电脑 |
| `'vcm'` | DualSense 音圈，不可用时回退到触觉路由 |
| `'quad'` | DualSense 的全部四个声道同步播放（扬声器加音圈） |

手柄上的路由需要[四声道音频（L2）](/sdk/zh/guides/link)。没有它时按上表回退，所以同一个调用对所有玩家都有效。`loadSample` 接受 URL、编码后的 `ArrayBuffer` 或原始 PCM。要程序化生成音圈纹理，见 API 参考里的 [`createTactileBuffer()`](/sdk/api/sdk#createtactilebuffer)。

## 麦克风吹气检测

```ts
import { createMicBlowSensor } from '@gamepadly/sdk/mic';

const mic = createMicBlowSensor(); // 优先用 DualSense 麦克风，没有时用默认麦克风
startButton.onclick = () => mic.start(); // 会请求麦克风权限，所以要在点击里调用

// 每帧
const { blowing, intensity } = mic.sample();
windmill.speed = intensity;

// 退出时
mic.stop();
```

传感器根据频谱把呼气噪声和说话、哼唱区分开，所以说话不会被当成吹气。如果只需要音量，`createMicLevelMeter()` 返回普通的输入电平。
