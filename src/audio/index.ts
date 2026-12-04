/**
 * @gamepadly/sdk/audio — Sample-driven audio & 4-channel voice-coil haptics, independent of Gamepadly Link.
 *
 * Feed it any `AudioRoutingProvider`: `createPcAudioRouting(new AudioContext())` for PC-only playback,
 * `ThreeLayerAudioEngine` / `createLinkAudio()` from `@gamepadly/sdk/link` for DualSense 4ch, or your own engine.
 *
 * @module @gamepadly/sdk/audio
 */
export {
  createPcAudioRouting,
  type AudioGraphEvent,
  type AudioRoutingProvider,
  type AudioRoutingSnapshot,
  type PcAudioRouting,
} from './routing.js';

export { createSampleBank, type SampleBank } from './sampleBank.js';

export {
  NOOP_SAMPLE_HANDLE,
  createTactileBuffer,
  type PlaySampleOptions,
  type RawPcmSample,
  type SamplePlaybackHandle,
  type SampleRoute,
  type SampleSource,
  type TactileBufferPreset,
} from '../haptics/samples.js';
