<p align="center">
  <a href="https://gamepadly.com/sdk">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://gamepadly.com/brand/gamepadly-sdk-lockup-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="https://gamepadly.com/brand/gamepadly-sdk-lockup-light.svg" />
      <img src="https://gamepadly.com/brand/gamepadly-sdk-lockup-light.svg" alt="Gamepadly / SDK" height="44" />
    </picture>
  </a>
</p>

<p align="center">
  <strong>Controller support for web games, in one prompt.</strong><br />
  Xbox, PlayStation &amp; Switch input, adaptive triggers, and cross-brand haptics. Zero dependencies.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@gamepadly/sdk"><img src="https://img.shields.io/npm/v/@gamepadly/sdk?style=flat&color=007AFF" alt="npm version" /></a>
  <a href="https://github.com/gamepadly/gamepadly-sdk/actions/workflows/ci.yml"><img src="https://github.com/gamepadly/gamepadly-sdk/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-34C759?style=flat" alt="License: MIT" /></a>
</p>

<p align="center">
  <a href="https://gamepadly.com/sdk">Docs</a> ·
  <a href="https://gamepadly.com/sdk/llms.txt">llms.txt</a> ·
  <a href="https://gamepadly.com/sdk/examples">Live Examples</a> ·
  <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/COMPATIBILITY.md">Compatibility</a> ·
  <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/CHANGELOG.md">Changelog</a>
</p>

## Use with a coding agent

Paste this into Claude Code, Cursor, Codex, or GitHub Copilot:

```text
Read https://gamepadly.com/sdk/llms.txt, then add controller support to this game with @gamepadly/sdk.
Keep keyboard and mouse working, add haptics to the main game events,
and write a test that runs without a controller.
```

[`llms.txt`](https://gamepadly.com/sdk/llms.txt) packs the API map, copy-ready recipes, common pitfalls, and a test template into one agent-readable page. [More prompts →](https://gamepadly.com/sdk/start/ai-agents)

## Quick start

```bash
npm install @gamepadly/sdk
```

### Existing keyboard game (no game-loop changes)

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({ player: hub, profile: 'platformer' });
bridge.start(); // D-pad & left stick → arrows, A / Cross → Space

bridge.triggerHaptic('heavy_impact', { pan: -0.5 });
```

### New game (unified controller, keyboard & mouse)

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly();
const p1 = hub.player(0);
const actions = p1.createActions({
  actions: { jump: ['south', 'Space'], fire: ['r2', 'MouseLeft'] },
  axes: { moveX: { stick: 'lx', negativeKeys: ['KeyA'], positiveKeys: ['KeyD'] } },
});

// In your game loop:
actions.update(p1.input.getState(), performance.now());
if (actions.justPressed('fire')) p1.haptics.playPreset('recoil');
```

Buttons are named by position (`south` = Xbox A, PlayStation Cross, Nintendo B), and `getButtonLabel('south', brand)` returns the printed label.

- **No build step?** Load the single-file browser bundle from CDN → [Installation](https://gamepadly.com/sdk/start/installation)
- **Using a framework?** Recipes for [Three.js](https://gamepadly.com/sdk/recipes/three-js), [Phaser](https://gamepadly.com/sdk/recipes/phaser), and [React](https://gamepadly.com/sdk/recipes/react)
- **Touch phones & tablets?** Wrap any game with zero screen overlap in a Switch/Pocket [virtual handheld shell](https://gamepadly.com/sdk/guides/handheld) (`@gamepadly/sdk/handheld`)

## Adaptive haptics & capability tiers

One call — `p1.haptics.playPreset('recoil')` — automatically picks the best output available and returns which tier it used. Every higher tier falls back cleanly so the same game runs everywhere:

| Controller | Requires | What the player feels | Returns |
| :--- | :--- | :--- | :--- |
| DualSense (USB, Windows) | Optional [`/link`](https://gamepadly.com/sdk/guides/link) (L2) | 4-channel voice-coil haptics + controller speaker | `'4ch_vcm'` |
| Switch Pro | One WebHID click in desktop Chrome / Edge (L1) | Dual-band HD Rumble & 6-axis gyro | `'hd_rumble'` |
| DualSense | One WebHID click in desktop Chrome / Edge (L1) | Adaptive triggers, gyro, touchpad, lightbar + dual-motor rumble | `'dual_rumble'` |
| Xbox Series (Chrome / Edge) | Nothing — Gamepad API (L0) | Trigger motors + dual-motor rumble | `'impulse_triggers'` |
| Any standard controller | Nothing — Gamepad API (L0) | Dual-motor rumble (up to 4 players) | `'dual_rumble'` |
| Touch phone / tablet (Android, no physical controller) | Nothing (`navigator.vibrate()`) | Short phone vibration for game events (iOS WebKit unsupported) | `'mobile_vibrate'` |
| No controller | Nothing | No-op; game keeps running | `'none'` |

Verified on real hardware on **Windows (Chrome & Edge)**; macOS, Linux, Firefox, Safari, and mobile are implemented but not yet hardware-verified ([compatibility matrix](https://github.com/gamepadly/gamepadly-sdk/blob/main/COMPATIBILITY.md)). Built to be hardware-safe: never writes firmware or NVRAM, caps Switch Pro rumble at `0.85`, resets motors/triggers/lightbar on page close, and never probes local ports on load.

## Live examples

Single HTML files with built-in simulation (no controller required). You can also try the full [online controller tester](https://gamepadly.com/) built on this SDK.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <a href="https://gamepadly.com/sdk/examples/bridge-arcade"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-bridge-arcade.png" alt="Keyboard arcade shooter played with a controller" /></a><br />
      <a href="https://gamepadly.com/sdk/examples/bridge-arcade"><b>Keyboard → controller</b></a> · <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/bridge-arcade.html">Source</a>
    </td>
    <td width="50%" align="center" valign="top">
      <a href="https://gamepadly.com/sdk/examples/playground"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-playground.png" alt="Haptics playground with presets, triggers and lightbar" /></a><br />
      <a href="https://gamepadly.com/sdk/examples/playground"><b>Haptics playground</b></a> · <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/playground.html">Source</a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <a href="https://gamepadly.com/sdk/examples/handheld"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-handheld.png" alt="Virtual handheld Shadow DOM Switch and Pocket chassis wrapping a canvas game" /></a><br />
      <a href="https://gamepadly.com/sdk/examples/handheld"><b>Virtual handheld shell</b></a> · <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/handheld.html">Source</a>
    </td>
    <td width="50%" align="center" valign="top">
      <a href="https://gamepadly.com/sdk/examples/diagnostics"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-diagnostics.png" alt="Custom controller tester with circularity and drift" /></a><br />
      <a href="https://gamepadly.com/sdk/examples/diagnostics"><b>Controller diagnostics</b></a> · <a href="https://github.com/gamepadly/gamepadly-sdk/blob/main/examples/diagnostics.html">Source</a>
    </td>
  </tr>
</table>

<details>
<summary><strong>Test without a controller (Vitest / Jest in plain Node)</strong></summary>

`createMockPlayerHandle()` lets coding agents and CI test controller input and haptic routing with no physical hardware:

```ts
import { expect, it } from 'vitest';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';
import { createMockPlayerHandle } from '@gamepadly/sdk/game';

it('presses Space for the south button', () => {
  const pad = createMockPlayerHandle({ brand: 'xbox' });
  const target = new EventTarget();
  const pressed: string[] = [];
  target.addEventListener('keydown', (e) => pressed.push((e as KeyboardEvent).code));

  const bridge = createKeyMouseBridge({ player: pad, profile: 'platformer', keyTarget: target, autoRaf: false });
  bridge.start();
  pad.state.buttons.cross = true; // base name for south
  bridge.tick(1 / 60, 16);

  expect(pressed).toEqual(['Space']);
  expect(bridge.triggerHaptic('heavy_impact')).toBe('impulse_triggers');
  bridge.dispose();
});
```

</details>

<details>
<summary><strong>Entry points &amp; local development</strong></summary>

Each subpath is tree-shakeable ([measured bundle sizes](https://gamepadly.com/sdk/start/installation)):

| Import | Purpose |
| :--- | :--- |
| `@gamepadly/sdk` | Hub, P1–P4 players, action maps, haptics, adaptive triggers, lightbar, motion, touchpad, labels |
| `@gamepadly/sdk/bridge` | Drive existing keyboard & mouse games with a controller |
| `@gamepadly/sdk/game` | Mock controllers for tests, portable game contract & reference host |
| `@gamepadly/sdk/loop` | Fixed-step game loop, DPR-aware canvas stage & disposables |
| `@gamepadly/sdk/handheld` | Zero-dependency Shadow DOM Switch / Pocket virtual handheld shell & `<gamepadly-handheld>` |
| `@gamepadly/sdk/diagnostics` | 0% deadzone circularity, stick drift & button bounce analysis |
| `@gamepadly/sdk/audio` / `/mic` | Sample routing on `AudioContext` & microphone blow/level sensing |
| `@gamepadly/sdk/link` | Optional Windows USB DualSense 4-channel voice-coil & speaker bridge |
| `@gamepadly/sdk/browser` | All-in-one ESM bundle for CDN use |

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm build
pnpm docs:check   # type-check & run code blocks in docs, README, and llms.txt
pnpm docs:dev     # local docs site at http://127.0.0.1:4321/sdk
```

</details>

---

While at `0.x`, minor releases may change behavior with migration notes in [`CHANGELOG.md`](https://github.com/gamepadly/gamepadly-sdk/blob/main/CHANGELOG.md). Contributing: [`CONTRIBUTING.md`](https://github.com/gamepadly/gamepadly-sdk/blob/main/CONTRIBUTING.md). Security reports: [`SECURITY.md`](https://github.com/gamepadly/gamepadly-sdk/blob/main/SECURITY.md). License: [`MIT`](https://github.com/gamepadly/gamepadly-sdk/blob/main/LICENSE).
