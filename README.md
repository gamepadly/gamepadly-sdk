# `@gamepadly/sdk`

Headless, framework-agnostic Web controller & tactile haptics SDK powering [gamepadly.com](https://gamepadly.com).

Build controller-first browser games or adapt existing open-source HTML5/Canvas/WebGL games to **PS5 DualSense / Edge**, **Xbox Series**, **Nintendo Switch Pro**, and standard gamepads without rewriting hardware protocols, trigger encoders, or fallback logic.

## Why `@gamepadly/sdk`?

* **Zero runtime dependencies & tree-shakable subpaths** — works with Vite, Webpack, Next.js, Three.js, Phaser, PixiJS, React, Vue, Electron, or plain `<script type="module">` HTML.
* **Capability-Driven across brands (L0 → L1 → L2)**:
  * **L0 (Zero prompts)**: Gamepad API with 0% hidden deadzone + native **Xbox Series Impulse Triggers** (`trigger-rumble`).
  * **L1 (One-click WebHID, USB & Bluetooth)**: **DualSense / Edge** 10-zone Adaptive Triggers, 6-axis Gyro/Accel, dual-finger Touchpad, RGB Lightbar, Player/Mute LEDs & read-only firmware info; **Nintendo Switch Pro** dual-band LRA **HD Rumble**, 6-axis Gyro/Accel & read-only SPI calibration.
  * **L2 (Optional `@gamepadly/sdk/link`)**: 3-layer audio & **4-channel 48 kHz voice-coil haptics + controller speaker** (synthesis + **sample-driven `AudioBuffer` / 4ch Quad playback**) via browser `setSinkId()` or the standalone MIT companion [`gamepadly-link`](https://github.com/gamepadly/gamepadly-link).
* **Sensors & Gestures** — 6-axis complementary-filter pose & flick/shake tracker (`createMotionTracker`), DualSense dual-finger touchpad gestures (`createTouchpadGestures`: swipe velocity, tap/double-tap, drag, two-finger pinch), and a DualSense-aware microphone blow sensor (`@gamepadly/sdk/mic`).
* **Portable mini-game contract (`@gamepadly/sdk/game`)** — write a game once as `{ manifest, mount(container, sdk) }`, run it on your own page with `createGameHost()`, and unit-test it without hardware via `createMockGameSDK()`.
* **Build your own controller tester (`@gamepadly/sdk/diagnostics`, `v0.4.0`)** — framework-agnostic 72-sector stick circularity, resting-drift and micro-switch bounce verdicts, tested-button memory and intentional-input auto-switching between connected controllers.
* **Multi-controller P1–P4** — independent slot polling, per-player triggers/haptics, and `onCapabilitiesChange` hotplug notifications.
* **Semantic Action Map** — fuse gamepad sticks/buttons/triggers with keyboard & mouse fallbacks, complete with `justPressed`, `justReleased`, and `heldMs`.
* **Declarative Key/Mouse Bridge (`@gamepadly/sdk/bridge`)** — turn existing keyboard/mouse open-source H5 games into controller + haptics experiences in minutes.
* **Hardware-safe by default** — Switch Pro amplitudes clamped `<= 0.85` with neutral silence packets, automatic `pagehide`/`beforeunload`/`dispose()` emergency reset, read-only device access, and Chrome Local Network Access (LNA) compliance.

## Install

```bash
npm install @gamepadly/sdk
# or
pnpm add @gamepadly/sdk
```

Or use directly in plain HTML with zero bundler:

```html
<script type="module">
  import { createGamepadly, createKeyMouseBridge } from 'https://esm.sh/@gamepadly/sdk/browser';
</script>
```

## Subpath Modules

| Import | Purpose |
| :--- | :--- |
| `@gamepadly/sdk` | Core `createGamepadly()` hub, P1–P4 players, `ActionTracker`, pure `createMotionTracker()` / `createTouchpadGestures()` / `createTactileBuffer()`, cross-brand tactile presets & haptics router, low-level `ControllerManager` & protocol encoders |
| `@gamepadly/sdk/audio` | Optional `createSampleBank()` for **sample-driven PC / Speaker / VCM / 4ch Quad playback** on any `AudioRoutingProvider` (`createPcAudioRouting(ctx)` or the Link engine) |
| `@gamepadly/sdk/mic` | Optional `createMicBlowSensor()` / `analyzeBlowSpectrum()`, `createMicLevelMeter()` and raw `openMicInput()` (prefers a DualSense mic, works with any mic) |
| `@gamepadly/sdk/link` | Optional `ThreeLayerAudioEngine` / `createLinkAudio()` (PC synth + DualSense 4ch, sample bank pre-wired), one-call `connectDualSenseViaCompanion()` / `connectDualSenseViaBrowser()`, and `Gamepadly Link` `protocol/v1` |
| `@gamepadly/sdk/diagnostics` | Optional tester core: `createControllerTelemetry()`, `createCircularity()` / `buildSectorPath()`, `StickDriftTracker`, `ButtonBounceTracker` |
| `@gamepadly/sdk/game` | Optional portable mini-game contract (`GameModule`, `GameSDK`, `defineGame`), reference `createGameHost()`, `createMockGameSDK()` for tests, and P1–P4 seat helpers |
| `@gamepadly/sdk/bridge` | Optional `createKeyMouseBridge()` + built-in profiles (`platformer`, `arcade-4way`, `racing`, `twin-stick`) for adapting keyboard/mouse H5 games |
| `@gamepadly/sdk/loop` | Optional `createCanvasStage()`, `createGameLoop({ fixedStep })`, and `createDisposables()` |
| `@gamepadly/sdk/browser` | All-in-one single-file browser ESM bundle for zero-bundler HTML usage |

## Quick Start: Controller-First Game

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createGameLoop } from '@gamepadly/sdk/loop';

const hub = createGamepadly();
const p1 = hub.player(0);

// Bind WebHID upgrade to a user click (required by browsers)
connectBtn.addEventListener('click', () => hub.connectWebHID());

// Fuse controller + keyboard + mouse into semantic actions
const actions = p1.createActions({
  actions: {
    fire: ['r2', 'Space', 'MouseLeft'],
    jump: ['cross', 'KeyW', 'ArrowUp'],
  },
  axes: {
    moveX: { stick: 'lx', negativeKeys: ['KeyA', 'ArrowLeft'], positiveKeys: ['KeyD', 'ArrowRight'] },
  },
});

// Automatically re-apply trigger resistance if the user upgrades to DualSense WebHID mid-game
const syncTriggers = () => p1.triggers.applyPreset('weapon', 'right');
syncTriggers();
hub.onCapabilitiesChange(syncTriggers);

const loop = createGameLoop({
  fixedStep: 1 / 60,
  onUpdate(dt, now) {
    actions.update(p1.input.getState(), now);

    const moveX = actions.axis('moveX');
    if (actions.justPressed('fire')) {
      // Routes to 4ch VCM -> Switch Pro HD Rumble -> Xbox Impulse Triggers -> Dual Rumble
      p1.haptics.playPreset('recoil', { pan: moveX });
    }
  },
});
loop.start();

// Cleanly stops all rumble/triggers/audio/listeners
// loop.dispose(); hub.dispose();
```

## Quick Start: Adapt an Open-Source H5 Game (`@gamepadly/sdk/bridge`)

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({
  player: hub,
  profile: 'platformer', // or 'arcade-4way' | 'racing' | 'twin-stick' | custom BridgeProfile
});
bridge.start();

// Later, upgrade key game moments with real source-level haptics:
bridge.triggerHaptic('heavy_impact', { pan: -0.6 });
```

See [`examples/bridge-arcade-demo.html`](./examples/bridge-arcade-demo.html) for a complete standalone demo.

## Optional: 4-Channel Audio Haptics via Gamepadly Link (`@gamepadly/sdk/link`)

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { connectDualSenseViaBrowser, connectDualSenseViaCompanion, createLinkAudio } from '@gamepadly/sdk/link';

const audio = createLinkAudio(); // custom { httpBase, wsBase } supported
const hub = createGamepadly({ audio });

// Must be triggered from a user click (Chrome LNA loopback compliance). Never throws.
connectLinkBtn.addEventListener('click', async () => {
  const res = await connectDualSenseViaCompanion(audio); // on Windows, starts Link via gamepadly-link://start if needed
  if (!res.ok) showError(res.error); // 'link_not_running' | 'failed'
  hub.syncCapabilities();
});

// Zero-install alternative: desktop Chrome/Edge + DualSense on USB-C via AudioContext.setSinkId()
browserSinkBtn.addEventListener('click', async () => {
  const res = await connectDualSenseViaBrowser(audio); // 'no_set_sink_id' | 'dualsense_audio_not_found' | 'failed'
  hub.syncCapabilities();
});
```

## Samples, Motion, Touchpad & Mic (`v0.3.0`)

Each capability is its own module: pure input helpers take `player.input.getState()`, and the sample bank
only needs an `AudioRoutingProvider`, so you can use any of them without Gamepadly Link.

```ts
import { createGamepadly, createMotionTracker, createTactileBuffer, createTouchpadGestures } from '@gamepadly/sdk';
import { createPcAudioRouting, createSampleBank } from '@gamepadly/sdk/audio';
import { createMicBlowSensor } from '@gamepadly/sdk/mic';

// 1. Samples on a plain AudioContext (swap in createLinkAudio() for DualSense 4ch speaker + voice coils)
const samples = createSampleBank(createPcAudioRouting(new AudioContext()));
const hub = createGamepadly({ samples });
const p1 = hub.player(0);
await p1.audio.loadSample('ice_step', createTactileBuffer('footstep_ice'));
// 'quad' = Ch0/1 -> controller speaker (mono-safe), Ch2/3 -> L/R voice coils when a DualSense 4ch device is bound;
// otherwise plays on PC speakers and fires cross-brand fallback haptics (Switch Pro HD Rumble, Xbox triggers, rumble).
p1.audio.playSample('ice_step', { route: 'quad', pan: -0.7, playbackRate: 1.1 });

// 2. 6-axis pose + flick/shake (pure: feed it any input state)
const motion = createMotionTracker();
const pose = motion.update(p1.input.getState(), 1 / 60); // pose.pitch/roll/yaw, pose.justFlicked, motion.recenter()

// 3. DualSense dual-finger touchpad gestures
const touchpad = createTouchpadGestures();
const tp = touchpad.update(p1.input.getState(), 1 / 60); // tp.vx, tp.justSwiped, tp.pinchScale

// 4. Blow-into-mic sensor (start() inside a user gesture)
const mic = createMicBlowSensor();
enableMicBtn.addEventListener('click', () => mic.start());
// In your game loop: const blow = mic.sample(); // blow.intensity (0..1), blow.blowing
```

> Controller-routed samples (`'speaker'`, `'vcm'`, `'quad'`) only reach the DualSense for the player that owns the
> bound 4-channel device (the primary player). Other players' samples play on the PC bus, and VCM-only samples are
> replaced by their cross-brand fallback haptic.

## Build Your Own Controller Tester (`@gamepadly/sdk/diagnostics`, `v0.4.0`)

The same measurement core that powers gamepadly.com's tester, with no UI attached. Use raw axes (no deadzone):
circularity is the mean radial error over the 72 sectors you have swept at the rim.

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { buildSectorPath, createControllerTelemetry } from '@gamepadly/sdk/diagnostics';
import { createMicLevelMeter } from '@gamepadly/sdk/mic';

const hub = createGamepadly();
connectBtn.addEventListener('click', () => hub.connectWebHID()); // optional DualSense / Switch Pro upgrade

const telemetry = createControllerTelemetry({ source: hub.hid /* , brandFilter: 'sony' */ });
function frame(now: number) {
  const f = telemetry.update(now); // auto-switches to the controller the user is actually moving
  const left = f.diagnostics.circularity.left; // coveragePct, avgErrorPct
  const drift = f.diagnostics.drift.getSnapshot(); // left.verdict / right.verdict: 'waiting' | 'normal' | 'mild' | 'drift'
  const bounced = f.diagnostics.bounce.getBouncedButtons(); // suspected double-clicks
  svgPath.setAttribute('d', buildSectorPath(left.sectors, 80, 80, 58));
  render(f.input, f.diagnostics.tested, left, drift, bounced);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Microphone level meter (prefers the DualSense mic); start() inside a click
const meter = createMicLevelMeter();
micBtn.addEventListener('click', () => meter.start());
// each frame: meter.sample().level (0..1)

// Revoke the WebHID permission so the browser stops auto-reconnecting it
forgetBtn.addEventListener('click', () => hub.disconnectWebHID(undefined, { forget: true }));
```

`createGamepadly()` resets triggers/rumble and stops continuous audio haptics on `pagehide`; pass
`teardownAudioOnExit: true` to also release the DualSense 4-channel output. Hosts that drive a
`DualSenseControllerManager` directly (e.g. a React context) can reuse the same hotplug / polling /
page-exit core without the multi-player hub via `attachControllerLifecycle(hid, { audio, onChange })`.

## Build a Portable Mini-Game (`@gamepadly/sdk/game`)

A game is a module with a `manifest` and `mount(container, sdk)`. It never opens WebHID, `AudioContext`, sinks
or sockets itself — the host owns hardware, permissions and cleanup — so the same game runs on your page,
in tests, and on any other host that implements `GameSDK`.

```ts
// my-game.ts
import { defineGame } from '@gamepadly/sdk/game';
import { createCanvasStage, createGameLoop } from '@gamepadly/sdk/loop';

export default defineGame({
  manifest: { id: 'my-game', maxPlayers: 1, capabilities: { required: ['standard_input'], enhanced: ['adaptive_triggers'] } },
  mount(container, sdk) {
    const stage = createCanvasStage(container);
    const actions = sdk.createActions({ actions: { fire: ['r2', 'Space', 'MouseLeft'] } });
    sdk.triggers.applyPreset('weapon', 'right');

    const loop = createGameLoop({
      onUpdate(_dt, now) {
        actions.update(sdk.input.getState(), now);
        if (actions.justPressed('fire')) sdk.haptics.playPreset('recoil');
      },
      onRender() {
        stage.ctx.clearRect(0, 0, stage.width, stage.height);
      },
    });
    loop.start();

    return {
      unmount() {
        loop.dispose();
        actions.dispose();
        sdk.triggers.reset();
        stage.dispose();
      },
    };
  },
});
```

```ts
// host page
import { createGameHost } from '@gamepadly/sdk/game';
import game from './my-game';

const host = createGameHost({ gameId: game.manifest.id, locale: 'en' });
connectBtn.addEventListener('click', () => host.hub.connectWebHID());
const instance = await game.mount(document.getElementById('stage')!, host.sdk);
// later: instance.unmount(); host.dispose();
```

```ts
// my-game.test.ts — no browser hardware needed
import { createMockGameSDK } from '@gamepadly/sdk/game';
import game from './my-game';

const sdk = createMockGameSDK({ gameId: 'my-game', locale: 'en', players: [{ brand: 'sony' }] });
const inst = await game.mount(container, sdk);
sdk.mockPlayers[0].state.r2 = 1; // simulate input
inst.unmount();
```

Hosts can extend `GameManifestBase` with their own catalog fields (titles, covers, SEO copy) and pass a
multiplayer seat map via `createGameHost({ getPlayerSeats })`.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## License

[MIT](./LICENSE) — Copyright (c) 2026 Gamepadly
