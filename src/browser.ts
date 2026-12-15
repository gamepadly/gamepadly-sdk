/**
 * @gamepadly/sdk/browser — Zero-bundler single-file browser ESM bundle.
 *
 * Load directly in plain HTML without Vite/Webpack:
 * ```html
 * <script type="module">
 *   import { createGamepadly, createKeyMouseBridge, createLinkAudio, createGameHost } from 'https://esm.sh/@gamepadly/sdk/browser';
 * </script>
 * ```
 */
export * from './index.js';
export {
  COMPANION_HTTP_BASE,
  COMPANION_WS_BASE,
  CompanionRequestError,
  LINK_PROTOCOL_START_URI,
  LINK_RELEASES_URL,
  ThreeLayerAudioEngine,
  connectDualSenseViaBrowser,
  connectDualSenseViaCompanion,
  createLinkAudio,
  launchLinkViaProtocol,
  shouldAutoLaunchLink,
  type CompanionErrorCode,
  type DualSenseAudioConnectError,
  type DualSenseAudioConnectResult,
  type BrowserAudioDeviceInfo,
  type CompanionHealth,
  type CompanionStreamState,
  type DualSenseAudioMode,
  type DualSenseBindResult,
  type LinkAudioEngine,
  type LoopbackPermissionState,
  type SixChannelWaveforms,
  type ThreeLayerAudioEngineOptions,
  type WasapiEndpointInfo,
} from './link/index.js';
export {
  createPcAudioRouting,
  createSampleBank,
  type AudioGraphEvent,
  type AudioRoutingProvider,
  type AudioRoutingSnapshot,
  type PcAudioRouting,
  type SampleBank,
} from './audio/index.js';
export * from './mic/index.js';
export * from './game/index.js';
export * from './diagnostics/index.js';
export * from './bridge/index.js';
export * from './loop/index.js';
export * from './handheld/index.js';
