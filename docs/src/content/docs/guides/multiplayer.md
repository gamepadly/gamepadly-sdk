---
title: Multiple players
description: Handle up to four local controllers, hotplugging, the active controller, and WebHID connections.
sidebar:
  order: 6
---

## Player handles

```ts
const p1 = hub.player(0);
const p2 = hub.player(1);
```

`hub.player(n)` returns a handle for the n-th connected controller (0-based, up to four). A handle keeps working
while controllers come and go: if nothing is connected at that position, it reads an idle, disconnected state and
its outputs do nothing. You can also pass a slot ID (`'hid-1'`, `'gp-0'`) to bind to one specific controller.

`hub.active` is the active controller: the first one connected, or the one just connected over WebHID. Change it
with `hub.hid.setActiveSlot(slotId)`. For testers that should follow whichever controller the player touches, see
`createControllerTelemetry()` in [Diagnostics](/sdk/docs/guides/diagnostics), which switches automatically.

## Connected controllers

```ts
hub.getSlots(); // [{ id, playerNumber, source, identity, battery, lastActivityAt, ... }]

hub.onCapabilitiesChange(({ slots, active }) => {
  renderPlayerList(slots);
});
```

The listener fires on connect, disconnect, WebHID upgrade, and active-controller changes. It returns an
unsubscribe function.

A DualSense or Switch Pro connected through both the Gamepad API and WebHID appears once, as its WebHID slot.

## WebHID connections

```ts
connectButton.onclick = () => hub.connectWebHID(); // must be inside a click
await hub.reconnectAuthorized(); // reattach controllers the player approved before, no prompt
await hub.disconnectWebHID(); // the active controller; pass a slot ID for another
await hub.disconnectWebHID('hid-1', { forget: true }); // also revoke the browser permission
```

## Seats for local multiplayer games

The [game contract](/sdk/docs/guides/games-and-testing) in `@gamepadly/sdk/game` adds seat management on top of
this: a host decides which controller sits in which seat, and the game reads `sdk.players.get(seat)`.
