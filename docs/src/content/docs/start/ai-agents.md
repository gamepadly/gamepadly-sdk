---
title: AI coding agents
description: Give Claude Code, Cursor, Codex, or any coding agent what it needs to add controller support to a web game with @gamepadly/sdk.
sidebar:
  order: 5
---

Coding agents can build a playable web game in minutes, but they rarely add controller support. The SDK ships a
single-file guide written for them.

## Point the agent at llms.txt

[`https://gamepadly.com/sdk/llms.txt`](https://gamepadly.com/sdk/llms.txt) covers installation, the subpath
modules, button naming, four recipes, and the rules below in one page. A prompt that works well:

```text
Read https://gamepadly.com/sdk/llms.txt and add cross-brand controller input, triggers, and haptics to this web
game using @gamepadly/sdk (pure browser L0/L1 by default, no Gamepadly Link required). Keep keyboard and mouse
working via createActions() or createKeyMouseBridge(), dispose cleanly on unmount, and add a hardware-free Vitest
test with createMockGameSDK().
```

These docs are also available as plain text for agents that prefer the full reference:

- [`/sdk/llms.txt`](/sdk/llms.txt): curated single-file integration guide (recipes and rules)
- [`/sdk/llms-small.txt`](/sdk/llms-small.txt): condensed guides (without API reference)
- [`/sdk/llms-full.txt`](/sdk/llms-full.txt): every docs page and API reference in one file

## Rules to keep in the prompt

1. **Never call `connectWebHID()` or Link connection functions on page load.** Browsers require a user gesture.
2. **Never write controller firmware or settings.** All WebHID output is temporary runtime state.
3. **Always dispose** the hub, bridge, and loop on unmount so triggers and rumble reset.
4. **Never require Link for gameplay.** Treat L2 audio as an optional enhancement.
5. **Use position-based button names and `getButtonLabel()`.** Never assume the player holds one brand.

## Why it works well for agents

- **Observable results.** Haptic calls return which output actually played, so an agent can log and assert it.
- **Tests without hardware.** `createMockGameSDK()` from `@gamepadly/sdk/game` gives the agent a fake controller it
  can press in Vitest or Jest. See [Games and testing](/sdk/guides/games-and-testing).
- **One file to read.** The browser bundle and `llms.txt` let an agent produce a single HTML file that runs as-is.
