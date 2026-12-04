---
title: Installation
description: Install @gamepadly/sdk from npm or load it from a CDN in a single HTML file with no build step.
sidebar:
  order: 1
---

## npm

```bash
npm install @gamepadly/sdk
# or
pnpm add @gamepadly/sdk
```

The package is ESM-only, ships TypeScript declarations, and has **zero runtime dependencies**. Each feature
lives in its own subpath so bundlers only include what you import:

| Import | Use it for |
| :--- | :--- |
| `@gamepadly/sdk` | The hub: players, input, action maps, haptics, triggers, lightbar, motion, touchpad |
| `@gamepadly/sdk/bridge` | Driving an existing keyboard/mouse game with a controller |
| `@gamepadly/sdk/loop` | A fixed-step game loop, a DPR-aware canvas stage, and disposables |
| `@gamepadly/sdk/game` | The portable mini-game contract, a reference host, and test mocks |
| `@gamepadly/sdk/diagnostics` | Building your own controller tester (circularity, drift, bounce) |
| `@gamepadly/sdk/audio` | Sample playback and routing on any `AudioContext` |
| `@gamepadly/sdk/mic` | Microphone blow detection and level metering |
| `@gamepadly/sdk/link` | Optional L2 DualSense 4-channel audio |
| `@gamepadly/sdk/browser` | Everything above as one browser ESM file |

## A single HTML file, no build step

Load the browser bundle from a CDN inside a module script:

```html
<script type="module">
  import { createGamepadly } from 'https://esm.sh/@gamepadly/sdk@0.6.0/browser';

  const hub = createGamepadly();
  // ...
</script>
```

Pin the version in the URL so a future release cannot change your page. Every
[live example](/sdk/docs/examples) is one HTML file written this way.

## Browser requirements

- **Secure context.** The Gamepad API and WebHID only work over HTTPS (or `localhost`).
- **User gesture for WebHID.** `hub.connectWebHID()` opens the browser's device picker, so call it from a click
  handler, never on page load.
- **Input arrives after a button press.** Browsers hide connected controllers until the player presses a button
  on the page. Show a "press any button" hint until `p1.input.getState().connected` is true.

See [Compatibility](/sdk/docs/compatibility) for the browser and operating system matrix.
