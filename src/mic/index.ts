/**
 * @gamepadly/sdk/mic — Microphone blow sensor & level meter (prefer a connected DualSense mic, work with any mic).
 *
 * Independent of Gamepadly Link and of the controller hub; `start()` must run inside a user gesture.
 *
 * @module @gamepadly/sdk/mic
 */
export {
  analyzeBlowSpectrum,
  createMicBlowSensor,
  type BlowSpectrumMetrics,
  type MicBlowOptions,
  type MicBlowSensor,
  type MicBlowState,
  type MicBlowStatus,
} from './blow.js';

export {
  createMicLevelMeter,
  type MicLevelMeter,
  type MicLevelOptions,
  type MicLevelState,
  type MicLevelStatus,
} from './level.js';

export {
  CONTROLLER_MIC_RE,
  isMicInputSupported,
  openMicInput,
  timeDomainRms,
  type MicInput,
  type MicInputError,
  type MicInputOptions,
} from './input.js';
