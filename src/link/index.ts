/**
 * @gamepadly/sdk/link — Optional 3-Layer Audio Engine & Gamepadly Link 4-Channel WASAPI Client
 *
 * Sample playback lives in `@gamepadly/sdk/audio` and the mic blow sensor in `@gamepadly/sdk/mic`;
 * `createLinkAudio()` simply pre-wires a sample bank onto the engine for convenience.
 *
 * @module @gamepadly/sdk/link
 */
export {
  COMPANION_HTTP_BASE,
  COMPANION_WS_BASE,
  CompanionRequestError,
  ThreeLayerAudioEngine,
  type AudioGraphEvent,
  type AudioRoutingSnapshot,
  type BrowserAudioDeviceInfo,
  type ComboPresetId,
  type CompanionErrorCode,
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

export {
  LINK_PROTOCOL_START_URI,
  LINK_RELEASES_URL,
  connectDualSenseViaBrowser,
  connectDualSenseViaCompanion,
  launchLinkViaProtocol,
  shouldAutoLaunchLink,
  type BrowserSinkConnectOptions,
  type CompanionConnectOptions,
  type CompanionConnectResultExtras,
  type DualSenseAudioConnectError,
  type DualSenseAudioConnectResult,
} from './connect.js';

import { ThreeLayerAudioEngine, type ThreeLayerAudioEngineOptions } from './engine.js';
import { createSampleBank, type SampleBank } from '../audio/sampleBank.js';

export type LinkAudioEngine = ThreeLayerAudioEngine &
  Pick<SampleBank, 'loadSample' | 'hasSample' | 'unloadSample' | 'playSample'> & {
    stopAllSamples(fadeOutMs?: number): void;
  };

/**
 * Convenience factory creating a standalone ThreeLayerAudioEngine / Gamepadly Link client
 * pre-wired with a 4-channel sample playback bank (`loadSample`, `playSample`, `stopAllSamples`).
 */
export function createLinkAudio(options?: ThreeLayerAudioEngineOptions): LinkAudioEngine {
  const engine = new ThreeLayerAudioEngine(options);
  const bank = createSampleBank(engine);
  return Object.assign(engine, {
    loadSample: bank.loadSample,
    hasSample: bank.hasSample,
    unloadSample: bank.unloadSample,
    playSample: bank.playSample,
    stopAllSamples: bank.stopAll,
  });
}
