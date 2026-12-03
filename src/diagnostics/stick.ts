import type { ButtonName } from '../hid/index.js';

/**
 * Resting stick drift & micro-switch bounce diagnostics on raw (0% deadzone) input.
 */

export interface DriftThresholds {
  /** Peak resting offset (0..1) at or above which the stick is `'mild'`. Default `0.03`. */
  mildOffset: number;
  /** Peak resting offset (0..1) at or above which the stick is `'drift'`. Default `0.08`. */
  driftOffset: number;
  /** Peak-to-peak resting jitter at or above which the stick is `'mild'`. Default `0.015`. */
  mildJitter: number;
  /** Peak-to-peak resting jitter at or above which the stick is `'drift'`. Default `0.03`. */
  driftJitter: number;
}

export const DEFAULT_DRIFT_THRESHOLDS: Readonly<DriftThresholds> = Object.freeze({
  mildOffset: 0.03,
  driftOffset: 0.08,
  mildJitter: 0.015,
  driftJitter: 0.03,
});

export interface StickDriftTrackerOptions {
  /** Radius below which the stick counts as "at rest". Default `0.22`. */
  restMaxMagnitude?: number;
  /** Time the stick must stay at rest before sampling (filters spring rebound). Default `350` ms. */
  settleMs?: number;
  /** Verdict thresholds (partial overrides merge with `DEFAULT_DRIFT_THRESHOLDS`). */
  thresholds?: Partial<DriftThresholds>;
}

export interface ButtonBounceTrackerOptions {
  /** Max release→re-press gap that counts as contact bounce. Default `55` ms. */
  releaseMaxMs?: number;
  /** Max press→press interval that counts as contact bounce. Default `90` ms. */
  pressIntervalMaxMs?: number;
}

export type StickDriftVerdict = 'waiting' | 'normal' | 'mild' | 'drift';

export interface StickRestMetrics {
  settled: boolean;
  /** Peak resting radial offset (0..1) captured after the stick settles inside the rest band. */
  peakOffset: number;
  /** Peak-to-peak axis jitter observed during a continuous settled rest window. */
  peakJitter: number;
  verdict: StickDriftVerdict;
}

interface StickRestState {
  inRestSince: number | null;
  sessionActive: boolean;
  sessionMinX: number;
  sessionMaxX: number;
  sessionMinY: number;
  sessionMaxY: number;
  settled: boolean;
  peakOffset: number;
  peakJitter: number;
}

function createRestState(): StickRestState {
  return {
    inRestSince: null,
    sessionActive: false,
    sessionMinX: 0,
    sessionMaxX: 0,
    sessionMinY: 0,
    sessionMaxY: 0,
    settled: false,
    peakOffset: 0,
    peakJitter: 0,
  };
}

export function classifyRestVerdict(
  settled: boolean,
  peakOffset: number,
  peakJitter: number,
  thresholds: DriftThresholds = DEFAULT_DRIFT_THRESHOLDS
): StickDriftVerdict {
  if (!settled) return 'waiting';
  if (peakOffset >= thresholds.driftOffset || peakJitter >= thresholds.driftJitter) return 'drift';
  if (peakOffset >= thresholds.mildOffset || peakJitter >= thresholds.mildJitter) return 'mild';
  return 'normal';
}

/**
 * Tracks resting 0%-deadzone peak offset and axis jitter for both thumbsticks while filtering out
 * intentional thumb pushes and spring-rebound transients via a 350 ms settle window.
 */
export class StickDriftTracker {
  private left: StickRestState = createRestState();
  private right: StickRestState = createRestState();
  private readonly restMaxMag: number;
  private readonly settleMs: number;
  private readonly thresholds: DriftThresholds;

  constructor(options: StickDriftTrackerOptions = {}) {
    this.restMaxMag = options.restMaxMagnitude ?? 0.22;
    this.settleMs = options.settleMs ?? 350;
    this.thresholds = { ...DEFAULT_DRIFT_THRESHOLDS, ...options.thresholds };
  }

  private updateAxis(state: StickRestState, x: number, y: number, now: number): void {
    const mag = Math.hypot(x, y);
    if (mag >= this.restMaxMag) {
      state.inRestSince = null;
      state.sessionActive = false;
      return;
    }

    if (state.inRestSince === null) {
      state.inRestSince = now;
      state.sessionActive = false;
      return;
    }

    if (now - state.inRestSince < this.settleMs) return;

    if (!state.sessionActive) {
      state.sessionActive = true;
      state.sessionMinX = x;
      state.sessionMaxX = x;
      state.sessionMinY = y;
      state.sessionMaxY = y;
    } else {
      if (x < state.sessionMinX) state.sessionMinX = x;
      if (x > state.sessionMaxX) state.sessionMaxX = x;
      if (y < state.sessionMinY) state.sessionMinY = y;
      if (y > state.sessionMaxY) state.sessionMaxY = y;
    }

    state.settled = true;
    if (mag > state.peakOffset) state.peakOffset = mag;
    const jitter = Math.max(state.sessionMaxX - state.sessionMinX, state.sessionMaxY - state.sessionMinY);
    if (jitter > state.peakJitter) state.peakJitter = jitter;
  }

  public update(lx: number, ly: number, rx: number, ry: number, now: number): void {
    this.updateAxis(this.left, lx, ly, now);
    this.updateAxis(this.right, rx, ry, now);
  }

  private snapshotAxis(state: StickRestState): StickRestMetrics {
    const peakOffset = Number(state.peakOffset.toFixed(4));
    const peakJitter = Number(state.peakJitter.toFixed(4));
    return {
      settled: state.settled,
      peakOffset,
      peakJitter,
      verdict: classifyRestVerdict(state.settled, peakOffset, peakJitter, this.thresholds),
    };
  }

  public getSnapshot(): { left: StickRestMetrics; right: StickRestMetrics } {
    return {
      left: this.snapshotAxis(this.left),
      right: this.snapshotAxis(this.right),
    };
  }

  public reset(): void {
    this.left = createRestState();
    this.right = createRestState();
  }
}

interface ButtonTiming {
  pressed: boolean;
  lastPressAt: number;
  lastReleaseAt: number;
}

/**
 * Detects faulty micro-switch contact bounce (double-click within 55ms release / 90ms press interval).
 */
export class ButtonBounceTracker {
  private states = new Map<ButtonName, ButtonTiming>();
  private counts = new Map<ButtonName, number>();
  private readonly releaseMaxMs: number;
  private readonly pressIntervalMaxMs: number;

  constructor(options: ButtonBounceTrackerOptions = {}) {
    this.releaseMaxMs = options.releaseMaxMs ?? 55;
    this.pressIntervalMaxMs = options.pressIntervalMaxMs ?? 90;
  }

  public update(buttons: Record<ButtonName, boolean>, now: number): void {
    for (const [key, pressed] of Object.entries(buttons) as Array<[ButtonName, boolean]>) {
      let timing = this.states.get(key);
      if (!timing) {
        timing = { pressed, lastPressAt: pressed ? now : 0, lastReleaseAt: 0 };
        this.states.set(key, timing);
        continue;
      }

      if (pressed && !timing.pressed) {
        if (
          timing.lastReleaseAt > 0 &&
          timing.lastPressAt > 0 &&
          now - timing.lastReleaseAt <= this.releaseMaxMs &&
          now - timing.lastPressAt <= this.pressIntervalMaxMs
        ) {
          this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
        }
        timing.lastPressAt = now;
      } else if (!pressed && timing.pressed) {
        timing.lastReleaseAt = now;
      }
      timing.pressed = pressed;
    }
  }

  public getBouncedButtons(): ButtonName[] {
    return Array.from(this.counts.keys());
  }

  public reset(): void {
    this.states.clear();
    this.counts.clear();
  }
}
