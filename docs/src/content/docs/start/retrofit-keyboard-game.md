---
title: Retrofit a keyboard game
description: Make an existing keyboard and mouse web game playable with a controller in about 10 lines, without changing its game loop.
sidebar:
  order: 4
---

`@gamepadly/sdk/bridge` reads the controller and dispatches the `KeyboardEvent`s (and optionally pointer events)
your game already handles. The game code does not change.

```ts
import { createGamepadly } from '@gamepadly/sdk';
import { createKeyMouseBridge } from '@gamepadly/sdk/bridge';

const hub = createGamepadly();
const bridge = createKeyMouseBridge({ player: hub, profile: 'platformer' });
bridge.start();
```

## Built-in profiles

| Profile | Mapping |
| :--- | :--- |
| `'platformer'` | D-pad / left stick → arrow keys, south → Space, west → Z, east → X, R2 → Shift, start → Escape |
| `'arcade-4way'` | Arrow keys with key repeat for grid and puzzle games, south → Space, east → Escape, start → Enter |
| `'racing'` | Left stick steers (arrow keys), R2 → ArrowUp, L2 → ArrowDown, plus brake and throttle trigger effects |
| `'twin-stick'` | Left stick → WASD, right stick moves a virtual cursor, R2 / L2 click |

## A custom profile

```ts
const bridge = createKeyMouseBridge({
  player: hub,
  profile: {
    name: 'My shooter',
    keys: {
      'lx-': 'ArrowLeft',
      'lx+': 'ArrowRight',
      south: { code: 'Space', hapticOnPress: 'click' },
      r2: { code: 'KeyZ', hapticOnPress: 'recoil', threshold: 0.3 },
      start: 'Enter',
    },
    triggers: { right: 'weapon' },
  },
});
```

Keys are controller inputs (button names, `l2` / `r2`, or stick directions such as `'lx+'`). Values are an
`event.code`, or a rule with `threshold`, `repeatMs` for held keys, and `hapticOnPress`. `pointer` maps a stick to
a virtual mouse cursor. `triggers` applies DualSense adaptive trigger effects while the bridge runs.

## Haptics from game events

Key presses only tell the bridge what the player did. To feel what happened in the game, call `triggerHaptic` from
the game's own events:

```ts
game.onPlayerHit = (pan) => bridge.triggerHaptic('heavy_impact', { pan });
```

## Lifecycle

- `bridge.stop()` releases every held synthetic key. `bridge.dispose()` also resets triggers.
- `bridge.setProfile(...)` swaps mappings at runtime (for example, menu versus gameplay).
- By default the bridge drives itself with `requestAnimationFrame`. Pass `autoRaf: false` and call
  `bridge.tick(dt, now)` to run it from your own loop.
- Events go to `window` by default. Pass `keyTarget` if the game listens on a specific element.

See the [keyboard game example](/sdk/docs/examples#keyboard-game-bridge) for a before/after comparison.
