---
title: Buttons and layouts
description: Position-based button names, brand-aware on-screen labels, and handling controllers with non-standard Gamepad API mappings.
sidebar:
  order: 2
---

## Name buttons by position

Face buttons carry different labels on every brand. The button Xbox prints **A** is **Cross** on PlayStation and
**B** on Nintendo. Bind by position so the same code works everywhere:

| Name | Position | Xbox | PlayStation | Nintendo |
| :--- | :--- | :--- | :--- | :--- |
| `south` | bottom face button | A | Cross | B |
| `east` | right face button | B | Circle | A |
| `west` | left face button | X | Square | Y |
| `north` | top face button | Y | Triangle | X |
| `select` | left center button | View | Create | Minus |
| `start` | right center button | Menu | Options | Plus |
| `home` | logo button | Guide | Home | Home |

Shoulders and sticks use `l1`, `r1`, `l2` / `r2` (analog) or `l2Btn` / `r2Btn` (digital), `l3`, `r3`, and the
D-pad uses `up`, `down`, `left`, `right`.

The aliases resolve to the SDK's underlying names (`south` → `cross`, `start` → `options`, ...), so older code
that uses `cross` or `options` keeps working. `resolveButtonName()` performs the same lookup if you need it.

## Show the label the player sees

```ts
import { getButtonLabel } from '@gamepadly/sdk';

const brand = p1.getCapabilities().identity.brand;
hint.textContent = `Press ${getButtonLabel('south', brand)} to jump`; // "A", "Cross", or "B"
```

Generic and unknown controllers get the A / B / X / Y labels most PC pads print. Labels are plain text. Draw your
own icons if you want glyphs. Re-render prompts in `hub.onCapabilitiesChange`, since the player can switch
controllers mid-game.

## Switch 2 Pro over USB

The USB controller (`057E:2069`) reports GL as `buttons.paddleL`, GR as `buttons.paddleR` and C as `buttons.c`. Capture remains `buttons.touchpadClick`. These buttons are independent in native reports. A controller presenting itself as an older Switch Pro or an Xbox controller exposes only the buttons in that layout.

From a click, call `hub.connectWebHID({ brand: 'nintendo' })`. If the selected `switch2_pro` slot stays at `standard_input.availability === 'configuration_required'`, offer a separate button that calls `hub.hid.startSwitch2ProUsb(slotId)`. Select the same device in the USB picker. This requests access to its vendor interface, starts input and closes the interface. The method returns `true` when HID reports arrive. Handle cancellation and USB errors. Already streaming controllers need no USB prompt.

This path has been tested with simulated USB reports. Check motion, rumble and battery capabilities separately. The SDK scales the full 12-bit stick range around 2048 and does not read this model's calibration from flash.

`hub.disconnectWebHID(slotId, { forget: true })` also requests removal of the selected WebUSB grant. After a reload, the SDK does this only if the connected device is the sole match in both APIs. If several controllers match, use the browser's site settings to remove the USB grant.

## Individual Joy-Con controllers

When the browser exposes separate controllers, each has its own slot. `identity.model` is `'joycon'`. Use `identity.joyCon?.generation` (1 or 2) and `identity.joyCon?.side` (`'left'` or `'right'`) to choose the layout. A paired controller has no side. Switch Pro and Xbox compatibility modes use their own layouts.

If the browser combines a single first-generation pair into one standard Gamepad (`057E:200E`), connecting one side via WebHID leaves only the other side's input on the paired slot. Use `slot.pairedJoyConSide` to identify that remaining side for automatic switching. The paired slot keeps its original identity. Once both sides use WebHID, the SDK hides the paired slot.

With a recognized layout, read `lx`, `ly` and ZL on the left, or `rx`, `ry` and ZR on the right. The SDK uses upright stick directions, including for a [single Joy-Con mapped horizontally by Chromium](https://chromium.googlesource.com/chromium/src/+/main/device/gamepad/nintendo_controller.cc). Both sides have `buttons.sl` and `buttons.sr`. Only Joy-Con 2 (R) has `buttons.c`. The left Capture button is `buttons.touchpadClick`.

Basic Gamepad API input needs no picker. For motion and HD Rumble, call `hub.connectWebHID({ brand: 'nintendo', productId: slot.identity.productId })` from a click on the desired controller. Each side has its own permission. Check capabilities after reports arrive. The Switch 2 Pro USB startup method does not apply to Joy-Con.

## Non-standard layouts

To see how the SDK maps the browser's buttons, check
`p1.input.getState().mapping`:

| Value | Meaning |
| :--- | :--- |
| `'standard'` | Standard layout, indices are reliable |
| `'nonstandard'` | The browser reported no standard mapping; buttons may be misnamed |
| `'custom'` | A custom rule or a built-in Switch 2 Pro or Joy-Con layout applies. Your rules take priority. |
| `'hid'` | Decoded directly from WebHID reports |
| `'none'` | No controller (keyboard / mouse or disconnected) |

`'nonstandard'` is more common in Firefox and Safari and with some third-party pads. When you see it, you can:

1. Show the player a hint that buttons may be mixed up.
2. For DualSense, Switch Pro, Switch 2 Pro or an individual Joy-Con, offer `hub.connectWebHID()` to read the controller directly.
3. Pass your own layout:

```ts
import { createGamepadly } from '@gamepadly/sdk';

const hub = createGamepadly({
  gamepadMappings: [
    {
      match: (pad) => pad.mapping === '' && pad.id.includes('Vendor: 0079'),
      buttons: { cross: 2, circle: 1, square: 3, triangle: 0 },
      axes: { rx: 3, ry: { index: 4, invert: true } },
      triggers: { l2: { axis: 2 }, r2: { button: 7 } },
    },
  ],
});
```

The first rule whose `match` returns true is used. `buttons` maps SDK button names to raw button indices, `axes`
maps sticks to raw axis indices, and `triggers` reads each analog trigger from a button value or an axis (signed
`-1..1` axes are rescaled to `0..1`). The indices above are illustrative: log `navigator.getGamepads()` for your
controller to find the real ones. The [compatibility matrix](/sdk/compatibility) tracks which combinations have
been verified.
