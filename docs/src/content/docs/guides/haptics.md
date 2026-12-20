---
title: Haptics
description: Play cross-brand haptic presets, custom pulses, sweeps, combos, and continuous textures that automatically route to each controller's best hardware.
sidebar:
  order: 4
---

Every haptic call picks the best output the controller has (DualSense voice coils, Switch Pro HD Rumble, Xbox
trigger motors, dual-motor rumble, or Android phone vibration when playing on touch with no controller) and returns
which one it used. See [haptic routing](/sdk/start/tiers#haptic-routing).

## Presets

```ts
const tier = p1.haptics.playPreset('recoil', { pan: 0.4, intensity: 0.8 });
```

`pan` runs from `-1` (left) to `1` (right), and `intensity` from `0` to `1`.

| Preset | Typical use | Base pulse |
| :--- | :--- | :--- |
| `'click'` | UI clicks and confirmations | 210 Hz, 26 ms |
| `'ratchet'` | Menu steps, dial notches | 180 Hz, 22 ms |
| `'wall_hit'` | Bumping into walls | 135 Hz, 65 ms |
| `'marble_click'` | Small objects tapping | 290 Hz, 32 ms |
| `'recoil'` | Gunshots | 115 Hz, 75 ms |
| `'heavy_impact'` | Taking a big hit | 75 Hz, 140 ms |
| `'lock_unlock'` | Locks and latches | 95 Hz, 120 ms |
| `'splash'` | Water | 90 Hz, 110 ms |
| `'boost'` | Dashes and speed boosts | 65 Hz, 160 ms |
| `'error_buzz'` | Rejected actions | 145 Hz, 95 ms |

## Pulses and sweeps

For custom effects, describe the vibration directly:

```ts
p1.haptics.pulse({ freqHz: 160, durationMs: 90, intensity: 0.7, pan: -0.5 });
p1.haptics.sweep({ fromPan: -1, toPan: 1, fromHz: 80, toHz: 220, durationMs: 400, intensity: 0.6 });
```

Frequencies around 25–360 Hz suit the DualSense voice coils. Other controllers approximate the same effect with
their own motors.

## Continuous textures

```ts
const engine = p1.haptics.createContinuous('engine');
engine.update({ intensity: throttle, speed: rpm / 8000 });
// later
engine.stop();
```

Textures: `'ice'`, `'metal'`, `'gravel'`, `'grass'`, `'water'`, `'engine'`, `'tension'`. Call `update()` every frame
with `intensity`, `speed`, `pan`, or `freqScale`.

## Combos

`p1.haptics.playComboPreset(id, pan)` plays multi-part effects tuned for specific moments: `'ratchet_tick'`,
`'lock_sweet_spot'`, `'lock_unlock'`, `'fish_bite'`, `'fish_splash'`, `'pistol'`, `'shotgun'`, `'bow_release'`,
`'thunder'`.

## Brand-specific calls

- `p1.haptics.rumble({ weak, strong, durationMs })`: plain dual-motor rumble on any controller.
- `p1.haptics.hdRumble({ left, right, durationMs })` and `hdSequence(steps)`: raw Switch Pro HD Rumble.
- `p1.triggers.pulseImpulse({ left, right, durationMs })`: Xbox impulse trigger motors.
- `p1.haptics.stop()`: stop everything on this controller.

To feel these hardware tiers on a physical controller without writing code, try the [Switch Pro controller tester](https://gamepadly.com/switch-pro-controller-tester) for HD Rumble or the [Xbox controller tester](https://gamepadly.com/xbox-controller-tester) for impulse triggers.

## Mobile fallback

On touch phones and tablets with no physical controller attached, `playPreset()`, `pulse()`, `sweep()`, `rumble()`,
`playComboPreset()`, and VCM/Quad sample routes automatically fall back to Android `navigator.vibrate()` and return
`'mobile_vibrate'`.

- **Gesture-safe and throttled.** Calls wait for user activation (`navigator.userActivation.hasBeenActive`) so cold
  page loads never trigger browser intervention warnings. Overlapping bursts are throttled while stronger impacts
  preempt weaker ones.
- **Coordinated with `@gamepadly/sdk/handheld`.** Short virtual button ticks never cancel an active in-game impact or
  sweep.
- **iOS WebKit limitation.** iOS Safari and Chrome iOS do not implement `navigator.vibrate()`, so in-game haptics
  return `'none'` there (`@gamepadly/sdk/handheld` still provides WebKit Taptic ticks on iOS 17.4+ for button
  presses).

If you call low-level routing helpers directly (`routeTactilePreset()`, `routeHapticPulse()`, `routeHapticSweep()`),
pass `allowMobileVibrate: true` on `HapticRouteContext` to enable the same fallback.

## Safety

The SDK clamps Switch Pro amplitudes, ends every effect with a neutral packet, and resets rumble, triggers,
continuous effects, and active mobile vibrations (`navigator.vibrate(0)`) on `pagehide`, blur, and `hub.dispose()`.
You do not need to stop effects on page exit yourself.
