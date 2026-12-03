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

/** SVG path (`M…L…Z`) of the swept rim, centred on `(cx, cy)` with unit circle = `radius`. */
export function buildSectorPath(sectors: Float32Array, cx: number, cy: number, radius: number): string {
  const pts: string[] = [];
  for (let i = 0; i < SECTORS; i++) {
    const r = sectors[i];
    if (r <= 0) continue;
    const ang = ((i + 0.5) / SECTORS) * Math.PI * 2;
    const clampedR = Math.min(1.22, r);
    const px = cx + Math.cos(ang) * radius * clampedR;
    const py = cy + Math.sin(ang) * radius * clampedR;
    pts.push(`${pts.length === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
  }
  if (pts.length >= 24) pts.push('Z');
  return pts.join(' ');
}
