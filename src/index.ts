/**
 * @gamepadly/sdk — Headless Web Controller, Adaptive Triggers, HD Rumble & Haptics SDK
 *
 * Subpath exports:
 * - `@gamepadly/sdk`        — Core multi-controller hub, WebHID/Gamepad protocols, Action Map & cross-brand haptics
 * - `@gamepadly/sdk/audio`  — Optional sample-driven audio & 4ch VCM haptics bank (any AudioContext)
 * - `@gamepadly/sdk/mic`    — Optional microphone blow sensor
 * - `@gamepadly/sdk/link`   — Optional 3-layer audio engine & Gamepadly Link 4-channel WASAPI client
 * - `@gamepadly/sdk/game`   — Optional portable mini-game contract, reference host & test mock
 * - `@gamepadly/sdk/diagnostics` — Optional tester toolkit: circularity, drift, bounce & telemetry
 * - `@gamepadly/sdk/bridge` — Optional declarative Key/Mouse bridge for adapting open-source H5 games
 * - `@gamepadly/sdk/loop`   — Optional lightweight DPR canvas stage, fixed-step loop & disposables
 * - `@gamepadly/sdk/handheld` — Optional zero-dependency Switch/Pocket virtual handheld chassis (Shadow DOM)
 *
 * @module @gamepadly/sdk
 */

// Low-level cross-brand controller protocol & diagnostic manager
export {
  ControllerManager,
  DEFAULT_DUALSENSE_SPEAKER_PREAMP,
  DEFAULT_DUALSENSE_SPEAKER_VOLUME,
  DualSenseControllerManager,
  GYRO_NORM_DEG_PER_SEC,
  VIRTUAL_GAMEPAD_ID_PREFIX,
  VIRTUAL_PAD_IDENTITY,
  applyDeadzone,
  crc32WithSeed,
  createEmptyInput,
  encodeSwitchHdRumbleSide,
  encodeTriggerEffect,
  identifyGamepadFromId,
  mergeVirtualInputState,
  type AudioRouteMode,
  type BatteryStatus,
  type ButtonName,
  type CalibrationSource,
  type CapabilityAvailability,
  type CapabilityId,
  type CapabilityStatus,
  type ConnectWebHidOptions,
  type ControllerBrand,
  type ControllerIdentity,
  type ControllerModel,
  type ControllerSlotInfo,
  type DualSenseControllerManagerOptions,
  type GamepadAxisSource,
  type GamepadMappingRule,
  type GamepadTriggerSource,
  type HidRawSampleEvent,
  type InputMapping,
  type DualSenseFirmwareInfo,
  type HIDStatusEvent,
  type MuteLedMode,
  type SwitchHdRumbleSide,
  type SwitchHdRumbleSpec,
  type TouchFinger,
  type TransportType,
  type TriggerEffectSpec,
  type UnifiedInputState,
  type VirtualInputSnapshot,
  type VirtualInputSource,
} from './hid/index.js';

// Cross-brand tactile & trigger presets + routing primitives
export {
  TACTILE_PRESETS,
  TRIGGER_PRESETS,
  buildSwitchHdFromPulse,
  type TactilePresetId,
  type TactilePresetSpec,
  type TriggerPresetId,
} from './haptics/presets.js';

export {
  routeHapticPulse,
  routeHapticSweep,
  routeTactilePreset,
  type ComboPresetId,
  type ContinuousHapticHandle,
  type ContinuousPreset,
  type HapticAudioSink,
  type HapticPulseSpec,
  type HapticRouteContext,
  type HapticRouteTier,
  type HapticSweepSpec,
  type ImpulseTriggerSpec,
  type NoiseBurstSpec,
  type SampleAudioSink,
  type ToneSpec,
} from './haptics/router.js';

// Sample-driven 4-channel haptics & procedural PCM buffer builder
export {
  NOOP_SAMPLE_HANDLE,
  createTactileBuffer,
  type PlaySampleOptions,
  type RawPcmSample,
  type SamplePlaybackHandle,
  type SampleRoute,
  type SampleSource,
  type TactileBufferPreset,
} from './haptics/samples.js';

// Semantic Action Map, 6-Axis Motion Pose/Gesture Tracker & DualSense Touchpad Gestures
export {
  createActionTracker,
  isControllerBinding,
  type ActionBinding,
  type ActionBindings,
  type ActionMapSpec,
  type ActionState,
  type ActionTracker,
  type AxisActionSpec,
  type MouseButtonBinding,
  type StickDirectionBinding,
  type TriggerBinding,
} from './input/actions.js';

export {
  createMotionTracker,
  type FlickDirection,
  type MotionState,
  type MotionTracker,
  type MotionTrackerOptions,
} from './input/motion.js';

export {
  createTouchpadGestures,
  type SecondFingerState,
  type SwipeDirection,
  type TouchpadGestureOptions,
  type TouchpadGestureState,
  type TouchpadGestureTracker,
} from './input/touchpad.js';

// Position-based button aliases (south/east/west/north) & brand-aware prompt labels
export {
  BUTTON_ALIASES,
  getButtonLabel,
  resolveButtonName,
  type ButtonAlias,
  type ButtonInput,
} from './input/buttons.js';

// Multi-controller intentional-input detection (auto-switch the active controller)
export {
  SlotAutoSwitcher,
  type SlotActivityResult,
  type SlotMotionSample,
} from './input/slotSwitcher.js';

// Adaptive-trigger write bookkeeping that never loses the obligation to reset triggers
export {
  TriggerFeedbackController,
  type TriggerApplyResult,
  type TriggerHidAdapter,
  type TriggerWriteTarget,
} from './haptics/triggerWrites.js';

// Page lifecycle (hotplug, Gamepad API events, polling, page-exit safety reset) shared with custom hosts
export {
  attachControllerLifecycle,
  type ControllerLifecycleOptions,
  type ControllerLifecycleReason,
  type LifecycleAudio,
} from './lifecycle.js';

// High-level multi-player Gamepadly Hub
export {
  createGamepadly,
  type CapabilitiesChangeEvent,
  type GamepadlyHub,
  type GamepadlyHubOptions,
  type HardwareTier,
  type PlayerCapabilities,
  type PlayerHandle,
} from './hub.js';
