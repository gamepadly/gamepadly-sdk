# `@gamepadly/sdk`

Add cross-brand controller input, adaptive triggers, HD rumble, and haptics to any web game, hand-written or built by AI coding agents. An existing keyboard game needs about 10 lines of glue. **Zero runtime dependencies**, pure browser by default.

Powered by the same open hardware & diagnostics stack behind [gamepadly.com](https://gamepadly.com) and built to run 100% independently on any HTTPS origin.

- **Live Examples on GitHub Pages**: each one is a single HTML file from [`examples/`](./examples), served as-is. No build step, no bundler, the SDK loads from a CDN. View source and copy it.
  - Haptics Playground: https://gamepadly.github.io/gamepadly-sdk/examples/playground.html
  - Keyboard Game → Controller: https://gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html
  - Diagnostics UI: https://gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html
- **For AI Coding Agents**: [`llms.txt`](https://gamepadly.com/sdk/llms.txt) (drop into Claude Code, Cursor, Codex, or Antigravity)
- **Docs**: https://gamepadly.com/sdk/docs (guides, API reference, [examples](https://gamepadly.com/sdk/docs/examples)) · [Compatibility Matrix](./COMPATIBILITY.md) · [Changelog](./CHANGELOG.md) · [Security](./SECURITY.md)

> **API status (`0.x`)**: Core interfaces used by the examples are kept stable; while in `0.x`, minor versions may evolve with migration notes in [`CHANGELOG.md`](./CHANGELOG.md).

---

## Why `@gamepadly/sdk`?

Modern web frameworks and AI coding agents let you build a Canvas, Three.js, or Phaser game in minutes — yet almost all of them ship keyboard/mouse only because raw Gamepad API polling, WebHID trigger encoders, Switch Pro HD Rumble packets, and cross-brand fallback logic are painful to maintain.

`@gamepadly/sdk` packages all of it into tree-shakable, framework-agnostic modules:

- **L0 — Works everywhere, zero prompts**: Gamepad API with 0% hidden deadzone, P1–P4 multi-controller slots, dual-motor rumble, and native **Xbox Series Impulse Triggers** (`trigger-rumble` in Chrome/Edge).
- **L1 — One-click WebHID, zero install (USB & Bluetooth)**: **PS5 DualSense / Edge** 10-zone Adaptive Triggers, 6-axis Gyro/Accel, dual-finger Touchpad, RGB Lightbar & read-only hardware info; **Nintendo Switch Pro** dual-band LRA **HD Rumble**, 6-axis Gyro/Accel & read-only SPI calibration.
- **L2 — Optional 4-channel DualSense audio & speaker (`@gamepadly/sdk/link`)**: **Not required by default.** When a game explicitly wants Windows USB DualSense speaker + L/R voice-coil haptics, use zero-install browser `setSinkId()`, recommend the open-source MIT companion [`gamepadly-link`](https://github.com/gamepadly/gamepadly-link) (`protocol/v1.1` tray consent), or fork/build your own companion from its open protocol spec.
- **Built for AI Agents & Automated Testing**: Semantic `createActions()` with brand-neutral button names, ~10-line keyboard H5 retrofit (`@gamepadly/sdk/bridge`), observable `HapticRouteTier` return values, concise [`llms.txt`](./llms.txt), and `createMockGameSDK()` for hardware-free Vitest unit tests.
- **Hardware-safe by default**: Read-only HID inspection (never flashes firmware/NVRAM), Switch Pro amplitudes clamped `<= 0.85` with neutral silence packets, automatic `pagehide`/`beforeunload`/`dispose()` emergency reset, and Chrome Local Network Access (LNA) compliance.

---

## Install

```bash
npm install @gamepadly/sdk
# or
pnpm add @gamepadly/sdk
```

Or load directly in plain HTML with zero bundler:

```html
<script type="module">
  import { createGamepadly, createKeyMouseBridge } from 'https://esm.sh/@gamepadly/sdk@0.6.0/browser';
</script>
```

---

## Quick Start: New Game (Zero Link Dependency)

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createGameLoop } from '@gamepadly/sdk/loop';

const hub = createGamepadly();
const p1 = hub.player(0);
connectBtn.addEventListener('click', () => hub.connectWebHID()); // optional L1 PS5 / Switch Pro upgrade

const actions = p1.createActions({
  actions: { fire: ['r2', 'Space', 'MouseLeft'], jump: ['south', 'KeyW', 'ArrowUp'] },
  axes: { moveX: { stick: 'lx', negativeKeys: ['KeyA', 'ArrowLeft'], positiveKeys: ['KeyD', 'ArrowRight'] } },
});

const syncTriggers = () => p1.triggers.applyPreset('weapon', 'right');
syncTriggers();
hub.onCapabilitiesChange(syncTriggers);

const loop = createGameLoop({
  fixedStep: 1 / 60,
  onUpdate(_dt, now) {
    actions.update(p1.input.getState(), now);
    if (actions.justPressed('fire')) {
      // Automatically routes: 4ch_vcm -> hd_rumble -> impulse_triggers -> dual_rumble -> none
      const tier = p1.haptics.playPreset('recoil', { pan: actions.axis('moveX') });
      console.log('Haptic tier:', tier);
    }
  },
});
loop.start();
```

---

## Button Names, Prompts & Layouts

Use position-based names so the same code reads naturally on every brand. `south` is the bottom face button everywhere (Xbox **A**, PlayStation **Cross**, Nintendo **B**); `east`, `west`, `north`, `select`, `start`, and `home` follow the same rule. The original names (`cross`, `circle`, `options`, ...) keep working.

```ts
import { getButtonLabel } from '@gamepadly/sdk';

const actions = p1.createActions({ actions: { jump: ['south', 'Space'], back: ['east', 'Escape'] } });
const brand = p1.getCapabilities().identity.brand;
hint.textContent = `Press ${getButtonLabel('south', brand)} to jump`; // "A" | "Cross" | "B"
```

Button positions are only guaranteed when the browser reports the standard Gamepad layout. Check `p1.input.getState().mapping`: on `'nonstandard'` (common in Firefox and Safari) pass your own `gamepadMappings` to `createGamepadly()`, or offer WebHID for DualSense / Switch Pro. See [Compatibility § 5](./COMPATIBILITY.md#5-non-standard-gamepad-api-mappings).

---

## Subpath Modules

| Import | Purpose |
| :--- | :--- |
| `@gamepadly/sdk` | Core `createGamepadly()` hub, P1–P4 players, `createActions()`, `getButtonLabel()`, `createMotionTracker()`, `createTouchpadGestures()`, `createTactileBuffer()`, cross-brand haptics (`HapticRouteTier`) & protocol encoders |
| `@gamepadly/sdk/bridge` | `createKeyMouseBridge()` + built-in profiles (`platformer`, `arcade-4way`, `racing`, `twin-stick`) for adapting keyboard/mouse H5 games in minutes |
| `@gamepadly/sdk/loop` | Lightweight DPR `createCanvasStage()`, `createGameLoop({ fixedStep })`, and `createDisposables()` |
| `@gamepadly/sdk/diagnostics` | Headless tester core: `createControllerTelemetry()`, 72-sector `createCircularity()` / `buildSectorPath()`, `StickDriftTracker`, `ButtonBounceTracker` |
| `@gamepadly/sdk/game` | Portable mini-game contract (`defineGame`, `GameModule`, `GameSDK`), reference `createGameHost()`, `createMockGameSDK()` for unit tests, and P1–P4 seats |
| `@gamepadly/sdk/audio` | Optional `createSampleBank()` & `createPcAudioRouting()` for sample-driven audio/haptics on any `AudioContext` |
| `@gamepadly/sdk/mic` | Optional `createMicBlowSensor()` & `createMicLevelMeter()` (prefers DualSense mic, works with any mic) |
| `@gamepadly/sdk/link` | Optional L2 3-layer audio & DualSense 4-channel WASAPI client (`createLinkAudio()`, `connectDualSenseViaCompanion()`, `connectDualSenseViaBrowser()`, `protocol/v1.1`) |
| `@gamepadly/sdk/browser` | All-in-one single-file browser ESM bundle for zero-bundler HTML usage |

---

## Adapt Any Keyboard H5 Game (`@gamepadly/sdk/bridge`)

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({ player: hub, profile: 'platformer' });
bridge.start();

// Upgrade key game moments with stereo cross-brand haptics (returns HapticRouteTier)
bridge.triggerHaptic('heavy_impact', { pan: -0.6 });
```

Try it live: https://gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html (one HTML file, [source](./examples/bridge-arcade.html)).

---

## Build Your Own Controller Tester (`@gamepadly/sdk/diagnostics`)

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { buildSectorPath, createControllerTelemetry } from '@gamepadly/sdk/diagnostics';

const hub = createGamepadly();
const telemetry = createControllerTelemetry({ source: hub.hid });

function frame(now: number) {
  const f = telemetry.update(now); // raw 0% deadzone axes + auto-switches active controller
  const left = f.diagnostics.circularity.left; // coveragePct, avgErrorPct
  const drift = f.diagnostics.drift.getSnapshot().left.verdict; // 'waiting' | 'normal' | 'mild' | 'drift'
  svgPath.setAttribute('d', buildSectorPath(left.sectors, 80, 80, 58));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

Try it live: https://gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html (one HTML file, [source](./examples/diagnostics.html)).

---

## Optional L2: DualSense 4-Channel Audio & Speaker (`@gamepadly/sdk/link`)

> **Windows + USB-C DualSense only.** Not required for L0/L1 gameplay; Bluetooth and macOS/Linux automatically fall back to standard rumble/triggers.

```ts
import { createGamepadly } from '@gamepadly/sdk';
import {
  LINK_RELEASES_URL,
  connectDualSenseViaBrowser,
  connectDualSenseViaCompanion,
  createLinkAudio,
} from '@gamepadly/sdk/link';

const audio = createLinkAudio(); // custom { httpBase, wsBase, workletUrl } supported
const hub = createGamepadly({ audio, teardownAudioOnExit: true });

// Option A: Optional MIT companion (Gamepadly Link v0.4.0+ prompts user once in tray on third-party origins)
connectLinkBtn.addEventListener('click', async () => {
  const res = await connectDualSenseViaCompanion(audio, { minProtocolVersion: 1.1 });
  if (!res.ok) {
    // Typed errors: 'link_not_running' | 'link_outdated' | 'user_denied' | 'consent_timeout'
    //             | 'consent_busy' | 'origin_not_allowed' | 'dualsense_audio_not_found' | 'failed'
    showError(res.error, res.retryAfterSec, LINK_RELEASES_URL);
    return;
  }
  hub.syncCapabilities();
});

// Option B: Zero-install Chrome/Edge via setSinkId() (requires Windows Quadraphonic + audio label permission)
browserSinkBtn.addEventListener('click', async () => {
  const res = await connectDualSenseViaBrowser(audio);
  if (res.ok) hub.syncCapabilities();
});
```

Developers who want a self-branded companion or custom Electron/Tauri integration can fork [`gamepadly/gamepadly-link`](https://github.com/gamepadly/gamepadly-link) (MIT, `~164 KB` zero-dependency C#) using its open [`protocol/v1.1.md`](https://github.com/gamepadly/gamepadly-link/blob/main/protocol/v1.1.md) specification. To test Link v0.4.0's third-party origin tray consent flow outside `gamepadly.com`, open the [independent GitHub Pages sandbox](https://gamepadly.github.io/gamepadly-sdk/examples/playground.html).

---

## Portable Games & Hardware-Free Unit Tests (`@gamepadly/sdk/game`)

Write a game once via `defineGame({ manifest, mount(container, sdk) })`, run it with `createGameHost()`, and test gameplay deterministically in CI without holding a controller using `createMockGameSDK()`:

```ts
import { createMockGameSDK } from '@gamepadly/sdk/game';
import game from './my-game';

const sdk = createMockGameSDK({ gameId: 'my-game', locale: 'en', players: [{ brand: 'sony' }] });
const inst = await game.mount(container, sdk);
sdk.mockPlayers[0].state.r2 = 1;
inst.unmount();
```

---

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## License

[MIT](./LICENSE) — Maintained by the [Gamepadly](https://gamepadly.com/sdk) team.
