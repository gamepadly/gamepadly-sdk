# Changelog

All notable changes to `@gamepadly/sdk` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). While in `0.x`, minor versions (`0.x.0`) may introduce additive features and occasional breaking changes (always documented here with migration notes); patch versions (`0.x.y`) are strictly backward-compatible bug fixes.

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
