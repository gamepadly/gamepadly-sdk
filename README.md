# @gamepadly/sdk

Controller support for web games, in one prompt.

[![npm](https://img.shields.io/npm/v/@gamepadly/sdk)](https://www.npmjs.com/package/@gamepadly/sdk)
[![CI](https://github.com/gamepadly/gamepadly-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/gamepadly/gamepadly-sdk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

`@gamepadly/sdk` is an open-source JavaScript library that adds Xbox, PlayStation and Switch controller support to
web games, with haptics and DualSense adaptive triggers. Give your coding agent one prompt, or add it yourself in about
ten lines. It has no runtime dependencies and runs in the player's browser: no install, no account, no server.

[Docs](https://gamepadly.com/sdk) · [llms.txt](https://gamepadly.com/sdk/llms.txt) ·
[Examples](https://gamepadly.com/sdk/examples) · [Compatibility](./COMPATIBILITY.md) · [Changelog](./CHANGELOG.md)

<table>
  <tr>
    <td width="33%" valign="top">
      <a href="https://gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-bridge-arcade.png" width="250" alt="A keyboard arcade shooter played with a controller through the bridge" /></a><br />
      <a href="https://gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html"><b>Keyboard game → controller</b></a>
    </td>
    <td width="33%" valign="top">
      <a href="https://gamepadly.github.io/gamepadly-sdk/examples/playground.html"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-playground.png" width="250" alt="The haptics playground: presets, trigger effects, lightbar and the output each call used" /></a><br />
      <a href="https://gamepadly.github.io/gamepadly-sdk/examples/playground.html"><b>Haptics playground</b></a>
    </td>
    <td width="33%" valign="top">
      <a href="https://gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html"><img src="https://raw.githubusercontent.com/gamepadly/gamepadly-sdk/main/docs/src/assets/example-diagnostics.png" width="250" alt="The diagnostics example: stick circularity, drift verdicts and a button checklist" /></a><br />
      <a href="https://gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html"><b>Custom controller tester</b></a>
    </td>
  </tr>
</table>

## Use it with a coding agent

Paste this into Claude Code, Cursor, Codex, GitHub Copilot or any agent that can read a URL:

```text
Read https://gamepadly.com/sdk/llms.txt, then add controller support to this game with @gamepadly/sdk.
Keep keyboard and mouse working, add haptics to the main game events,
and write a test that runs without a controller.
```

[`llms.txt`](./llms.txt) is one page written for agents: which API to use in which situation, copy-ready recipes, the
mistakes to avoid, and a test template. [More prompts](https://gamepadly.com/sdk/start/ai-agents).

## Or add it yourself

```bash
npm install @gamepadly/sdk
```

### An existing keyboard game

The bridge reads the controller and presses the keys your game already listens for. The game's code does not change.

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({ player: hub, profile: 'platformer' });
bridge.start(); // D-pad and left stick → arrow keys, A / Cross → Space, ...

// Then make the game's own events felt:
bridge.triggerHaptic('heavy_impact', { pan: -0.5 });
```

Custom key maps, mouse-aimed games and games that listen on a canvas:
[Add a controller in 5 minutes](https://gamepadly.com/sdk/start/add-controller).

### A new game

Bind each action to controller, keyboard and mouse at once, and read it once per frame:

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

Buttons are named by position, so `south` is A on Xbox, Cross on PlayStation and B on Nintendo, and
`getButtonLabel('south', brand)` gives the name printed on the player's controller.
[Start a new game](https://gamepadly.com/sdk/start/quick-start).

### A single HTML file

No build step: load the browser build from a CDN.

```html
<script type="module">
  import { createGamepadly, createKeyMouseBridge } from 'https://esm.sh/@gamepadly/sdk@0.10.0/browser';

  const hub = createGamepadly();
  createKeyMouseBridge({ player: hub, profile: 'arcade-4way' }).start();
</script>
```

## The right motor on every controller

One call, `p1.haptics.playPreset('recoil')`, plays on whatever the controller has and returns which output it used,
so you can log it or assert on it in tests:

| Controller | What the player feels | Returns |
| :--- | :--- | :--- |
| DualSense with optional 4-channel audio (Windows, USB) | Voice-coil haptics, panned left and right | `'4ch_vcm'` |
| Switch Pro Controller, connected with one click (WebHID) | HD Rumble | `'hd_rumble'` |
| Xbox Series controller in Chrome or Edge | Trigger motors and rumble | `'impulse_triggers'` |
| DualSense and other controllers | Dual-motor rumble | `'dual_rumble'` |
| No controller | Nothing; the game keeps running | `'none'` |

To feel the difference, plug a controller into the [online controller tester](https://gamepadly.com/), built on this
SDK.

## Test without a controller

`createMockPlayerHandle()` is a fake controller you press in code. Tests run in Vitest or Jest in plain Node:

```ts
import { expect, it } from 'vitest';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';
import { createMockPlayerHandle } from '@gamepadly/sdk/game';

it('presses Space for the south button', () => {
  const pad = createMockPlayerHandle({ brand: 'xbox' });
  const target = new EventTarget();
  const pressed: string[] = [];
  target.addEventListener('keydown', (e) => pressed.push((e as KeyboardEvent).code));

  const bridge = createKeyMouseBridge({
    player: pad,
    profile: 'platformer',
    keyTarget: target,
    autoRaf: false, // drive it with tick()
  });
  bridge.start();
  pad.state.buttons.cross = true; // mock state uses base names: south is `cross`
  bridge.tick(1 / 60, 16);

  expect(pressed).toEqual(['Space']);
  expect(bridge.triggerHaptic('heavy_impact')).toBe('impulse_triggers');
  bridge.dispose();
});
```

## What needs what

| Feature | Needs |
| :--- | :--- |
| Input from any controller, up to four players, dual-motor rumble, Xbox impulse triggers | Nothing. Works through the Gamepad API with no prompt |
| DualSense adaptive triggers, gyro, touchpad and lightbar; Switch Pro HD Rumble and gyro | One WebHID permission click in desktop Chrome or Edge |
| DualSense speaker and 4-channel voice-coil haptics | Optional: Windows and a USB DualSense, through [`@gamepadly/sdk/link`](https://gamepadly.com/sdk/guides/link) |

Every feature falls back on controllers and browsers that lack it, so the same code runs everywhere. The docs call
these three levels L0, L1 and L2.

Verified on real hardware so far: Windows with Chrome and Edge. macOS, Linux, Firefox, Safari and mobile browsers
are implemented but not yet verified. The [compatibility matrix](./COMPATIBILITY.md) tracks every combination.

## What's in the package

Each entry point is a separate import, so your bundle only contains what you use.
[Measured sizes](https://gamepadly.com/sdk/start/installation).

| Import | Use it for |
| :--- | :--- |
| `@gamepadly/sdk` | The hub: players, input, action maps, haptics, triggers, lightbar, motion, touchpad, button labels |
| `@gamepadly/sdk/bridge` | Driving an existing keyboard and mouse game with a controller |
| `@gamepadly/sdk/game` | Mock controllers for tests, a portable game contract and a reference host |
| `@gamepadly/sdk/loop` | A fixed-step game loop, a DPR-aware canvas stage and disposables |
| `@gamepadly/sdk/diagnostics` | Building your own controller tester: stick circularity, drift, button bounce |
| `@gamepadly/sdk/audio` | Sample playback and routing on any `AudioContext` |
| `@gamepadly/sdk/mic` | Microphone blow detection and level metering |
| `@gamepadly/sdk/link` | Optional DualSense speaker and 4-channel audio |
| `@gamepadly/sdk/browser` | Everything above in one ESM file, for CDN use |

## Safe for the hardware

- Reads controller firmware information but never writes firmware or controller memory.
- Caps Switch Pro HD Rumble amplitude at 0.85 to protect its actuators.
- Resets rumble, trigger effects and the lightbar when the page closes, and on `dispose()`.
- Opens the WebHID device picker only from a user click, and never probes local network ports on page load.

## Examples

Each one is a single HTML file you can open, read and copy, with a simulation mode for trying it without a controller.

| Example | Live | Source |
| :--- | :--- | :--- |
| Keyboard game → controller | [Open](https://gamepadly.github.io/gamepadly-sdk/examples/bridge-arcade.html) | [`bridge-arcade.html`](./examples/bridge-arcade.html) |
| Haptics playground | [Open](https://gamepadly.github.io/gamepadly-sdk/examples/playground.html) | [`playground.html`](./examples/playground.html) |
| Custom controller tester | [Open](https://gamepadly.github.io/gamepadly-sdk/examples/diagnostics.html) | [`diagnostics.html`](./examples/diagnostics.html) |

The live pages are served unchanged from this repository's `examples/` folder on GitHub Pages. Screenshots and
descriptions are on the [Examples](https://gamepadly.com/sdk/examples) docs page.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm docs:check   # type-check and run the code in the docs, README and llms.txt
pnpm docs:dev     # docs site at http://127.0.0.1:4321/sdk, see docs/README.md
```

While the SDK is at `0.x`, minor versions can change behavior, always with migration notes in the
[changelog](./CHANGELOG.md). Report security issues as described in [SECURITY.md](./SECURITY.md).

## License

[MIT](./LICENSE)
