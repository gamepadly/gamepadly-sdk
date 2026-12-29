/**
 * @gamepadly/sdk/diagnostics — Building blocks for a browser controller tester.
 *
 * - `createCircularity` / `updateCircularity` / `buildSectorPath`: 72-sector 360° circularity error.
 * - `StickDriftTracker` / `classifyRestVerdict`: resting drift & jitter with a settle window.
 * - `ButtonBounceTracker`: micro-switch double-click (contact bounce) detection.
 * - `createControllerTelemetry`: per-controller memory of all of the above + intentional-input
 *   auto-switching, driven by one `update(now)` call per frame.
 *
 * Everything works on raw (0% deadzone) input and has no UI or framework dependency.
 *
 * @module @gamepadly/sdk/diagnostics
 */
export {
  CIRCULARITY_MIN_RIM_MAGNITUDE,
  CIRCULARITY_MIN_SECTORS,
  CIRCULARITY_SECTORS,
  buildSectorPath,
  createCircularity,
  updateCircularity,
  type CircularityStats,
} from './circularity.js';

export {
  ButtonBounceTracker,
  DEFAULT_DRIFT_THRESHOLDS,
  StickDriftTracker,
  classifyRestVerdict,
  type ButtonBounceTrackerOptions,
  type DriftThresholds,
  type StickDriftTrackerOptions,
  type StickDriftVerdict,
  type StickRestMetrics,
} from './stick.js';

export {
  createControllerTelemetry,
  type ControllerTelemetry,
  type ControllerTelemetryOptions,
  type SlotDiagnostics,
  type TriggerObservation,
  type TelemetryFrame,
  type TelemetrySource,
} from './telemetry.js';
