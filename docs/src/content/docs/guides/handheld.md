---
title: Virtual handheld
description: Wrap any web game in a zero-dependency Shadow DOM virtual handheld shell for touch screens, with Switch landscape and Pocket portrait layouts.
sidebar:
  order: 12
---

`@gamepadly/sdk/handheld` wraps your game container in a Shadow DOM virtual handheld chassis with no screen overlap. Your game stays untouched inside a standard `<slot>`, while touch controls appear around it in a split-grip landscape layout (`'switch'`) or a vertical portrait layout (`'pocket'`).

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { mountHandheld } from '@gamepadly/sdk/handheld';

const hub = createGamepadly();
const p1 = hub.player(0);

const shell = mountHandheld(container, {
  target: hub,
  layout: 'auto', // 'switch' in landscape, 'pocket' in portrait
  theme: 'graphite', // 'graphite' | 'classic' | 'midnight'
  labelStyle: 'nintendo', // 'nintendo' | 'standard' | 'numbered'
});

// Fold the virtual shell automatically when a physical controller connects:
const syncShell = () => shell.setEnabled(hub.getSlots().length === 0);
syncShell();
hub.onCapabilitiesChange(syncShell);

// On teardown:
function destroy() {
  shell.dispose();
  hub.dispose();
}
```

Inputs from the virtual shell fuse directly into `hub.active` and `hub.player(0)` without appearing in `hub.getSlots()`, so physical controller slots stay separate and your existing `createActions()` or `createKeyMouseBridge()` code reads them automatically.

## Declarative custom element

If you prefer HTML attributes over calling `mountHandheld()`, register the `<gamepadly-handheld>` custom element:

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { defineHandheldElement } from '@gamepadly/sdk/handheld';

defineHandheldElement();

const hub = createGamepadly();
const el = document.querySelector('gamepadly-handheld') as
  | (HTMLElement & { attachTarget(target: typeof hub | null): void })
  | null;
el?.attachTarget(hub);
```

```html
<gamepadly-handheld theme="classic" layout="auto" label-style="nintendo">
  <canvas id="game"></canvas>
  <div slot="bezel">Score: 0</div>
</gamepadly-handheld>
```

Any element with `slot="bezel"` renders in the narrow toolbar strip beneath the recessed screen. Observed attributes (`theme`, `layout`, `label-style`, `disabled`, `fullscreen`, `inject-gamepad-api`) update the live shell when changed.

## Highlight active controls and linear triggers

Tell the shell which buttons and axes your game uses so unused controls recede visually while staying pressable. Enable `analogTriggers` to show a vertical drag cue on `ZL` / `ZR` (`L2` / `R2`), where sliding vertically after a press sweeps the analog trigger value smoothly between `1.0` and `0.0`:

```ts
import { mountHandheld } from '@gamepadly/sdk/handheld';

const shell = mountHandheld(container, {
  target: hub,
  activeControls: {
    activeButtons: ['south', 'east', 'l1'],
    activeAxes: ['leftStick', 'r2'],
    analogTriggers: true,
  },
});

// Update highlights dynamically when switching scenes or menus:
shell.setActiveControls({
  activeButtons: ['up', 'down', 'south'],
});
```

`activeButtons` highlights gameplay buttons using position names (`south`, `east`, `west`, `north`) or SDK base names (`cross`, `circle`, `square`, `triangle`, `l1`, `r1`, `l2Btn`, `r2Btn`, `up`, `down`, `left`, `right`). System pills (`−` / `+`) remain accessible at their neutral style.

## Options at a glance

| Option | Values | Default |
| :--- | :--- | :--- |
| `layout` | `'auto'`, `'switch'` (landscape split grips), `'pocket'` (portrait vertical deck) | `'auto'` |
| `theme` | `'graphite'`, `'classic'`, `'midnight'` | `'graphite'` |
| `labelStyle` | `'nintendo'` (`L / ZL`, `X / Y / A / B`), `'standard'` (`LT / LB`, `Y / X / B / A`), `'numbered'` (`L2 / L1`) | `'nintendo'` |
| `enabled` | `true` shows the chassis; `false` folds to transparent `<slot>` passthrough without unmounting the game | `true` |
| `fullscreen` | `true` removes outer border radius and applies safe-area insets for `100vw x 100dvh` shells | `false` |
| `haptics` | Button-press tactile ticks: `navigator.vibrate()` on Android and WebKit Taptic tick on iOS 17.4+ | `true` |
| `injectGamepadApi` | Also expose the virtual pad via `navigator.getGamepads()` for non-SDK games | `false` |
| `onUserGesture` | Callback fired inside touch gestures on the controls, ideal for unlocking Web Audio | `undefined` |
| `onLayoutChange` | Callback fired when the resolved layout switches between `'switch'` and `'pocket'` | `undefined` |

Every visual option has a matching setter on the returned handle (`setEnabled`, `setLayout`, `setTheme`, `setLabelStyle`, `setFullscreen`, `setActiveControls`).

## Mobile audio unlock and haptics

When your game uses `@gamepadly/sdk/link` for PC / mobile synthesized audio or samples, hook `onUserGesture` into `audio.unlockPcOutputSync()` so Web Audio unlocks synchronously inside the first tap on iOS Safari and Chrome iOS:

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { mountHandheld } from '@gamepadly/sdk/handheld';
import { createLinkAudio } from '@gamepadly/sdk/link';

const audio = createLinkAudio();
const hub = createGamepadly({ audio });

const shell = mountHandheld(container, {
  target: hub,
  onUserGesture: () => {
    audio.unlockPcOutputSync();
  },
});
```

On Android browsers, virtual button ticks coordinate with the SDK's `'mobile_vibrate'` fallback so pressing a virtual button never cuts off an active in-game explosion or sweep. Mobile browser behavior is implemented, not yet verified across every device; see [Compatibility](/sdk/compatibility).

## Third-party games without the SDK hub

Pass `injectGamepadApi: true` to expose the virtual handheld through the standard browser `navigator.getGamepads()` API. Physical controllers keep their own slots, and `shell.dispose()` restores `navigator.getGamepads()` cleanly:

```ts
import { mountHandheld } from '@gamepadly/sdk/handheld';

const shell = mountHandheld(container, {
  injectGamepadApi: true,
});
```

If you prefer to draw your own custom touch controls while reusing the SDK's input fusion, create a headless controller with `createHandheldController()` and attach it with `hub.attachVirtualInput(controller)`.

## Next steps

- [Virtual handheld live example](/sdk/examples#virtual-handheld-shell): try Switch and Pocket layouts, themes, passthrough, and `navigator.getGamepads()` injection in one HTML file.
- [Haptics](/sdk/guides/haptics): how `'mobile_vibrate'` and cross-brand haptic presets route on phones and controllers.
- [Audio and microphone](/sdk/guides/audio-and-mic): synchronous iOS Web Audio unlocking and sample playback.
- [`@gamepadly/sdk/handheld` API reference](/sdk/api/sdk/handheld): every exported function, option, and type.
