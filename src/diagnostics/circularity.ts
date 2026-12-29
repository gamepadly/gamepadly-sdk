/**
 * True 360° stick circularity measurement: the stick's outer travel is binned into 72 five-degree
 * sectors and the reported error is the mean radial deviation from the unit circle across the
 * complete ring, never a single peak value. Feed it raw (0% deadzone) axes.
 */
/** 5-degree angular sectors for true 360-degree circularity measurement. */
export const CIRCULARITY_SECTORS = 72;
const SECTORS = CIRCULARITY_SECTORS;
const TWO_PI = Math.PI * 2;
const SECTOR_SIZE = TWO_PI / SECTORS;
/**
 * Maximum angular delta between consecutive outer-rim samples to treat as one continuous sweep
 * (40° = 8 sectors, strictly below a 45° diagonal jump). Covers up to ~6.6 rev/s at 60 Hz or
 * ~3.3 rev/s at 30 Hz so standard rAF Gamepad API polling never leaves dashed sector gaps.
 */
const MAX_SWEEP_STEP_RAD = (40 * Math.PI) / 180;

/** Threshold for an outer-rim anchor, not a cut-off for measured travel. */
export const CIRCULARITY_MIN_RIM_MAGNITUDE = 0.72;
/** @deprecated Kept for import compatibility. A 360° result needs all sectors. */
export const CIRCULARITY_MIN_SECTORS = 12;

interface RimSample { ang: number; mag: number; index: number; at?: number }
interface Sweep {
  prev?: RimSample;
  direct: Float32Array;
  estimated: Float32Array;
  entry: Map<number, RimSample>;
  pending: Map<number, RimSample>;
  visited: Set<number>;
  lastRim?: RimSample;
  anchored: boolean;
  fromRest: boolean;
  isolated: Float32Array;
}
const sweeps = new WeakMap<CircularityStats, Sweep>();

export interface CircularityStats {
  /** Display envelope, measured peaks take priority over interpolation. */
  sectors: Float32Array;
  /** Display coverage, including estimated directions. */
  coveragePct: number;
  /** Mean absolute radial error over all 72 directions, null for an incomplete sweep. */
  avgErrorPct: number | null;
  maxMag: number;
  measuredPct?: number;
  interpolatedCount?: number;
  shortCount?: number;
  maxUnderPct?: number;
  maxOverPct?: number;
  revision?: number;
}

export function createCircularity(): CircularityStats {
  return {
    sectors: new Float32Array(SECTORS), coveragePct: 0, measuredPct: 0,
    interpolatedCount: 0, shortCount: 0, revision: 0,
    avgErrorPct: null, maxMag: 0,
  };
}

// An isolated two-point fragment without an observed launch or release can
// contradict an estimate, but cannot close an unobserved sector on its own.
function isolatedDip(sweep: Sweep): RimSample | undefined {
  if (!sweep.anchored && !sweep.fromRest && sweep.pending.size === 1) {
    return sweep.pending.values().next().value;
  }
}

function summarize(c: CircularityStats, sweep: Sweep): void {
  const dip = isolatedDip(sweep);
  let measured = 0, filled = 0, short = 0, sum = 0, under = 0, over = 0;
  for (let i = 0; i < SECTORS; i++) {
    const partial = dip?.index === i ? dip.mag : 0;
    const r = Math.max(sweep.direct[i], sweep.estimated[i] ? Math.max(sweep.isolated[i], partial) : 0);
    if (r > 0) {
      measured++;
      if (r < Math.fround(CIRCULARITY_MIN_RIM_MAGNITUDE)) short++;
      under = Math.max(under, 1 - r);
      over = Math.max(over, r - 1);
    }
    const value = r || sweep.estimated[i];
    c.sectors[i] = value;
    if (value > 0) {
      filled++;
      sum += Math.abs(value - 1);
    }
  }
  c.revision = (c.revision ?? 0) + 1;
  c.coveragePct = Math.round(100 * filled / SECTORS);
  c.measuredPct = Math.round(100 * measured / SECTORS);
  c.shortCount = short;
  c.interpolatedCount = filled - measured;
  c.maxUnderPct = under * 100;
  c.maxOverPct = over * 100;
  c.avgErrorPct = filled === SECTORS ? Number((sum * 100 / SECTORS).toFixed(2)) : null;
}

function sector(angle: number): number {
  // Snap floating-point noise at exact five-degree boundaries.
  return Math.floor(angle / SECTOR_SIZE + 1e-10);
}

function angularDelta(a: RimSample, b: RimSample): number {
  return ((b.ang - a.ang + 3 * Math.PI) % TWO_PI) - Math.PI;
}

// When the gesture began at rest, a strictly outward launch or inward release
// is ambiguous even if it happens to pass through the last missing direction.
function sustainedEdge(edge: Map<number, RimSample>, outward: boolean): boolean {
  let previous: number | undefined;
  for (const { mag } of edge.values()) {
    const radius = Math.fround(mag);
    if (previous !== undefined && (outward ? radius <= previous : radius >= previous)) return true;
    previous = radius;
  }
  return false;
}

export function updateCircularity(c: CircularityStats, x: number, y: number, now?: number): void {
  let sweep = sweeps.get(c);
  if (!sweep || (c.maxMag === 0 && c.coveragePct === 0 && sweep.prev)) {
    sweep = { direct: new Float32Array(SECTORS), estimated: new Float32Array(SECTORS),
      entry: new Map(), pending: new Map(), visited: new Set(), anchored: false,
      fromRest: false, isolated: new Float32Array(SECTORS) };
    sweeps.set(c, sweep);
  }
  const mag = Math.hypot(x, y);
  if (Number.isFinite(mag)) c.maxMag = Math.max(c.maxMag, mag);
  // Returning to the rest band, losing focus, or a time discontinuity breaks a sweep.
  const prev = sweep.prev;
  const inRest = !Number.isFinite(mag) || mag < 0.22;
  if (inRest && !prev) {
    sweep.fromRest = true;
    return;
  }
  const ang = (Math.atan2(y, x) + TWO_PI) % TWO_PI;
  const index = sector(ang) % SECTORS;
  const sample = { ang, index, mag, at: now };
  const dtOk = now === undefined || prev?.at === undefined || (now >= prev.at && now - prev.at <= 100);
  const continuous = prev && Math.abs(angularDelta(prev, sample)) <= MAX_SWEEP_STEP_RAD + 1e-10 && dtOk;
  const fragment = isolatedDip(sweep);
  let dirty = false;
  if (inRest || (prev && !continuous)) {
    if (fragment) {
      if (!inRest && dtOk) {
        sweep.isolated[fragment.index] = Math.max(sweep.isolated[fragment.index], fragment.mag);
      }
      dirty = !!sweep.estimated[fragment.index];
    }
    sweep.anchored = false;
    sweep.fromRest = inRest;
    sweep.lastRim = undefined;
    sweep.visited.clear();
    sweep.entry.clear();
    sweep.pending.clear();
    sweep.prev = undefined;
    if (inRest) {
      if (dirty) summarize(c, sweep);
      return;
    }
  }
  const rim = mag + 1e-10 >= CIRCULARITY_MIN_RIM_MAGNITUDE;
  const record = (values: Float32Array, i: number, r: number) => {
    const value = Math.fround(r);
    if (value <= values[i]) return;
    values[i] = value;
    dirty = true;
  };

  const bridge = (a: RimSample, b: RimSample) => {
    const turn = angularDelta(a, b);
    if (turn === 0 || Math.abs(turn) > MAX_SWEEP_STEP_RAD + 1e-10) return;
    const start = sector(a.ang);
    const end = sector(a.ang + turn);
    const step = Math.sign(turn);
    for (let i = start + step; step > 0 ? i < end : i > end; i += step) {
      const j = (i + SECTORS) % SECTORS;
      if (sweep.direct[j]) continue;
      const t = ((i + 0.5) * SECTOR_SIZE - a.ang) / turn;
      if (t > 0 && t < 1) record(sweep.estimated, j, a.mag + (b.mag - a.mag) * t);
    }
  };

  const anchor = sweep.lastRim;
  if (!anchor && rim && sweep.visited.size === SECTORS) {
    // A complete inner circle followed by a push is not an outer sweep.
    sweep.entry.clear();
    sweep.visited.clear();
  }
  sweep.visited.add(index);
  if (rim) {
    if (anchor && anchor.index !== index) sweep.anchored = true;
    record(sweep.direct, index, mag);
    sweep.pending.delete(index);
    if (anchor && sweep.pending.size) {
      // Confirm a low arc only once it rejoins the rim in angular order.
      // A release followed by a push back along the same line has no such support.
      const arc = [...sweep.pending.values(), sample];
      let from = anchor;
      let direction = 0;
      let ordered = true;
      for (const to of arc) {
        if (from.index === to.index) continue;
        const turn = angularDelta(from, to);
        if (Math.abs(turn) > MAX_SWEEP_STEP_RAD + 1e-10 || turn * direction < 0) ordered = false;
        direction = Math.sign(turn);
        from = to;
      }
      if (ordered && direction && sweep.anchored) {
        from = anchor;
        for (const to of arc) {
          if (from.index === to.index) continue;
          record(sweep.direct, to.index, to.mag);
          bridge(from, to);
          from = to;
        }
      }
      sweep.pending.clear();
    } else if (anchor) {
      bridge(anchor, sample);
    }
    sweep.lastRim = sample;
  } else if (index !== anchor?.index) {
    const edge = anchor ? sweep.pending : sweep.entry;
    if (mag > (edge.get(index)?.mag ?? 0)) edge.set(index, sample);
  }

  // A continuous, fully sampled revolution can begin or end inside the defect.
  // Never borrow the missing directions from a previous pass or from interpolation.
  if (sweep.anchored && sweep.visited.size === SECTORS && (sweep.entry.size || sweep.pending.size)) {
    for (const edge of [sweep.entry, sweep.pending]) {
      if (!sweep.fromRest || sustainedEdge(edge, edge === sweep.entry)) {
        for (const p of edge.values()) record(sweep.direct, p.index, p.mag);
      }
    }
    sweep.entry.clear();
  }
  sweep.prev = sample;
  const next = isolatedDip(sweep);
  if (next !== fragment && ((fragment && sweep.estimated[fragment.index]) ||
      (next && sweep.estimated[next.index]))) dirty = true;
  if (dirty) summarize(c, sweep);
}

/**
 * SVG path (`M…L…`) of the swept rim, centred on `(cx, cy)` with unit circle = `radius`.
 * Draws separate continuous arcs across unsampled gaps instead of misleading chord lines, and only
 * closes the loop (`Z`) once the full 360° perimeter has been swept (legacy mode bridges up to two missing sectors).
 */
export function buildSectorPath(sectors: Float32Array, cx: number, cy: number, radius: number, strict = false): string {
  let filled = 0;
  let firstEmpty = -1;
  let firstFilled = -1;
  for (let i = 0; i < SECTORS; i++) {
    if (sectors[i] > 0) {
      filled++;
      if (firstFilled === -1) firstFilled = i;
    } else if (firstEmpty === -1) {
      firstEmpty = i;
    }
  }
  if (filled === 0) return '';

  const pointAt = (idx: number): string => {
    const ang = ((idx + 0.5) / SECTORS) * TWO_PI;
    const clampedR = Math.min(1.34, sectors[idx]);
    const px = cx + Math.cos(ang) * radius * clampedR;
    const py = cy + Math.sin(ang) * radius * clampedR;
    return `${px.toFixed(1)},${py.toFixed(1)}`;
  };

  if (firstEmpty === -1) {
    const pts: string[] = [];
    for (let i = 0; i < SECTORS; i++) {
      pts.push(`${i === 0 ? 'M' : 'L'}${pointAt(i)}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }

  // Start at a filled sector so a contiguous gap straddling 71 -> 0 is never split across the loop boundary.
  // Track where the largest empty gap ends so open-arc iteration starts right after it.
  let maxGap = 0;
  let maxGapEnd = firstEmpty;
  let curGap = 0;
  for (let step = 0; step < SECTORS; step++) {
    const idx = (firstFilled + step) % SECTORS;
    if (sectors[idx] <= 0) {
      curGap++;
      if (curGap > maxGap) {
        maxGap = curGap;
        maxGapEnd = idx;
      }
    } else {
      curGap = 0;
    }
  }

  // Close the loop whenever the entire 360° perimeter has been traversed with no gap wider than 2 sectors (10°).
  if (!strict && filled >= 24 && maxGap <= 2) {
    const pts: string[] = [];
    for (let i = 0; i < SECTORS; i++) {
      if (sectors[i] <= 0) continue;
      pts.push(`${pts.length === 0 ? 'M' : 'L'}${pointAt(i)}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }

  // Open partial sweep: start immediately after the largest empty gap (>= 3 sectors) so wrap-around arcs
  // stay unbroken. Bridge single-sector (5°) frame skips inside an arc while splitting cleanly across any
  // unsampled gap of >= 2 sectors (10°). Isolated single-sector runs emit a zero-length L segment for round caps.
  const cmds: string[] = [];
  let runStartPoint: string | null = null;
  let runLen = 0;
  let emptyRun = 0;
  for (let step = 1; step <= SECTORS; step++) {
    const idx = (maxGapEnd + step) % SECTORS;
    if (sectors[idx] > 0) {
      const pt = pointAt(idx);
      if (runLen === 0 || emptyRun >= (strict ? 1 : 2)) {
        if (runLen === 1 && runStartPoint) {
          cmds.push(`L${runStartPoint}`);
        }
        cmds.push(`M${pt}`);
        runStartPoint = pt;
        runLen = 1;
      } else {
        cmds.push(`L${pt}`);
        runLen++;
      }
      emptyRun = 0;
    } else {
      emptyRun++;
    }
  }
  if (runLen === 1 && runStartPoint) {
    cmds.push(`L${runStartPoint}`);
  }
  return cmds.join(' ');
}
