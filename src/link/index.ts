/**
 * @gamepadly/sdk/link — Optional 3-Layer Audio & Gamepadly Link 4-Channel WASAPI Client
 */
export {
  COMPANION_HTTP_BASE,
  COMPANION_WS_BASE,
  ThreeLayerAudioEngine,
  type BrowserAudioDeviceInfo,
  type ComboPresetId,
  type CompanionHealth,
  type CompanionStreamState,
  type ContinuousHapticHandle,
  type ContinuousPreset,
  type DualSenseAudioMode,
  type DualSenseBindResult,
  type HapticPulseSpec,
  type HapticSweepSpec,
  type LoopbackPermissionState,
  type SixChannelWaveforms,
  type ThreeLayerAudioEngineOptions,
  type ToneSpec,
  type WasapiEndpointInfo,
} from './engine.js';

import { ThreeLayerAudioEngine, type ThreeLayerAudioEngineOptions } from './engine.js';

/** Convenience factory creating a standalone ThreeLayerAudioEngine / Gamepadly Link client. */
export function createLinkAudio(options?: ThreeLayerAudioEngineOptions): ThreeLayerAudioEngine {
  return new ThreeLayerAudioEngine(options);
}
