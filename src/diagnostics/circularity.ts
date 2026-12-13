/**
 * True 360° stick circularity measurement: the stick's outer travel is binned into 72 five-degree
 * sectors and the reported error is the mean radial deviation from the unit circle across every
 * sampled sector, never a single peak value. Feed it raw (0% deadzone) axes.
 */
/** 5-degree angular sectors for true 360-degree circularity measurement. */
export const CIRCULARITY_SECTORS = 72;
const SECTORS = CIRCULARITY_SECTORS;
/** Samples below this radius are ignored (the stick is not at its outer rim). */
export const CIRCULARITY_MIN_RIM_MAGNITUDE = 0.72;
/** Minimum filled sectors before `avgErrorPct` is reported. */
export const CIRCULARITY_MIN_SECTORS = 12;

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
  const mag = Math.hypot(x, y);
  if (mag > c.maxMag) c.maxMag = mag;
  if (mag < CIRCULARITY_MIN_RIM_MAGNITUDE) return;
  let ang = Math.atan2(y, x);
  if (ang < 0) ang += Math.PI * 2;
  const idx = Math.min(SECTORS - 1, Math.floor((ang / (Math.PI * 2)) * SECTORS));
  if (mag > c.sectors[idx]) {
    c.sectors[idx] = mag;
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
    const ang = ((idx + 0.5) / SECTORS) * Math.PI * 2;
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

  // Start at a filled sector so a contiguous gap straddling 71 -> 0 is never split across the loop boundary
  let maxGap = 0;
  let curGap = 0;
  for (let step = 0; step < SECTORS; step++) {
    const idx = (firstFilled + step) % SECTORS;
    if (sectors[idx] <= 0) {
      curGap++;
      if (curGap > maxGap) maxGap = curGap;
    } else {
      curGap = 0;
    }
  }

  if (filled >= SECTORS - 6 && maxGap <= 2) {
    const pts: string[] = [];
    for (let i = 0; i < SECTORS; i++) {
      if (sectors[i] <= 0) continue;
      pts.push(`${pts.length === 0 ? 'M' : 'L'}${pointAt(i)}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }

  // Start immediately after an empty sector so an arc spanning sector 71 -> 0 stays unbroken.
  // Isolated single-sector runs emit a zero-length L segment so round linecaps render a visible dot.
  const cmds: string[] = [];
  let runStartPoint: string | null = null;
  let runLen = 0;
  for (let step = 1; step <= SECTORS; step++) {
    const idx = (firstEmpty + step) % SECTORS;
    if (sectors[idx] > 0) {
      const pt = pointAt(idx);
      if (runLen === 0) {
        cmds.push(`M${pt}`);
        runStartPoint = pt;
      } else {
        cmds.push(`L${pt}`);
      }
      runLen++;
    } else {
      if (runLen === 1 && runStartPoint) {
        cmds.push(`L${runStartPoint}`);
      }
      runLen = 0;
      runStartPoint = null;
    }
  }
  if (runLen === 1 && runStartPoint) {
    cmds.push(`L${runStartPoint}`);
  }
  return cmds.join(' ');
}
