/**
 * @gamepadly/sdk/browser — Zero-bundler single-file browser ESM bundle.
 *
 * Load directly in plain HTML without Vite/Webpack:
 * ```html
 * <script type="module">
 *   import { createGamepadly, createKeyMouseBridge, createLinkAudio } from 'https://esm.sh/@gamepadly/sdk/browser';
 * </script>
 * ```
 */
export * from './index.js';
export {
  COMPANION_HTTP_BASE,
  COMPANION_WS_BASE,
  ThreeLayerAudioEngine,
  analyzeBlowSpectrum,
  createLinkAudio,
  createMicBlowSensor,
  createSampleBank,
  type AudioGraphEvent,
  type AudioRoutingSnapshot,
  type BlowSpectrumMetrics,
  type BrowserAudioDeviceInfo,
  type CompanionHealth,
  type CompanionStreamState,
  type DualSenseAudioMode,
  type DualSenseBindResult,
  type LinkAudioEngine,
  type LoopbackPermissionState,
  type MicBlowOptions,
  type MicBlowSensor,
  type MicBlowState,
  type MicBlowStatus,
  type SampleBank,
  type SixChannelWaveforms,
  type ThreeLayerAudioEngineOptions,
  type WasapiEndpointInfo,
} from './link/index.js';
export * from './bridge/index.js';
export * from './loop/index.js';
