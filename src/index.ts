/**
 * @gamepadly/sdk — Headless Web Controller, Adaptive Triggers, HD Rumble & Haptics SDK
 *
 * Subpath exports:
 * - `@gamepadly/sdk`        — Core multi-controller hub, WebHID/Gamepad protocols, Action Map & cross-brand haptics
 * - `@gamepadly/sdk/link`   — Optional 3-layer audio & Gamepadly Link 4-channel WASAPI client
 * - `@gamepadly/sdk/bridge` — Optional declarative Key/Mouse bridge for adapting open-source H5 games
 * - `@gamepadly/sdk/loop`   — Optional lightweight DPR canvas stage, fixed-step loop & disposables
 */

// Low-level cross-brand controller protocol & diagnostic manager
export {
  ControllerManager,
  DualSenseControllerManager,
  applyDeadzone,
  crc32WithSeed,
  createEmptyInput,
  encodeSwitchHdRumbleSide,
  encodeTriggerEffect,
  identifyGamepadFromId,
  type AudioRouteMode,
  type BatteryStatus,
  type ButtonName,
  type CapabilityAvailability,
  type CapabilityId,
  type CapabilityStatus,
  type ControllerBrand,
  type ControllerIdentity,
  type ControllerModel,
  type ControllerSlotInfo,
  type DualSenseFirmwareInfo,
  type HIDStatusEvent,
  type MuteLedMode,
  type SwitchHdRumbleSide,
  type SwitchHdRumbleSpec,
  type TouchFinger,
  type TransportType,
  type TriggerEffectSpec,
  type UnifiedInputState,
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
  type HapticSweepSpec,
  type ImpulseTriggerSpec,
  type NoiseBurstSpec,
  type ToneSpec,
} from './haptics/router.js';

// Semantic Action Map (fusing gamepad + keyboard + mouse with edge detection)
export {
  createActionTracker,
  type ActionBinding,
  type ActionMapSpec,
  type ActionState,
  type ActionTracker,
  type AxisActionSpec,
  type MouseButtonBinding,
  type StickDirectionBinding,
  type TriggerBinding,
} from './input/actions.js';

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
