/**
 * True 360° stick circularity measurement: the stick's outer travel is binned into 72 five-degree
 * sectors and the reported error is the mean radial deviation from the unit circle across every
 * sampled sector, never a single peak value. Feed it raw (0% deadzone) axes.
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
/** Samples below this radius are ignored (the stick is not at its outer rim). */
export const CIRCULARITY_MIN_RIM_MAGNITUDE = 0.72;
/** Minimum filled sectors before `avgErrorPct` is reported. */
export const CIRCULARITY_MIN_SECTORS = 12;

interface RimSample {
  ang: number;
  mag: number;
}

const lastRimSample = new WeakMap<CircularityStats, RimSample>();

export interface CircularityStats {
  /** Peak radius seen per sector (`0` = not yet swept). */
  sectors: Float32Array;
  /** Share of the 72 sectors swept so far (0..100). */
  coveragePct: number;
  /** Mean |r - 1| over swept sectors in percent, `null` until enough sectors are swept. */
  avgErrorPct: number | null;
  /** Largest radius seen anywhere (including inside the rim band). */
  maxMag: number;
}

export function createCircularity(): CircularityStats {
  return {
    sectors: new Float32Array(SECTORS),
    coveragePct: 0,
    avgErrorPct: null,
    maxMag: 0,
  };
}

export function updateCircularity(c: CircularityStats, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    lastRimSample.delete(c);
    return;
  }
  const prev = c.maxMag === 0 && c.coveragePct === 0 ? undefined : lastRimSample.get(c);
  const mag = Math.hypot(x, y);
  if (mag > c.maxMag) c.maxMag = mag;
  if (mag < CIRCULARITY_MIN_RIM_MAGNITUDE) {
    lastRimSample.delete(c);
    return;
  }

  let ang = Math.atan2(y, x);
  if (ang < 0) ang += TWO_PI;
  if (ang >= TWO_PI) ang = 0;

  let dirty = false;
  const idx = Math.min(SECTORS - 1, Math.floor(ang / SECTOR_SIZE));
  if (mag > c.sectors[idx]) {
    c.sectors[idx] = mag;
    dirty = true;
  }

  // Polar-interpolate strictly intermediate sectors when two consecutive rim samples move
  // continuously along the outer gate. Preserves 0.0% error on a true circle while eliminating
  // 60 Hz Gamepad API sector skips and transient entry-radius dents.
  if (prev) {
    let dAng = ang - prev.ang;
    if (dAng > Math.PI) dAng -= TWO_PI;
    else if (dAng < -Math.PI) dAng += TWO_PI;
    const absDelta = Math.abs(dAng);
    if (absDelta > 0 && absDelta <= MAX_SWEEP_STEP_RAD) {
      const uIdx0 = Math.floor(prev.ang / SECTOR_SIZE);
      const uIdx1 = Math.floor((prev.ang + dAng) / SECTOR_SIZE);
      const stepCount = Math.abs(uIdx1 - uIdx0);
      if (stepCount > 1) {
        const dir = uIdx1 > uIdx0 ? 1 : -1;
        for (let s = 1; s < stepCount; s++) {
          const uIdx = uIdx0 + dir * s;
          const midAng = (uIdx + 0.5) * SECTOR_SIZE;
          const t = (midAng - prev.ang) / dAng;
          if (t <= 0 || t >= 1) continue;
          const interpMag = prev.mag + (mag - prev.mag) * t;
          const wrapIdx = ((uIdx % SECTORS) + SECTORS) % SECTORS;
          if (interpMag > c.sectors[wrapIdx]) {
            c.sectors[wrapIdx] = interpMag;
            dirty = true;
          }
        }
      }
    }
  }

  lastRimSample.set(c, { ang, mag });

  if (dirty) {
    let filled = 0;
    let errSum = 0;
    for (let i = 0; i < SECTORS; i++) {
      if (c.sectors[i] > 0) {
        filled++;
        errSum += Math.abs(c.sectors[i] - 1.0);
      }
    }
    c.coveragePct = Math.round((filled / SECTORS) * 100);
    c.avgErrorPct = filled >= CIRCULARITY_MIN_SECTORS ? Number(((errSum / filled) * 100).toFixed(1)) : null;
  }
}

/**
 * SVG path (`M…L…`) of the swept rim, centred on `(cx, cy)` with unit circle = `radius`.
 * Draws separate continuous arcs across unsampled gaps instead of misleading chord lines, and only
 * closes the loop (`Z`) once the full 360° perimeter has been swept (at most 2-sector tiny gaps).
 */
export function buildSectorPath(sectors: Float32Array, cx: number, cy: number, radius: number): string {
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
  if (filled >= 24 && maxGap <= 2) {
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
      if (runLen === 0 || emptyRun >= 2) {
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
