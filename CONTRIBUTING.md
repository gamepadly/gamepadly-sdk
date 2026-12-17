# Contributing to `@gamepadly/sdk`

Thanks for your interest in improving `@gamepadly/sdk`. Bug fixes, verified OS/browser/controller compatibility reports, non-standard `gamepadMappings` contributions, and documentation improvements are all welcome.

## Development setup

Requires **Node.js >= 20** and **pnpm**.

```bash
pnpm install
pnpm typecheck      # TypeScript strict check
pnpm test           # Vitest unit tests (no physical controller required)
pnpm build          # ESM subpath bundles, browser single-file bundle & .d.ts
pnpm docs:check     # Type-check & run code blocks in docs, README, llms.txt & examples
```

To preview the Starlight documentation site locally:

```bash
pnpm --dir docs install
pnpm docs:dev
```

## Engineering & hardware safety rules

All pull requests must preserve these core guarantees:

1. **Zero runtime dependencies**: Do not add runtime `dependencies` to `package.json`. Keep subpath exports tree-shakeable and SSR-safe (never crash when `window` or `navigator` is undefined).
2. **Hardware safety (read-only memory)**: Never write to controller firmware, flash, or NVRAM. Keep Switch Pro HD Rumble amplitudes clamped (`<= 0.85`), always send a neutral/stop packet when rumble finishes, and preserve `pagehide` / `beforeunload` emergency reset behavior.
3. **Zero hidden deadzone on raw axes**: Raw stick coordinates in `UnifiedInputState` must stay unmasked (0% deadzone) so diagnostics stay accurate; deadzones belong in `applyDeadzone()` or `createActions()`.
4. **No silent local network probing**: Never contact `127.0.0.1` or request WebHID/audio permissions on page load; elevated capabilities must only run from an explicit user gesture.
5. **No trademarked or restrictive assets/code**: Do not include Sony, Microsoft, or Nintendo trademarked graphics/icons, and do not introduce GPL/AGPL/non-commercial code.

## Submitting compatibility reports

The easiest way to help without writing code is testing the [live examples](https://gamepadly.com/sdk/examples) on macOS, Linux, Firefox, Safari, mobile browsers, or third-party controllers and opening a **Hardware / OS Compatibility Report** issue. Verified reports are promoted in [`COMPATIBILITY.md`](./COMPATIBILITY.md).

## Pull requests

- Keep each PR focused on a single bug fix, feature, or docs improvement.
- Add or update Vitest unit tests for runtime behavior changes (use `createMockPlayerHandle()` or protocol-level tests so CI runs cleanly in Node).
- Run `pnpm typecheck && pnpm test && pnpm build && pnpm docs:check` before opening the PR.
- All contributions are licensed under the [MIT License](./LICENSE).
