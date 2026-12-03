/**
 * @gamepadly/sdk/mic — Microphone blow sensor (prefers a connected DualSense mic, works with any mic).
 *
 * Independent of Gamepadly Link and of the controller hub; `start()` must run inside a user gesture.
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
