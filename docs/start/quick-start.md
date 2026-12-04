---
title: Quick start
description: Add controller input, adaptive triggers, and haptics to a new web game with @gamepadly/sdk.
sidebar:
  order: 2
---

This page builds the input layer for a new game: movement, a fire button that works on controller, keyboard, and
mouse, DualSense adaptive triggers, and haptics that fall back on every other controller. Already have a keyboard
game? See [Retrofit a keyboard game](/sdk/docs/start/retrofit-keyboard-game) instead.

## 1. Create the hub

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly();
const p1 = hub.player(0); // P1; hub.player(1) is P2, and so on
```

`createGamepadly()` listens for controllers being plugged in and out, and resets triggers and rumble when the page
closes. Nothing prompts the player: this is the L0 tier, which works with any controller the browser exposes.

## 2. Map inputs to actions

```ts
const actions = p1.createActions({
  actions: {
    fire: ['r2', 'Space', 'MouseLeft'],
    jump: ['south', 'KeyW', 'ArrowUp'],
  },
  axes: {
    moveX: { stick: 'lx', negativeKeys: ['KeyA', 'ArrowLeft'], positiveKeys: ['KeyD', 'ArrowRight'] },
  },
});
```

Each action lists every binding that should trigger it: controller buttons, triggers, stick directions, keyboard
`event.code` values, and mouse buttons. `south` is the bottom face button on every controller (Xbox A, PlayStation
Cross, Nintendo B). See [Buttons and layouts](/sdk/docs/guides/buttons-and-layouts).

## 3. Read actions in your loop

```ts
import { createGameLoop } from '@gamepadly/sdk/loop';

const loop = createGameLoop({
  fixedStep: 1 / 60,
  onUpdate(dt, now) {
    actions.update(p1.input.getState(), now);

    player.x += actions.axis('moveX') * SPEED * dt;
    if (actions.justPressed('jump')) player.jump();
    if (actions.justPressed('fire')) {
      const tier = p1.haptics.playPreset('recoil', { pan: 0.4 });
      // tier tells you what actually played: '4ch_vcm' | 'hd_rumble' | 'impulse_triggers' | 'dual_rumble' | 'none'
    }
  },
  onRender() {
    draw();
  },
});
loop.start();
```

`createGameLoop` is optional; call `actions.update()` from whatever loop you already have.

## 4. Offer the WebHID upgrade

```ts
connectButton.addEventListener('click', () => hub.connectWebHID());

const syncTriggers = () => p1.triggers.applyPreset('weapon', 'right');
syncTriggers();
hub.onCapabilitiesChange(syncTriggers);
```

`connectWebHID()` must run inside a click. When the player picks a DualSense, the hub upgrades it to L1: adaptive
triggers, gyro, touchpad, and lightbar. Re-apply trigger effects in `onCapabilitiesChange`, because they only take
effect once the WebHID connection exists. On other controllers `applyPreset` does nothing.

## 5. Clean up

```ts
function destroy() {
  loop.dispose();
  actions.dispose();
  hub.dispose(); // stops rumble and resets triggers and lightbar on every controller
}
```

Always dispose when your game unmounts. A trigger effect left applied stays on the controller until something
resets it.

## Next steps

- [Haptics](/sdk/docs/guides/haptics) and [Adaptive triggers](/sdk/docs/guides/adaptive-triggers) list every preset.
- [Testing without hardware](/sdk/docs/guides/games-and-testing) shows how to unit-test this code in CI.
- [Examples](/sdk/docs/examples) has complete single-file pages you can copy.
