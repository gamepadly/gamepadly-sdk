# `@gamepadly/sdk`

Headless, framework-agnostic Web controller & tactile haptics SDK powering [gamepadly.com](https://gamepadly.com).

Build controller-first browser games or adapt existing open-source HTML5/Canvas/WebGL games to **PS5 DualSense / Edge**, **Xbox Series**, **Nintendo Switch Pro**, and standard gamepads without rewriting hardware protocols, trigger encoders, or fallback logic.

## Why `@gamepadly/sdk`?

* **Zero runtime dependencies & tree-shakable subpaths** — works with Vite, Webpack, Next.js, Three.js, Phaser, PixiJS, React, Vue, Electron, or plain `<script type="module">` HTML.
* **Capability-Driven across brands (L0 → L1 → L2)**:
  * **L0 (Zero prompts)**: Gamepad API with 0% hidden deadzone + native **Xbox Series Impulse Triggers** (`trigger-rumble`).
  * **L1 (One-click WebHID, USB & Bluetooth)**: **DualSense / Edge** 10-zone Adaptive Triggers, 6-axis Gyro/Accel, dual-finger Touchpad, RGB Lightbar & read-only firmware info; **Nintendo Switch Pro** dual-band LRA **HD Rumble**, 6-axis Gyro/Accel & read-only SPI calibration.
  * **L2 (Optional `@gamepadly/sdk/link`)**: 3-layer audio & **4-channel 48 kHz voice-coil haptics + controller speaker** via browser `setSinkId()` or the standalone MIT companion [`gamepadly-link`](https://github.com/gamepadly/gamepadly-link).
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
| `@gamepadly/sdk` | Core `createGamepadly()` hub, P1–P4 players, `ActionTracker`, cross-brand tactile presets & haptics router, low-level `ControllerManager` & protocol encoders |
| `@gamepadly/sdk/link` | Optional `ThreeLayerAudioEngine` / `createLinkAudio()` for PC synth audio, browser `setSinkId` 4ch routing, and `Gamepadly Link` `protocol/v1` |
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
import { createLinkAudio } from '@gamepadly/sdk/link';

const audio = createLinkAudio(); // custom { httpBase, wsBase } supported
const hub = createGamepadly({ audio });

// Must be triggered from a user click (Chrome LNA loopback compliance)
connectLinkBtn.addEventListener('click', async () => {
  await audio.initPcOutput();
  await audio.bindDualSenseViaCompanion();
  hub.syncCapabilities();
});
```

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## License

[MIT](./LICENSE) — Copyright (c) 2026 Gamepadly
