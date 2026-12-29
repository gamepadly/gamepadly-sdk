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
   * Rolling duration (ms) of settled resting samples kept for live `peakOffset` / `peakJitter`.
   * Prevents a one-time thumb brush or slow pre-sweep push from permanently latching drift once
   * the stick returns calmly to center. Default `2000` ms.
   */
  evalWindowMs?: number;
  /**
   * Continuous duration (ms) a stick must stay steadily pegged outside `restMaxMagnitude`
   * (within `severeStuckMaxDelta`) after a partial return before reporting `'severe_stuck'`. Default `3500` ms.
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
  /** Max release→re-press gap that counts as contact bounce. Default `35` ms. */
  releaseMaxMs?: number;
  /** Explicit ceiling for all press pairs. By default, short pulses use 65 ms and
   * interruptions of up to 12 ms can also be observed during longer holds. */
  pressIntervalMaxMs?: number;
  /**
   * Consecutive clean normal presses required to clear a single isolated suspected bounce (`count === 1`).
   * Repeated bounces (`count >= 2`) remain flagged until `reset()`. Default `3`.
   */
  cleanRecoveryPresses?: number;
}

export type StickDriftVerdict = 'waiting' | 'normal' | 'mild' | 'drift' | 'severe_stuck';

/** Minimum inward radial drop while returning from an active push that defers settle completion. */
const SETTLE_PROGRESS_EPS = 0.015;
/** Extra lookback beyond `exitGuardMs` trimmed when an active push (`>= restMaxMag`) begins. */
const RAMP_TRIM_EXTRA_MS = 600;

export interface StickRestMetrics {
  settled: boolean;
  /** Peak resting radial offset (0..1) observed within the current resting evaluation window. */
  peakOffset: number;
  /** Peak-to-peak axis jitter observed within the current resting evaluation window. */
  peakJitter: number;
  verdict: StickDriftVerdict;
  /** Evidence behind the verdict. A sustained input alone cannot establish a mechanical fault. */
  signal?: 'held' | 'transient' | 'offset' | 'jitter' | 'creep' | 'return';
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
  evalWindow: RestSample[];
  evalWindowHead: number;
  settled: boolean;
  peakOffset: number;
  peakJitter: number;
  stuckAnchorX: number;
  stuckAnchorY: number;
  stuckSince: number | null;
  stuckMaxMag: number;
  stuckWindow: RestSample[];
  severeStuck: boolean;
  activePeak: number;
  peakX: number;
  peakY: number;
  crossedCenter: boolean;
  returned: boolean;
  startedCentered: boolean;
  previousRest?: { x: number; y: number };
  returnShift: boolean;
}

function createRestState(): StickRestState {
  return {
    inRestSince: null,
    returningFromActive: false,
    settleMinMag: 0,
    pending: [],
    pendingHead: 0,
    evalWindow: [],
    evalWindowHead: 0,
    settled: false,
    peakOffset: 0,
    peakJitter: 0,
    stuckAnchorX: 0,
    stuckAnchorY: 0,
    stuckSince: null,
    stuckMaxMag: 0,
    stuckWindow: [],
    severeStuck: false,
    activePeak: 0,
    peakX: 0,
    peakY: 0,
    crossedCenter: false,
    returned: false,
    startedCentered: false,
    returnShift: false,
  };
}

/**
 * Exact O(N) maximum peak-to-peak X/Y spread across all sliding sub-windows of width `<= windowMs`
 * strictly within `samples[head..]`.
 */
function maxWindowSpread(samples: RestSample[], head: number, windowMs: number): number {
  const n = samples.length;
  if (n - head < 2) return 0;
  const minX: number[] = [];
  const maxX: number[] = [];
  const minY: number[] = [];
  const maxY: number[] = [];
  let hMinX = 0;
  let hMaxX = 0;
  let hMinY = 0;
  let hMaxY = 0;
  let best = 0;
  for (let i = head; i < n; i++) {
    const s = samples[i];
    const cutoff = s.at - windowMs;
    while (hMinX < minX.length && samples[minX[hMinX]].at < cutoff) hMinX++;
    while (hMaxX < maxX.length && samples[maxX[hMaxX]].at < cutoff) hMaxX++;
    while (hMinY < minY.length && samples[minY[hMinY]].at < cutoff) hMinY++;
    while (hMaxY < maxY.length && samples[maxY[hMaxY]].at < cutoff) hMaxY++;
    while (minX.length > hMinX && samples[minX[minX.length - 1]].x >= s.x) minX.pop();
    while (maxX.length > hMaxX && samples[maxX[maxX.length - 1]].x <= s.x) maxX.pop();
    while (minY.length > hMinY && samples[minY[minY.length - 1]].y >= s.y) minY.pop();
    while (maxY.length > hMaxY && samples[maxY[maxY.length - 1]].y <= s.y) maxY.pop();
    minX.push(i);
    maxX.push(i);
    minY.push(i);
    maxY.push(i);
    const spreadX = samples[maxX[hMaxX]].x - samples[minX[hMinX]].x;
    const spreadY = samples[maxY[hMaxY]].y - samples[minY[hMinY]].y;
    if (spreadX > best) best = spreadX;
    if (spreadY > best) best = spreadY;
  }
  return best;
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
  private readonly evalWindowMs: number;
  private readonly severeStuckMs: number;
  private readonly severeStuckMaxDelta: number;
  private readonly thresholds: DriftThresholds;

  constructor(options: StickDriftTrackerOptions = {}) {
    this.restMaxMag = options.restMaxMagnitude ?? 0.22;
    this.settleMs = Math.max(0, options.settleMs ?? 350);
    this.exitGuardMs = Math.max(0, options.exitGuardMs ?? 550);
    this.jitterWindowMs = Math.max(0, options.jitterWindowMs ?? 1000);
    this.evalWindowMs = Math.max(this.jitterWindowMs, options.evalWindowMs ?? 2000);
    this.severeStuckMs = Math.max(200, options.severeStuckMs ?? 3500);
    this.severeStuckMaxDelta = Math.max(0.005, options.severeStuckMaxDelta ?? 0.035);
    this.thresholds = { ...DEFAULT_DRIFT_THRESHOLDS, ...options.thresholds };
  }

  private recomputeEvalPeaks(state: StickRestState): void {
    let peakOffset = 0;
    for (let i = state.evalWindowHead; i < state.evalWindow.length; i++) {
      const s = state.evalWindow[i];
      if (s.mag > peakOffset) peakOffset = s.mag;
    }
    state.peakOffset = peakOffset;
    state.peakJitter = maxWindowSpread(state.evalWindow, state.evalWindowHead, this.jitterWindowMs);
    if (state.evalWindowHead >= state.evalWindow.length) {
      state.settled = false;
    }
  }

  private trimPrePushRamp(state: StickRestState, now: number): void {
    const cutoff = now - (this.exitGuardMs + RAMP_TRIM_EXTRA_MS);
    let trimmed = false;
    while (state.evalWindow.length > state.evalWindowHead) {
      const tail = state.evalWindow[state.evalWindow.length - 1];
      if (tail.at >= cutoff && tail.mag >= this.thresholds.mildOffset) {
        state.evalWindow.pop();
        trimmed = true;
      } else {
        break;
      }
    }
    if (trimmed) {
      this.recomputeEvalPeaks(state);
    }
  }

  private commitSample(state: StickRestState, sample: RestSample): void {
    // First settled sample after an active push (`>= restMaxMag`) starts a fresh resting cycle
    // so pre-sweep slow ramp-ups or earlier thumb contacts never pollute post-sweep rest.
    if (state.returningFromActive) {
      state.evalWindow.length = 0;
      state.evalWindowHead = 0;
      const prev = state.previousRest;
      state.returnShift = !!prev && Math.hypot(prev.x - sample.x, prev.y - sample.y) >= this.thresholds.mildOffset;
      state.returned = true;
      state.startedCentered = state.crossedCenter || sample.mag < this.thresholds.mildOffset;
      state.activePeak = 0;
    }
    if (sample.mag < this.thresholds.mildOffset) state.startedCentered = true;
    state.previousRest = sample;
    state.returningFromActive = false;
    state.severeStuck = false;
    state.stuckMaxMag = 0;
    state.settled = true;

    state.evalWindow.push(sample);
    while (
      state.evalWindowHead < state.evalWindow.length &&
      sample.at - state.evalWindow[state.evalWindowHead].at > this.evalWindowMs
    ) {
      state.evalWindowHead++;
    }
    if (state.evalWindowHead >= 128) {
      state.evalWindow = state.evalWindow.slice(state.evalWindowHead);
      state.evalWindowHead = 0;
    }

    this.recomputeEvalPeaks(state);
  }

  private updateAxis(state: StickRestState, x: number, y: number, now: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(now)) return;
    const mag = Math.hypot(x, y);
    if (mag >= this.restMaxMag) {
      // A radial return stays near the ray of the preceding push. Turning a
      // corner on a square gate also reduces radius, without releasing the stick.
      const along = x * state.peakX + y * state.peakY;
      if (mag >= state.activePeak || along < Math.cos(Math.PI / 6) * mag * state.activePeak) {
        state.activePeak = mag;
        state.peakX = x;
        state.peakY = y;
      }
      state.crossedCenter = false;
      if (!state.returningFromActive) {
        this.trimPrePushRamp(state, now);
      }
      state.inRestSince = null;
      state.returningFromActive = true;
      state.settleMinMag = mag;
      state.pending.length = 0;
      state.pendingHead = 0;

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
      // A stalled return still has real sensor noise. Retain the latest stationary
      // window rather than manufacturing a zero peak-to-peak reading.
      if (state.stuckSince === now) state.stuckWindow.length = 0;
      if (Math.min(1, state.activePeak) - state.stuckMaxMag >= 0.12) {
        const w = state.stuckWindow;
        while (w.length && w[0].at < now - this.evalWindowMs) w.shift();
        if (w.length && w[w.length - 1].at === now) w.pop();
        w.push({ x, y, mag, at: now });
      }
      return;
    }

    state.stuckWindow.length = 0;
    state.stuckSince = null;
    state.severeStuck = false;
    // End the previous push immediately. The settle/exit guard applies to
    // resting measurements only, not to separating consecutive gestures.
    state.activePeak = 0;
    if (mag < this.thresholds.mildOffset) state.crossedCenter = true;

    if (state.inRestSince === null) {
      state.inRestSince = now;
      state.settleMinMag = mag;
      state.pending.length = 0;
      state.pendingHead = 0;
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
    if (!Number.isFinite(now)) return;
    this.updateAxis(this.left, lx, ly, now);
    this.updateAxis(this.right, rx, ry, now);
  }

  private snapshotAxis(state: StickRestState): StickRestMetrics {
    const peakOffset = state.peakOffset;
    const peakJitter = state.peakJitter;
    const metrics = { settled: state.settled, peakOffset, peakJitter };
    if (state.severeStuck) {
      // A long push is observationally identical to a pinned sensor. Require an
      // interrupted return before escalating. Keep the live radial offset visible.
      if (Math.min(1, state.activePeak) - state.stuckMaxMag < 0.12) {
        return { ...metrics, settled: false, verdict: 'waiting', signal: 'held' };
      }
      return {
        settled: true, peakOffset: state.stuckMaxMag,
        peakJitter: maxWindowSpread(state.stuckWindow, 0, this.jitterWindowMs), verdict: 'severe_stuck',
      };
    }
    const verdict = classifyRestVerdict(state.settled, peakOffset, peakJitter, this.thresholds);
    if (verdict === 'waiting' || verdict === 'normal') return { ...metrics, verdict };

    // Preserve true peaks above. Only escalate repeated excursions, a slow trend,
    // or a reproducible offset after returning. A single step has no such evidence.
    const samples = state.evalWindow;
    const head = state.evalWindowHead;
    const first = samples[head];
    const last = samples[samples.length - 1];
    let high = 0, runs = 0, inRun = false, gradual = 0, mild = 0;
    let prev = first;
    const limit = verdict === 'drift' ? this.thresholds.driftOffset : this.thresholds.mildOffset;
    for (let i = head; i < samples.length; i++) {
      const s = samples[i];
      if (s.mag >= this.thresholds.mildOffset) mild++;
      if (s.mag >= limit) {
        high++;
        if (!inRun) runs++;
        inRun = true;
      } else if (s.mag < limit * 0.8) inRun = false;
      if (s.mag > prev.mag && s.mag - prev.mag < 0.01) gradual += s.mag - prev.mag;
      prev = s;
    }
    const jitterLimit = verdict === 'drift' ? this.thresholds.driftJitter : this.thresholds.mildJitter;
    // Hysteretic reversals ignore tiny ADC chatter on a sustained push.
    const swings = (axis: 'x' | 'y') => {
      let sign = 0, extreme = first[axis], count = 0;
      for (let i = head + 1; i < samples.length; i++) {
        const value = samples[i][axis];
        if (Math.abs(value - extreme) >= jitterLimit * 0.6 && (value - extreme) * sign <= 0) {
          sign = Math.sign(value - extreme);
          count++;
          extreme = value;
        } else if ((value - extreme) * sign > 0) extreme = value;
      }
      return count;
    };
    const n = samples.length - head;
    const mid = samples[head + Math.floor(n / 2)];
    if (last.at - first.at >= 500 && last.mag - first.mag >= this.thresholds.mildOffset &&
        mid.mag > first.mag + 0.01 && last.mag > mid.mag + 0.01 &&
        gradual >= this.thresholds.mildOffset && peakJitter < this.thresholds.driftJitter) {
      return { ...metrics, verdict, signal: 'creep' };
    }
    // A few noisy peaks above 8% must not turn a steady mild offset into severe drift.
    if (verdict === 'drift' && peakJitter < this.thresholds.driftJitter &&
        mild > n / 2 && high < n / 2) {
      return { ...metrics, verdict: 'mild', signal: 'offset' };
    }
    if (runs >= 2 || (peakJitter >= jitterLimit && (swings('x') >= 3 || swings('y') >= 3))) {
      return { ...metrics, verdict, signal: 'jitter' };
    }
    if (high === 0 || (high === 1 && samples.length - head > 1) || last.mag < limit * 0.8) {
      return { ...metrics, verdict: 'waiting', signal: 'transient' };
    }
    if (state.startedCentered || (!state.returned && verdict === 'drift')) {
      return { ...metrics, verdict: 'waiting', signal: 'held' };
    }
    return { ...metrics, verdict, signal: state.returnShift ? 'return' : 'offset' };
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
  cleanStreak: number;
}

/**
 * Flags possible contact bounce when a short release interrupts a hold or a short pulse repeats.
 * Single isolated glitches recover automatically after 3 consecutive clean presses; repeated bounces
 * stay flagged until `reset()`.
 */
export class ButtonBounceTracker {
  private states = new Map<ButtonName, ButtonTiming>();
  private counts = new Map<ButtonName, number>();
  private readonly releaseMaxMs: number;
  private readonly pressIntervalMaxMs?: number;
  private readonly cleanRecoveryPresses: number;

  constructor(options: ButtonBounceTrackerOptions = {}) {
    this.releaseMaxMs = options.releaseMaxMs ?? 35;
    this.pressIntervalMaxMs = options.pressIntervalMaxMs;
    this.cleanRecoveryPresses = Math.max(1, options.cleanRecoveryPresses ?? 3);
  }

  public update(
    buttons: Record<ButtonName, boolean>,
    now: number,
    ignoredButtons?: ReadonlySet<ButtonName>
  ): void {
    if (!Number.isFinite(now)) return;
    for (const [key, pressed] of Object.entries(buttons) as Array<[ButtonName, boolean]>) {
      if (ignoredButtons?.has(key)) {
        this.counts.delete(key);
        this.states.delete(key);
        continue;
      }
      let timing = this.states.get(key);
      if (!timing) {
        timing = { pressed, lastPressAt: pressed ? now : -Infinity, lastReleaseAt: -Infinity, cleanStreak: 0 };
        this.states.set(key, timing);
        continue;
      }

      if (pressed && !timing.pressed) {
        const gap = now - timing.lastReleaseAt;
        // The configured ceiling applies to both interrupted holds and pulses.
        const maxInterval = this.pressIntervalMaxMs ?? (gap <= 12 ? Infinity : 65);
        const isBounce =
          gap > 0 && gap <= this.releaseMaxMs &&
          timing.lastReleaseAt > timing.lastPressAt &&
          now - timing.lastPressAt <= maxInterval &&
          (gap <= 12 || timing.lastReleaseAt - timing.lastPressAt <= 20);

        if (isBounce) {
          this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
          timing.cleanStreak = 0;
        } else {
          timing.cleanStreak++;
          if (this.counts.get(key) === 1 && timing.cleanStreak >= this.cleanRecoveryPresses) {
            this.counts.delete(key);
          }
        }
        timing.lastPressAt = now;
      } else if (!pressed && timing.pressed) {
        timing.lastReleaseAt = now;
      }
      timing.pressed = pressed;
    }
  }

  public breakSequence(): void {
    this.states.clear();
  }

  public getBouncedButtons(): ButtonName[] {
    return Array.from(this.counts.keys());
  }

  public reset(): void {
    this.states.clear();
    this.counts.clear();
  }
}
