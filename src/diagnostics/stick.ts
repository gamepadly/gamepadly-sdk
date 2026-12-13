import type { ButtonName } from '../hid/index.js';

/**
 * Resting stick drift & micro-switch bounce diagnostics on raw (0% deadzone) input.
 */

export interface DriftThresholds {
  /** Peak resting offset (0..1) at or above which the stick is `'mild'`. Default `0.03`. */
  mildOffset: number;
  /** Peak resting offset (0..1) at or above which the stick is `'drift'`. Default `0.08`. */
  driftOffset: number;
  /**
   * Peak-to-peak resting jitter (within `jitterWindowMs`) at or above which the stick is `'mild'`.
   * Default `0.035` (±1.75%, cleanly above 8-bit DualSense ±2 LSB center play).
   */
  mildJitter: number;
  /**
   * Peak-to-peak resting jitter (within `jitterWindowMs`) at or above which the stick is `'drift'`.
   * Default `0.06` (±3.0%).
   */
  driftJitter: number;
}

export const DEFAULT_DRIFT_THRESHOLDS: Readonly<DriftThresholds> = Object.freeze({
  mildOffset: 0.03,
  driftOffset: 0.08,
  mildJitter: 0.035,
  driftJitter: 0.06,
});

export interface StickDriftTrackerOptions {
  /** Radius below which the stick counts as "at rest". Default `0.22`. */
  restMaxMagnitude?: number;
  /** Time the stick must stay at rest before sampling (filters spring rebound). Default `350` ms. */
  settleMs?: number;
  /**
   * Hold-back window before settled samples commit to peak metrics (filters ramp-up frames as a
   * thumb begins pushing the stick out of the rest band). Default `550` ms.
   */
  exitGuardMs?: number;
  /**
   * Sliding window duration used to measure peak-to-peak resting jitter so unrelated grip shifts
   * separated by many seconds do not inflate jitter. Default `1000` ms.
   */
  jitterWindowMs?: number;
  /**
   * Continuous duration (ms) a stick must stay steadily pegged outside `restMaxMagnitude`
   * (within `severeStuckMaxDelta`) before reporting `'severe_stuck'`. Default `3500` ms.
   */
  severeStuckMs?: number;
  /**
   * Max per-axis delta around the stuck anchor to classify an out-of-band stick as
   * mechanically stuck rather than actively steered. Default `0.035`.
   */
  severeStuckMaxDelta?: number;
  /** Verdict thresholds (partial overrides merge with `DEFAULT_DRIFT_THRESHOLDS`). */
  thresholds?: Partial<DriftThresholds>;
}

export interface ButtonBounceTrackerOptions {
  /** Max release→re-press gap that counts as contact bounce. Default `55` ms. */
  releaseMaxMs?: number;
  /** Max press→press interval that counts as contact bounce. Default `90` ms. */
  pressIntervalMaxMs?: number;
}

export type StickDriftVerdict = 'waiting' | 'normal' | 'mild' | 'drift' | 'severe_stuck';

/** Minimum inward radial drop while returning from an active push that defers settle completion. */
const SETTLE_PROGRESS_EPS = 0.015;

export interface StickRestMetrics {
  settled: boolean;
  /** Peak resting radial offset (0..1) captured after the stick settles inside the rest band. */
  peakOffset: number;
  /** Peak-to-peak axis jitter observed within the sliding resting jitter window. */
  peakJitter: number;
  verdict: StickDriftVerdict;
}

interface RestSample {
  x: number;
  y: number;
  mag: number;
  at: number;
}

interface StickRestState {
  inRestSince: number | null;
  returningFromActive: boolean;
  settleMinMag: number;
  pending: RestSample[];
  pendingHead: number;
  jitterWindow: RestSample[];
  jitterWindowHead: number;
  settled: boolean;
  peakOffset: number;
  peakJitter: number;
  stuckAnchorX: number;
  stuckAnchorY: number;
  stuckSince: number | null;
  stuckMaxMag: number;
  severeStuck: boolean;
}

function createRestState(): StickRestState {
  return {
    inRestSince: null,
    returningFromActive: false,
    settleMinMag: 0,
    pending: [],
    pendingHead: 0,
    jitterWindow: [],
    jitterWindowHead: 0,
    settled: false,
    peakOffset: 0,
    peakJitter: 0,
    stuckAnchorX: 0,
    stuckAnchorY: 0,
    stuckSince: null,
    stuckMaxMag: 0,
    severeStuck: false,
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
 * intentional thumb pushes (entry spring rebound and exit ramp-up) via settle + exit-guard windows.
 */
export class StickDriftTracker {
  private left: StickRestState = createRestState();
  private right: StickRestState = createRestState();
  private readonly restMaxMag: number;
  private readonly settleMs: number;
  private readonly exitGuardMs: number;
  private readonly jitterWindowMs: number;
  private readonly severeStuckMs: number;
  private readonly severeStuckMaxDelta: number;
  private readonly thresholds: DriftThresholds;

  constructor(options: StickDriftTrackerOptions = {}) {
    this.restMaxMag = options.restMaxMagnitude ?? 0.22;
    this.settleMs = Math.max(0, options.settleMs ?? 350);
    this.exitGuardMs = Math.max(0, options.exitGuardMs ?? 550);
    this.jitterWindowMs = Math.max(0, options.jitterWindowMs ?? 1000);
    this.severeStuckMs = Math.max(200, options.severeStuckMs ?? 3500);
    this.severeStuckMaxDelta = Math.max(0.005, options.severeStuckMaxDelta ?? 0.035);
    this.thresholds = { ...DEFAULT_DRIFT_THRESHOLDS, ...options.thresholds };
  }

  private commitSample(state: StickRestState, sample: RestSample): void {
    state.returningFromActive = false;
    state.severeStuck = false;
    state.stuckMaxMag = 0;
    state.settled = true;
    if (sample.mag > state.peakOffset) state.peakOffset = sample.mag;

    state.jitterWindow.push(sample);
    while (
      state.jitterWindowHead < state.jitterWindow.length &&
      sample.at - state.jitterWindow[state.jitterWindowHead].at > this.jitterWindowMs
    ) {
      state.jitterWindowHead++;
    }
    if (state.jitterWindowHead >= 64) {
      state.jitterWindow = state.jitterWindow.slice(state.jitterWindowHead);
      state.jitterWindowHead = 0;
    }

    let minX = sample.x;
    let maxX = sample.x;
    let minY = sample.y;
    let maxY = sample.y;
    for (let i = state.jitterWindowHead; i < state.jitterWindow.length; i++) {
      const s = state.jitterWindow[i];
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
    const jitter = Math.max(maxX - minX, maxY - minY);
    if (jitter > state.peakJitter) state.peakJitter = jitter;
  }

  private updateAxis(state: StickRestState, x: number, y: number, now: number): void {
    const mag = Math.hypot(x, y);
    if (mag >= this.restMaxMag) {
      state.inRestSince = null;
      state.returningFromActive = true;
      state.settleMinMag = mag;
      state.pending.length = 0;
      state.pendingHead = 0;
      state.jitterWindow.length = 0;
      state.jitterWindowHead = 0;

      // Detect sticks mechanically pegged outside the rest band without intentional steering motion
      if (state.stuckSince === null) {
        state.stuckAnchorX = x;
        state.stuckAnchorY = y;
        state.stuckSince = now;
        state.stuckMaxMag = mag;
      } else if (
        Math.abs(x - state.stuckAnchorX) > this.severeStuckMaxDelta ||
        Math.abs(y - state.stuckAnchorY) > this.severeStuckMaxDelta
      ) {
        const moveDist = Math.hypot(x - state.stuckAnchorX, y - state.stuckAnchorY);
        state.stuckAnchorX = x;
        state.stuckAnchorY = y;
        state.stuckSince = now;
        if (state.severeStuck) {
          // Large deliberate steering away from the pegged point proves the stick is actively controlled;
          // smaller anchor creep preserves the highest observed pegged offset without shrinking it.
          if (moveDist > Math.max(0.12, this.severeStuckMaxDelta * 3)) {
            state.severeStuck = false;
            state.stuckMaxMag = mag;
          } else if (mag > state.stuckMaxMag) {
            state.stuckMaxMag = mag;
          }
        } else {
          state.stuckMaxMag = mag;
        }
      } else {
        if (mag > state.stuckMaxMag) state.stuckMaxMag = mag;
        if (now - state.stuckSince >= this.severeStuckMs) {
          state.severeStuck = true;
        }
      }
      return;
    }

    state.stuckSince = null;

    if (state.inRestSince === null) {
      state.inRestSince = now;
      state.settleMinMag = mag;
      state.pending.length = 0;
      state.pendingHead = 0;
      state.jitterWindow.length = 0;
      state.jitterWindowHead = 0;
      return;
    }

    // While returning from an active push, keep deferring settle start whenever the stick is
    // still gliding inward toward center (handles gentle thumb-guided releases > settleMs).
    if (state.returningFromActive && mag < state.settleMinMag - SETTLE_PROGRESS_EPS) {
      state.settleMinMag = mag;
      state.inRestSince = now;
      state.pending.length = 0;
      state.pendingHead = 0;
      return;
    }

    if (now - state.inRestSince < this.settleMs) return;

    state.pending.push({ x, y, mag, at: now });

    while (
      state.pendingHead < state.pending.length &&
      now - state.pending[state.pendingHead].at >= this.exitGuardMs
    ) {
      this.commitSample(state, state.pending[state.pendingHead++]);
    }

    if (state.pendingHead === state.pending.length) {
      state.pending.length = 0;
      state.pendingHead = 0;
    } else if (state.pendingHead >= 64) {
      state.pending = state.pending.slice(state.pendingHead);
      state.pendingHead = 0;
    }
  }

  public update(lx: number, ly: number, rx: number, ry: number, now: number): void {
    this.updateAxis(this.left, lx, ly, now);
    this.updateAxis(this.right, rx, ry, now);
  }

  private snapshotAxis(state: StickRestState): StickRestMetrics {
    if (state.severeStuck) {
      const peakOffset = Number(Math.max(state.peakOffset, state.stuckMaxMag).toFixed(4));
      const peakJitter = Number(state.peakJitter.toFixed(4));
      return {
        settled: true,
        peakOffset,
        peakJitter,
        verdict: 'severe_stuck',
      };
    }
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
