# Changelog

Changes to the `@gamepadly/sdk` package: its API, its runtime behavior and how to migrate. Documentation, examples
and tooling changes are not listed.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). While the SDK is at `0.x`, a minor
version (`0.x.0`) can change behavior, always with migration notes here; a patch version (`0.x.y`) only fixes bugs.

## [0.17.0] - 2026-12-31

### Added
- Added Nintendo Switch 2 Pro (`057E:2069`) support over WebHID (`0x05` and `0x09` input, motion, battery, `0x02` dual-band HD Rumble capped at `0.85`) and raw 21-button Gamepad API layout, plus explicit user-gesture WebUSB initialization via `startSwitch2ProUsb(slotId?)` and `disconnect(slotId?, { forget: true })` USB grant cleanup.
- Added individual Joy-Con (`057E:2006` / `057E:2007`) and Joy-Con 2 (`057E:2067` / `057E:2066`) support over Gamepad API (including Chromium single-controller horizontal-to-upright normalization and right Joy-Con 2 dual-report `0x08`/`0x05` tracking) and per-side WebHID (`0x30`/`0x10` for Gen 1, `0x07`/`0x08`/`0x05`/`0x01` for Gen 2).
- Added `ControllerIdentity.joyCon` (`{ generation: 1 | 2; side: 'left' | 'right' }`), `ControllerSlotInfo.pairedJoyConSide`, `ConnectWebHidOptions.productId`, `SlotMotionSample.joyConSide`, and `'sl' | 'sr' | 'c'` button names (`getButtonLabel` maps `'paddleL'` / `'paddleR'` to `'GL'` / `'GR'` and `'c'` to `'C'` for Nintendo).

### Changed
- Lazy-loaded Switch Pro (`switchProInput.ts`), Switch 2 (`switch2Pro.ts`), and DualSense (`dualSenseFeatures.ts`) WebHID report codecs on connection to keep core bundle size compact.
- Deduplicated combined first-generation Joy-Con Gamepads (`057E:200E`) cleanly against per-side WebHID authorizations, masking the authorized side while one half is on WebHID and hiding the combined slot once both halves are authorized.

### Fixed
- Prevented `SlotAutoSwitcher` mirror correlation from suppressing opposite Joy-Con halves (including partially authorized `057E:200E` pairs) during simultaneous input.
- Retried neutral Switch 2 HD Rumble stop writes once on transient HID write failure without letting delayed stop settlements interrupt newer rumble effects.

## [0.16.0] - 2026-12-30

### Added
- Added `TriggerObservation` (`{ min, max, analog }`), `SlotDiagnostics.triggers`, `SlotDiagnostics.rawTested` (numeric button history for non-standard mappings), `ControllerTelemetry.sampleGamepads(now)` (sub-frame Gamepad API capture), and `ControllerTelemetry.setSuspended(suspended)` in `@gamepadly/sdk/diagnostics`.
- Added `CircularityStats` direct-measurement details (`measuredPct`, `interpolatedCount`, `shortCount`, `maxUnderPct`, `maxOverPct`, `revision`) and optional `openMissing` on `buildSectorPath(sectors, cx, cy, r, openMissing?)` to leave unmeasured arcs open.
- Added `StickRestMetrics.signal` (`'held' | 'transient' | 'offset' | 'jitter' | 'creep' | 'return'`) on `StickDriftTracker` snapshots to separate resting offset, shifted recentering, slow creep, repeated jitter, isolated transients, and unconfirmed holds.
- Added `ControllerSlotInfo.sessionId` for slot-reuse isolation, `UnifiedInputState.gamepadButtonCount` and `rawButtons`, DualSense Edge (`054C:0DF2`) model identification, and Switch Pro user stick calibration (`0x8010`) before factory SPI fallback (`0x603D`).

### Changed
- `CircularityStats.avgErrorPct` now remains `null` until all 72 five-degree directions are represented (retaining continuous short arcs below `0.72` and interpolating only small gaps between neighboring rim samples) instead of scoring partial sweeps at 12 sectors. **Migration:** read `measuredPct` for direct coverage, label non-zero `interpolatedCount` results as estimates, and prompt a rim retest when `shortCount > 0`.
- `StickDriftTracker` now requires an interrupted return from wider travel before escalating to `'severe_stuck'` and classifies unconfirmed single-step holds from center as `verdict: 'waiting'` with `signal: 'held'`. **Migration:** surface `signal === 'held'` as a neutral release-and-retest prompt rather than assuming `'waiting'` only occurs before `settled`.

### Fixed
- Reset per-slot diagnostics cleanly when browsers reuse a slot index across disconnects, device swaps, or `gamepad`/`webhid` source transitions, and excluded analog triggers from `ButtonBounceTracker` switch-bounce checks on analog-trigger controllers.
- Decoupled `StickDriftTracker` resting jitter thresholds from offset severity, stabilized stationary `'severe_stuck'` anchors against single-sample ADC noise, and preserved drift detection across fast or gentle zero-crossings, noisy partial returns, and multi-window slow creep.

## [0.15.1] - 2026-12-17

### Fixed
- Widened `@gamepadly/sdk/handheld` `HandheldControlHighlight.activeButtons`, `isHandheldControlActive()`, and `HandheldController.setButton()` to accept position-based `ButtonInput` aliases (`south`, `east`, `west`, `north`, `start`, `select`, `home`) alongside SDK base button names (`cross`, `circle`, `square`, `triangle`, ...).
- Standardized listener error log prefixes in `DualSenseControllerManager` to `[@gamepadly/sdk]`.

## [0.15.0] - 2026-12-17

### Added
- Added Android mobile browser `navigator.vibrate()` fallback (`'mobile_vibrate'` tier in `HapticRouteTier` and optional `allowMobileVibrate` on `HapticRouteContext`) across `routeHapticPulse()`, `routeHapticSweep()`, `routeTactilePreset()`, `GamepadlyHub` (`rumble`, `playComboPreset`, `playSample` VCM/Quad fallback, `player(0)`), and `createGameHost()` dynamic seat 0 when playing on touch viewports with no physical controller attached (throttled with strong-impact preemption, `navigator.userActivation.hasBeenActive` gating, `NaN`/0ms guards, and automatic `navigator.vibrate(0)` stop on `haptics.stop()`, blur, and `dispose()`).
- Added synchronous `ThreeLayerAudioEngine.unlockPcOutputSync()` in `@gamepadly/sdk/link` for unlocking Web Audio inside iOS Safari / Chrome iOS user-gesture stacks without crossing an `await` microtask, including `navigator.audioSession.type` (`'playback'` / `'ambient'`) synchronization, 1-sample WebKit priming, same-tick resume deduplication, and `'interrupted'` / `'closed'` AudioContext recovery.

### Fixed
- Fixed `ThreeLayerAudioEngine.initPcOutput()` to construct the PC master bus (`pcMasterGain`) and emit `'pc_ready'` before awaiting `pcCtx.resume()`, while guarding `playPcTone()`, `playPcNoiseBurst()`, and non-looping PC `SampleBank.playSample()` calls against queueing audio while `pcCtx.state !== 'running'`.
- Coordinated `@gamepadly/sdk/handheld` Android button tactile ticks (`10-14ms`) with active in-game `mobile_vibrate` patterns so virtual button presses never truncate ongoing game explosions or sweeps, and wired explicit `label.htmlFor` / `input.id` binding on the iOS switch bridge.

## [0.14.2] - 2026-12-16

### Fixed
- Fixed `@gamepadly/sdk/handheld` fast-tap latches being consumed by background 250 ms capability polling via read-only `peekSnapshot()` / `peekInputState()` paths, and fixed linear `ZL`/`ZR` triggers snapping back up when sliding an observed hold down to `0-10%`.
- Fixed two-thumb stuck digital buttons and ABXY diamond-seam hover leaks in `@gamepadly/sdk/handheld`, added multi-touch leaked-pointer garbage collection, per-host `WeakMap` auto-disposal on repeated `mountHandheld()`, layout-switch pointer reset, and `<gamepadly-handheld>` custom element state/attribute sync.
- Fixed `DualSenseControllerManager.getGamepadForSlot()` to filter out shimmed virtual gamepads, fused virtual handheld input & capabilities into `hub.player(0)` and `createGameHost().sdk.players.get(0)`, and replaced `installVirtualGamepadShim()` patching with an order-independent per-Navigator registry that avoids colliding `index: 0` disconnect events.
- Fixed Switch Pro `playSwitchHdRumble()` / `playSwitchHdRumbleSequence()` async generation races and non-finite `NaN` duration/amplitude edge cases so `stopSwitchHdRumble()` and `emergencyReset()` always halt LRA motors cleanly.
- Fixed `createActionTracker()` to clean up on `pointercancel`, `contextmenu`, and `visibilitychange`, allow native keyboard activation on focused interactive UI controls (`button`, `summary`, `a`, menus, tabs) without breaking game `Escape` pause handlers, scope `clearHeld()` controller suppression per action, and reset outputs on `dispose()`.
- Fixed `SampleBank.playSample()` 4-channel channel isolation (`pc` / `speaker` / `vcm`), `StickDriftTracker` non-finite input guards, and `ThreeLayerAudioEngine.runThreeLayerCalibration()` timer cleanup on teardown/dispose.

## [0.14.1] - 2026-12-16

### Fixed
- Fixed `@gamepadly/sdk/handheld` occasional missed taps on mobile browsers (including 30fps Low Power Mode iOS): added 1-frame snapshot-consumed fast-tap latching for digital buttons and linear triggers (`ZL`/`ZR`) in `createHandheldController()`, removed spurious `lostpointercapture` aborts, added global `window` pointer fallback with a zero-touch stale-pointer watchdog, unified ABXY direct/seam pointer refcounting, expanded forgiving hitboxes, and lowered D-pad center deadzone to `5px`.
- Enlarged `@gamepadly/sdk/handheld` analog sticks and thumb caps across all portrait and short-landscape breakpoints (e.g. `90px` well / `50px` cap on `<= 340px` mobile landscape, `108-128px` / `60-72px` in portrait) and tightened stick full-deflection radius (`0.36x`) for comfortable thumb travel.
- Added a minimum `115ms` visual press flash (`data-flash="true"`) with outer accent halo glow on all virtual buttons, triggers, D-pad housing, and sticks so quick taps stay clearly visible around the fingertip, plus `@media (hover: hover) and (pointer: fine)` hover states for desktop/pointer users.

## [0.14.0] - 2026-12-16

### Changed
- Upgraded `@gamepadly/sdk/handheld` default layout & legends to Nintendo style (`L / ZL`, `ZR / R`, `X / Y / A / B` diamond, `− / +`, reporting `brand: 'nintendo'` via `VIRTUAL_PAD_IDENTITY` while keeping linear analog trigger capability ready). Previous `'standard'` (`LT/LB/RB/RT` + `Y/X/B/A`, `brand: 'xbox'`) and `'numbered'` (`L2/L1/R1/R2`) legend styles remain available via `labelStyle` / `setLabelStyle()`.
- Redesigned `@gamepadly/sdk/handheld` portrait (`pocket`) and landscape (`switch`) ergonomics with larger touch targets, paired top shoulders (`[L][ZL]` / `[ZR][R]`), symmetric twin sticks, safe-area-aware landscape grip columns (`env(safe-area-inset-*)`), container-relative sizing, and zero dead space.

### Added
- Added iOS 17.4+/18+ WebKit native Taptic Engine button-press feedback in `@gamepadly/sdk/handheld` (isolated light-DOM switch trigger with event propagation isolation, complementing Android `navigator.vibrate()`).
- Added optional `brand?: ControllerBrand` on `VirtualInputSnapshot` and `HandheldController.setBrand()`, and included active `identity.brand` / `identity.rawId` in `GamepadlyHub` capability change signatures.

### Fixed
- Fixed `@gamepadly/sdk/handheld` orientation transitions (`pocket <-> switch`) across mobile browsers using `visualViewport` scale-aware measurement, `matchMedia('(orientation: landscape)')`, `ResizeObserver`, delayed post-`orientationchange` settle syncs, and strict fullscreen containment (`contain: layout size`).
- Fixed `createCanvasStage()` in `@gamepadly/sdk/loop` to pin `<canvas>` with `position: absolute; inset: 0; width: 100%; height: 100%` (preserving non-static container positioning via `getComputedStyle`) and lowered default minimum clamps to `240x180` so aspect-ratio + min-height mobile containers never show black bottom bands.

## [0.13.0] - 2026-12-16

### Fixed
- Fixed `createActionTracker()` so keystrokes and pointer presses originating inside editable form fields (`INPUT`, `TEXTAREA`, `SELECT`, `OPTION`, `contentEditable`, including Shadow DOM targets via `composedPath()`) are ignored instead of leaking into `keysDown` / `mouseDown`.
- Fixed `createActionTracker()` blur/clear reset so physical gamepad buttons already held across a blur or `clearHeld()` call stay edge-suppressed until released instead of re-firing `justPressed` / `repeated`.

### Added
- Added `ActionTracker.clearHeld()` to release held keyboard/mouse inputs and repeat timers without detaching DOM listeners (preventing stuck keys when a host modal intercepts `keyup`).
- Added a typed `DocumentEventMap` overload to `Disposables.on()` in `@gamepadly/sdk/loop`.

## [0.12.0] - 2026-12-16

### Added
- Added `@gamepadly/sdk/handheld`, a zero-dependency Shadow DOM virtual handheld shell (`mountHandheld`, `defineHandheldElement`, `<gamepadly-handheld>`) with dual landscape Switch split-grip and portrait Pocket layouts, `<slot name="bezel">` under-screen toolbar slot, three industrial themes (`graphite`, `classic`, `midnight`), analog `LT/RT` slide triggers, multi-touch `pointerId` tracking, and optional `navigator.getGamepads()` injection for third-party HTML5 games.
- Added `DualSenseControllerManager.setVirtualInputSource()` and `GamepadlyHub.attachVirtualInput()` for non-invasive virtual controller fusion into `UnifiedInputState` without polluting physical controller slot lists.

## [0.11.5] - 2026-12-15

### Fixed
- Fixed `SlotAutoSwitcher` active-tab ping-pong when a physical controller and a virtual XInput bridge mirror the same stick/button inputs simultaneously, using order-independent two-pass frame evaluation, a 500 ms active-slot hold, and symmetric mirrored-pair suppression.
- Unified Switch Pro WebHID single-side HD Rumble frequencies to symmetric `320 Hz / 160 Hz` across `playTriggerRumble()` so left and right trigger/motor pulses feel consistent.
- Upgraded Chromium Windows WGI Gamepad API devices reporting the legacy `"Xbox 360 Controller (XInput STANDARD GAMEPAD)"` ID alongside `'trigger-rumble'` support to `model: 'xbox_series'` / `displayName: 'Xbox Controller'` (while keeping genuine and virtual Xbox 360 controllers as `'xbox_360'`).
- Updated `playTriggerRumble()` and `playDualRumble()` to inspect the resolved `GamepadHapticsResult` string so `'not-supported'` or `'invalid-parameter'` results fall back to dual-rumble instead of reporting false success.

## [0.11.4] - 2026-12-14

### Fixed
- Fixed `ButtonBounceTracker` false double-click alarms on brand-new controllers by tightening default chatter thresholds to `35 ms` release / `65 ms` press interval, automatically clearing an isolated single slip after 3 consecutive clean presses (while keeping repeated switch chatter flagged), and excluding analog-trigger threshold bits (`l2Btn` / `r2Btn` on DualSense, DualShock, Xbox) from micro-switch bounce detection in `createControllerTelemetry()` while preserving digital ZL/ZR bounce detection on Switch Pro.

## [0.11.3] - 2026-12-14

### Fixed
- Fixed `StickDriftTracker` to evaluate `peakOffset` and `peakJitter` over a rolling resting window (`evalWindowMs`, default `2000` ms), trim slow pre-push ramp-ups when an active sweep (`>= 0.22`) begins, and start a fresh resting cycle after each active sweep so brief thumb brushes or gentle pushes never permanently latch false mild/drift verdicts once a healthy stick returns cleanly to center.

## [0.11.2] - 2026-12-14

### Fixed
- Fixed `updateCircularity()` to polar-interpolate continuous outer-rim sweeps (`<= 40°` per step) across skipped 5° sectors so standard 60 Hz Gamepad API polling reaches 100% coverage in a single normal-speed rotation and overwrites transient entry-radius dips without distorting circularity error.
- Fixed `buildSectorPath()` to bridge single-sector (`5°`) frame skips inside open partial arcs and close full 360° loops whenever `filled >= 24` with `maxGap <= 2`, while keeping unsampled gaps (`>= 2` sectors) cleanly separated.

## [0.11.1] - 2026-12-13

### Fixed
- Fixed `identifyGamepadFromId()` to match zero-padded `parsedPidHex` (e.g. Firefox macOS/Linux unpadded `54c-ce6-*`, `54c-df2-*`, `54c-9cc-*`, `45e-2ea-*`), handle 1-4 digit `Vendor:` / `Product:` tokens, and recognize Linux `X-Box` hyphenated names.

## [0.11.0] - 2026-12-13

### Added
- Exported `GYRO_NORM_DEG_PER_SEC` (`500` °/s per normalized unit), `CalibrationSource`, `ConnectWebHidOptions`, and `HidRawSampleEvent` from `@gamepadly/sdk`.
- Added `DualSenseControllerManager.onRawInput()` for native WebHID packet-rate subscriptions (up to 1000 Hz) and wired `createControllerTelemetry()` to ingest WebHID circularity, micro-switch bounce, and tested-button state at native packet rate with `telemetry.dispose()` cleanup.
- Added brand-scoped WebHID device picking via `hub.connectWebHID({ brand })` / `hid.connect({ brand })` (`'sony' | 'nintendo'`).
- Added `'severe_stuck'` verdict to `StickDriftTracker` (`StickDriftVerdict`) to detect sticks mechanically pegged outside the `0.22` rest band without false-triggering during active rim sweeps.
- Added optional `slotId` scoping to `TriggerFeedbackController` (`applyPreset`, `markRumbleActive`, `cleanupOnSlotChange`, `cleanupOnUnmount`) and `DualSenseControllerManager.setAudioConfig()`.

### Changed
- Unified DualSense and Switch Pro gyroscope normalization to `GYRO_NORM_DEG_PER_SEC = 500` °/s (DualSense Feature Report `0x05` per-axis sensitivity calibration with `16.0 LSB/(°/s)` fallback; Switch Pro SPI `0x6020` gyro offset and `936 °/s` sensitivity words with LSM6DS3 `70 mdps/LSB` fallback), removed `±1g` accelerometer clipping (`±4g` DualSense, `±8g` Switch Pro), and synced `createMotionTracker()` default `gyroScaleRadPerSec` to `~8.727 rad/s`.
- Replaced the fixed 32-sample WebHID polling-rate buffer with a 500 ms sliding time window with `> 250 ms` gap resets, `2000 Hz` burst cap, and automatic `600 ms` stale-rate clearing to `null`.
- Switch Pro initialization now uses `0x21` ACK matching with transport-aware timeouts (`80 ms` USB / `180 ms` Bluetooth), reads user SPI stick calibration (`0x8010`) before per-stick factory fallback (`0x603D`), reads factory IMU calibration (`0x6020`), and exposes `identity.calibrationSource`.

### Fixed
- Fixed DualSense Feature Report `0x20` byte offsets (`hardware_info` at payload offset `23`, `firmware_version` at `27`) and filtered invalid battery error states (`state > 2` clears `percent` to `0` and sets `known: false`).
- Fixed `buildSectorPath()` to split non-contiguous swept arcs cleanly without false chords across unsampled gaps, handle `71 -> 0` wrap-around arcs and gaps accurately, and render isolated single-sector points.
- Fixed partial-WebHID deduplication across duplicate same-model controllers using sticky input-state similarity matching, and fixed `identifyGamepadFromId()` for DS4 wireless adaptor (`0ba0`), `xbox_one` PIDs, and unknown Sony PIDs (`model: 'generic'`).
- Fixed `TriggerFeedbackController` in-flight write cleanup across `cleanupOnSlotChange` and `ThreeLayerAudioEngine` full teardown on exhausted companion WebSocket reconnects.

## [0.10.0] - 2026-12-12

### Added
- `GameInstance` now supports an optional `reset?(): void` soft-reset hook so hosts can restart a game session in place without tearing down its Canvas or WebGL context.

### Fixed
- `createLocalBestScoreStorage()` now caches the best score in memory after the first read (eliminating synchronous `localStorage.getItem()` calls in 60fps render loops) and rejects non-finite (`NaN`, `±Infinity`) or negative values on both read and write.

## [0.9.3] - 2026-12-11

### Fixed
- `StickDriftTracker` now holds settled samples in an exit-guard window (`exitGuardMs`, default `550` ms)
  before committing them to `peakOffset` / `peakJitter`, discarding ramp-up transition frames when a thumb
  begins pushing out of the rest band for a 360° circularity sweep.
- While returning from an active push (`mag >= restMaxMagnitude`), `StickDriftTracker` defers settle completion
  whenever the stick is still gliding inward toward center, filtering slow thumb-guided releases without
  hiding genuine off-center drift or continuous oscillation.
- Resting jitter now measures peak-to-peak axis spread within a sliding window (`jitterWindowMs`, default
  `1000` ms) instead of an unbounded rest session, and default jitter thresholds (`mildJitter: 0.035`,
  `driftJitter: 0.06`) accommodate normal 8-bit DualSense `±1–2 LSB` center play without false positives.

## [0.9.2] - 2026-12-11

### Fixed
- Switch Pro (`0x057E:0x2009`) WebHID `0x30` 6-axis IMU decoding now applies the proper right-handed basis
  transform `(-Pro1.Y, +Pro1.Z, -Pro1.X)` to both accelerometer and gyroscope readings so tilt left/right,
  pitch and roll match the DualSense / SDL3 canonical frame (`+X right, +Y up, +Z toward player`) instead
  of mirroring left/right on Switch Pro and bridged Switch 2 Pro controllers.
- `createMotionTracker()` complementary filter now subtracts canonical `gyro.z` (`rawRoll - gz * gyroScale * dt`)
  so clockwise right-tilt gyro integration agrees with gravity `accelRoll`.

## [0.9.1] - 2026-12-11

### Fixed
- `DualSenseControllerManager.emergencyReset()`, `disconnect()` and `stopGamepadRumble()` now transmit the
  DualSense legacy rumble stop flag (`flag0 |= 0x03`, zero motor values), clear active rumble timers, and settle
  superseded `pulseLegacyRumble()` promises instead of leaving them pending.
- Concurrent WebHID attach calls for the same physical device (for example `reconnectAuthorized()` racing a
  `connect` hotplug event) now coalesce into one session, and `disconnect()` without a `slotId` falls back to an
  open WebHID session even when a Gamepad API controller is active.
- `ThreeLayerAudioEngine` companion WebSocket auto-reconnect now completes all three backoff retries and settles
  cleanly to `'disconnected'` instead of stalling after the first failed retry; partial setup failures in
  `connectDualSenseCompanion()` and `connectDualSenseBrowserSink()` now tear down opened resources cleanly.
- `hub.player(n).getCapabilities()` now returns `slotId: null` and `has4ChHaptics: false` / `hasControllerSpeaker: false`
  when the seat is empty instead of leaking an internal placeholder ID, and non-primary players no longer leak
  `playControllerSpeakerTone()`, `createContinuous()` or `playComboPreset()` onto P1's bound DualSense audio
  output. `hub.dispose()` now resets actuators and lightbars across every connected controller.
- `createActionTracker()`, `isControllerBinding()` and `lastPressed()` now recognize DualSense `mute` and
  DualSense Edge `fnL` / `fnR` / `paddleL` / `paddleR` buttons, and suppressed held actions report `value: 0`.
- `attachControllerLifecycle()` no longer starts a polling timer when `window` is undefined (SSR).
- `createSampleBank()` now stops only DualSense-routed samples on `ds_teardown` (leaving active PC samples
  playing) and ignores fetches that finish after `dispose()`.
- `createGameHost()` preserves `UnifiedInputState.mapping` when neutralizing background-tab input, and
  `createMockPlayerHandle()` sets `mapping` and `isDualSense` to match the mock controller tier.

## [0.9.0] - 2026-12-05

### Added
- Menu navigation: `actions.repeated(name)` is true on the press, then again after a delay and at an interval while
  the action is held. Set the timing with `repeat: { delayMs, intervalMs }` in the action map (default 400 ms and
  100 ms). `ActionState` has a matching `repeated` field.
- Remapping: `actions.getBindings()` returns the current bindings as JSON-safe data, `actions.setBindings()` replaces
  the bindings of the listed actions and axes, and `actions.lastPressed()` returns the input that went down in the
  latest update (a controller button by its position name, `'l2'` / `'r2'`, a stick direction, a key code or a mouse
  button). A rebound action stays released until its inputs are let go. `setBindings()` ignores names the map does
  not declare. New type `ActionBindings`.
- `isControllerBinding(binding)` tells controller bindings from keyboard and mouse bindings.
- `ignoreHeldOnStart` in the action map keeps actions that are held when the map is created released until they are
  let go.

### Changed
- `getButtonLabel()` also labels `'l2'` and `'r2'` (LT / L2 / ZL and RT / R2 / ZR), and accepts any binding string,
  returning names it does not know unchanged.
- `createActionTracker()` copies the bindings it is given, so `setBindings()` never changes the spec object you passed.

## [0.8.0] - 2026-12-05

### Changed
- `hub.player(n)` keeps its controller. Before, it read whichever controller was n-th in the connected list at that
  moment, so when P1 unplugged, `hub.player(0)` switched to P2's controller and `hub.player(1)` went idle. Connecting a
  DualSense or Switch Pro over WebHID also reordered the list, because WebHID controllers are listed first. Now each
  numbered player stays on its controller while others connect, disconnect or upgrade to WebHID. A player whose
  controller disconnects reads an idle state and `getSlotId()` returns `null`, and the next controller that connects
  takes the lowest free player number.
- `createGameHost()` without `getPlayerSeats` gets the same behavior for `sdk.players.get(n)`.

### Migration notes
- To detect that a player's controller is gone, check `hub.player(n).getSlotId() === null`, for example to pause the
  game.
- Code that relied on players moving up after a disconnect, such as always reading `hub.player(0)` for "whoever is
  still connected", should read `hub.active` instead, or pick from `hub.getSlots()`.

## [0.7.0] - 2026-12-04

### Changed
- `createKeyMouseBridge()` dispatches keyboard events on `document` by default, instead of `window`. Events bubble
  from `document` to `window`, so games that listen on either now work without `keyTarget`. Before, a game listening
  on `document` received nothing unless you passed `keyTarget: document`. Where there is no `document`, the bridge
  still uses `window`.

### Migration notes
- A game that handles the same key on both `window` and `document` now receives each bridged key on both. Pass
  `keyTarget: window` to keep the old behavior.
- A game that listens on an element, such as a focused canvas, still needs `keyTarget: thatElement`.

## [0.6.0] - 2026-12-04

### Added
- Position-based button names. Action maps (`createActions()`, `createActionTracker()`) and bridge profiles accept
  `south`, `east`, `west`, `north`, `select`, `start` and `home` alongside the existing names. `south` is the bottom
  face button on every brand: A on Xbox, Cross on PlayStation, B on Nintendo. New exports: `BUTTON_ALIASES`,
  `resolveButtonName()`, `ButtonAlias`, `ButtonInput`.
- `getButtonLabel(button, brand)` returns the label printed on the player's controller: `'A'`, `'Cross'` or `'B'`;
  `'RT'`, `'R2'` or `'ZR'`.
- `UnifiedInputState.mapping` reports the layout the browser gave: `'standard'`, `'nonstandard'`, `'custom'`, `'hid'`
  or `'none'`. For a non-standard layout, `getCapabilities()` explains why in `standard_input.reason`.
- Custom layouts through `createGamepadly({ gamepadMappings })`, `new DualSenseControllerManager({ gamepadMappings })`
  and `manager.setGamepadMappings()`. They remap buttons, stick axes (optionally inverted) and analog triggers read
  from buttons or axes. New exports: `GamepadMappingRule`, `GamepadAxisSource`, `GamepadTriggerSource`,
  `InputMapping`, `DualSenseControllerManagerOptions`.

### Migration notes
- If you build `UnifiedInputState` objects by hand instead of with `createEmptyInput()`, add the new required
  `mapping` field, for example `mapping: 'none'`.

## [0.5.0] - 2026-12-04

### Added
- Every haptic call returns the output it played on, as a `HapticRouteTier`: `'4ch_vcm'`, `'hd_rumble'`,
  `'impulse_triggers'`, `'dual_rumble'` or `'none'`. This covers `player.haptics.pulse()`, `sweep()` and
  `playPreset()`, `bridge.triggerHaptic()`, and the `routeHapticPulse()`, `routeHapticSweep()` and
  `routeTactilePreset()` functions. Code that ignores the return value is unaffected.
- `@gamepadly/sdk/link` speaks Gamepadly Link protocol v1.1 (Link v0.4.0 and later). `connectDualSenseViaCompanion()`
  checks Link's health, asks for a session bound to the page's origin (Link shows a consent prompt for new
  origins), then lists devices and opens the haptics socket with that session.
  - New `minProtocolVersion` option.
  - New error codes: `'link_outdated'`, `'user_denied'`, `'consent_timeout'`, `'consent_busy'` and
    `'origin_not_allowed'`. Failed results can carry `retryAfterSec`.
  - New exports: `CompanionRequestError`, `CompanionErrorCode`, `LINK_RELEASES_URL`, and
    `CompanionHealth.originAuthorized`.

### Fixed
- The 4-channel audio engine no longer needs a separate `/haptic-worklet.js` file, which failed with a 404 on other
  origins and on sub-path hosting. The AudioWorklet ships inside the package and is loaded from a `blob:` URL. For a
  Content Security Policy that blocks `blob:` worklets, host the file yourself and pass its URL to
  `createLinkAudio({ workletUrl })`.

## [0.4.3] - 2026-12-04

### Changed
- The DualSense speaker plays at a lower default volume (`dsSpeakerGainValue` 0.65), matched to Link's system
  volume mirroring.

### Fixed
- The audio engine reads Link's `syncSystemVolume` setting, and `setGains()` no longer unmutes a muted output.

## [0.4.2] - 2026-12-03

### Fixed
- When a game built on `@gamepadly/sdk/game` or `@gamepadly/sdk/loop` is open in several tabs, only the tab in front
  reads input and drives rumble and adaptive triggers. Loops pause in background tabs.

## [0.4.1] - 2026-12-03

### Fixed
- In `createGameHost()`, PC tones, noise and samples played for a player seat nobody has joined are heard on the PC
  speakers instead of being dropped.

## [0.4.0] - 2026-12-03

### Added
- `@gamepadly/sdk/diagnostics`: `createControllerTelemetry()` with 360° stick circularity in 72 sectors, resting
  drift and button bounce detection.
- `attachControllerLifecycle()`, `SlotAutoSwitcher`, `TriggerFeedbackController` and `createMicLevelMeter()`.
- One-call helpers for 4-channel audio: `connectDualSenseViaCompanion()`, `connectDualSenseViaBrowser()` and
  `launchLinkViaProtocol()`.
