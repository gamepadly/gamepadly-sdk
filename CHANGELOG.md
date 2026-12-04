# Changelog

All notable changes to `@gamepadly/sdk` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). While in `0.x`, minor versions (`0.x.0`) may introduce additive features and occasional breaking changes (always documented here with migration notes); patch versions (`0.x.y`) are strictly backward-compatible bug fixes.

## [Unreleased]

### Changed
- The three examples are about 40% shorter and easier to read. Each one is still a single HTML file: the styles shared by all three are one short block, the SDK is a plain `import` from esm.sh, and the simulated and real controllers in the diagnostics example go through the same rendering code. The keyboard game example shows the exact integration code it runs. The `?local` switch for loading `../dist/browser.js` is gone.

## [0.7.0] - 2026-12-04

### Added
- **Documentation site** at https://gamepadly.com/sdk: getting started, guides for every subpath, an API reference generated from the source, the compatibility matrix, and `llms-small.txt` / `llms-full.txt` generated from the same pages alongside the curated `llms.txt`. The whole site (pages, components, and Astro config) lives in [`docs/`](./docs); preview it locally with `pnpm docs:dev`. The home page and the Get started pages are also in Chinese.
- Every docs page is also served as Markdown at its URL plus `.md`, for coding agents.
- `pnpm docs:check` (run in CI) type-checks every TypeScript / JavaScript code block in the docs, README and `llms.txt` against the source, runs the test examples, and checks that pinned CDN versions match `package.json`.

### Changed
- **`createKeyMouseBridge()` dispatches keyboard events on `document` by default** (was `window`; falls back to `window` where there is no `document`). Events bubble from `document` to `window`, so games listening on either now work without `keyTarget`. Before, games listening on `document` silently received nothing unless `keyTarget: document` was passed.
- `llms.txt` rewritten as a step-by-step guide for coding agents: a recipe table, the bridge, action maps, WebHID, tests without a controller, rules and a "done when" checklist.
- The examples index page (`examples/index.html`) is replaced by the docs [Examples](https://gamepadly.com/sdk/examples) page; the GitHub Pages root redirects there.
- `llms.txt`: listed the real tactile and trigger preset IDs (the previous list had names that do not exist) and stopped claiming L0 works on every browser.
- Live examples moved to URLs that match the repo folder: `https://gamepadly.com/sdk/examples/*` (old `/sdk/demos/*` URLs redirect with 301) and `https://gamepadly.github.io/gamepadly-sdk/examples/*.html` (old Pages URLs forward). `bridge-arcade-demo.html` and `diagnostics-demo.html` are now `bridge-arcade.html` and `diagnostics.html`.
- Diagnostics example: chips for L2 / R2 / Create now light up, and labels follow the connected brand.

### Migration notes
- A game that handles the same key on both `window` and `document` now receives bridged keys on both. Pass `keyTarget: window` to keep the old behavior.
- Games that listen on an element (for example a focused canvas) still need `keyTarget: thatElement`, as before.

## [0.6.0] - 2026-12-04

### Added
- **Position-based button names**: action maps (`createActions()` / `createActionTracker()`) and key/mouse bridge profiles accept `south`, `east`, `west`, `north`, `select`, `start`, and `home` alongside the existing names. `south` is the bottom face button on every brand (Xbox A, PlayStation Cross, Nintendo B). Exported `BUTTON_ALIASES`, `resolveButtonName()`, `ButtonAlias`, and `ButtonInput`.
- **`getButtonLabel(button, brand)`**: plain-text prompt labels that match what is printed on the player's controller (`'A'` / `'Cross'` / `'B'`, `'RT'` / `'R2'` / `'ZR'`, ...).
- **Gamepad API mapping awareness**: every `UnifiedInputState` now carries `mapping` (`'standard' | 'nonstandard' | 'custom' | 'hid' | 'none'`). When the browser reports a non-standard layout, `getCapabilities()` explains it in `standard_input.reason`.
- **Custom layouts**: `createGamepadly({ gamepadMappings })`, `new DualSenseControllerManager({ gamepadMappings })`, and `manager.setGamepadMappings()` remap buttons, stick axes (with optional inversion), and analog triggers read from buttons or axes. Exported `GamepadMappingRule`, `GamepadAxisSource`, `GamepadTriggerSource`, `InputMapping`, and `DualSenseControllerManagerOptions`.
- Tests for the haptic routing fallback chain (`4ch_vcm → hd_rumble → impulse_triggers → dual_rumble → none`), button aliases, and mapping rules.

### Changed
- **Compatibility matrix now reflects actual hardware verification**: only Windows + desktop Chrome / Edge is marked **Verified**. macOS, Linux, Firefox, Safari, mobile browsers, and third-party pads are **Implemented (Untested)** until confirmed on hardware. Added a section on non-standard Gamepad API mappings.
- README and `llms.txt` use position-based names, document layouts, and state line counts that match the code.

### Migration notes
- No breaking runtime changes. If you construct `UnifiedInputState` objects by hand (instead of `createEmptyInput()`), add `mapping: 'none'` (or the appropriate value) to satisfy the new required field.

## [0.5.0] - 2026-12-04

### Added
- **Protocol v1.1 client in `@gamepadly/sdk/link`**:
  - `connectDualSenseViaCompanion()` now follows the `Gamepadly Link v0.4.0` (`protocol/v1.1`) handshake: probes `/api/health`, acquires an Origin-bound session via `POST /api/session` (triggering Link's native tray consent prompt on third-party origins), enumerates `/api/devices` with `X-Gamepadly-Token`, and reuses the session token when opening `/ws/haptics`.
  - Added typed `DualSenseAudioConnectError` codes: `'link_outdated'`, `'user_denied'`, `'consent_timeout'`, `'consent_busy'`, `'origin_not_allowed'` (preserving existing `'link_not_running'`, `'no_set_sink_id'`, `'dualsense_audio_not_found'`, and `'failed'`), plus optional `retryAfterSec` on failure results.
  - Exported `CompanionRequestError`, `CompanionErrorCode`, `LINK_RELEASES_URL`, and `CompanionHealth.originAuthorized`.
  - Added `options.minProtocolVersion` to `connectDualSenseViaCompanion()`.
- **Self-contained inline AudioWorklet**:
  - Bundled `GamepadlyWasapiCaptureProcessor` into a lazy-loaded module (`src/link/workletSource.ts`, loaded via Blob URL and immediately revoked after registration) so third-party origins and GitHub Pages subpaths no longer fail with `/haptic-worklet.js` 404s.
  - Added optional `workletUrl` in `ThreeLayerAudioEngineOptions` for strict-CSP hosts that disallow `blob:` worklets.
- **Cross-brand haptic routing observability**:
  - Exported `HapticRouteTier` (`'4ch_vcm' | 'hd_rumble' | 'impulse_triggers' | 'dual_rumble' | 'none'`).
  - `routeHapticPulse()`, `routeHapticSweep()`, `routeTactilePreset()`, `player.haptics.{pulse, sweep, playPreset}()`, and `bridge.triggerHaptic()` now return the actual `HapticRouteTier` selected (100% backward compatible with `void` callers).
- **AI Coding Agent & standalone developer resources**:
  - Added `llms.txt` (concise integration guide for AI coding agents), `COMPATIBILITY.md`, `CHANGELOG.md`, and 3 standalone top-level demos deployed to GitHub Pages (`playground.html`, `bridge-arcade-demo.html`, `diagnostics-demo.html`).

## [0.4.3] - 2026-12-04

### Changed
- Tuned DualSense controller speaker default baseline gain (`dsSpeakerGainValue = 0.65`, preamp/volume defaults) to pair cleanly with `Gamepadly Link v0.3.3` system-volume mirroring.
- Parsed `syncSystemVolume` in `ThreeLayerAudioEngine.probeCompanion()` and preserved mute state across `setGains()` updates.

## [0.4.2] - 2026-12-03

### Fixed
- Added `BroadcastChannel` tab-ownership gating in `@gamepadly/sdk/game` and `@gamepadly/sdk/loop` so background browser tabs pause loops and cannot steal rumble or adaptive trigger writes from the active foreground tab.

## [0.4.1] - 2026-12-03

### Fixed
- Kept PC-bus audio audible for unassigned multiplayer seats in `createGameHost()`.
- Hardened async microphone start/stop race conditions in `@gamepadly/sdk/mic` and aligned Sony mock capabilities.

## [0.4.0] - 2026-12-03

### Added
- Added `@gamepadly/sdk/diagnostics` subpath (`createControllerTelemetry()`, 72-sector 360° circularity, resting drift & button bounce diagnostics).
- Added `attachControllerLifecycle()`, `SlotAutoSwitcher`, `TriggerFeedbackController`, `createMicLevelMeter()`, and one-call `connectDualSenseViaCompanion()` / `connectDualSenseViaBrowser()` / `launchLinkViaProtocol()` helpers.
