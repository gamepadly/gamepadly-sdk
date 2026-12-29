import { describe, expect, it } from 'vitest';
import {
  CIRCULARITY_SECTORS as SECTORS,
  buildSectorPath,
  createCircularity,
  updateCircularity,
} from '../diagnostics/index.js';

function sweep(radiusAt: (angle: number) => number, steps = 720) {
  const c = createCircularity();
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = radiusAt(a);
    updateCircularity(c, Math.cos(a) * r, Math.sin(a) * r);
  }
  return c;
}

describe('360° circularity measurement', () => {
  function runTrajectory(samples: [number, number][], repeats = 1) {
    const c = createCircularity();
    let now = 0;
    for (const [sector, radius] of samples) {
      const a = (sector + 0.5) * Math.PI / 36;
      for (let n = 0; n < repeats; n++) {
        updateCircularity(c, radius * Math.cos(a), radius * Math.sin(a), now += 4);
      }
    }
    return c;
  }

  it.each([1, -1])('keeps launch and release out of fast rim sweeps (direction %i)', dir => {
    for (const offset of [0, 14, 50, 63, 71]) {
      const orbit = Array.from({ length: 25 }, (_, j): [number, number] => [offset + dir * j * 3, 1]);
      const stroke: [number, number][] = [
        [offset, 0], [offset - dir * 2, 0.24], [offset - dir, 0.48], ...orbit,
        [offset + dir, 0.59], [offset + dir * 2, 0.55], [offset, 0],
      ];
      for (const samples of [stroke, [...orbit, ...stroke], [...stroke, ...orbit]]) {
        const c = runTrajectory(samples, 4);
        expect(c).toMatchObject({ avgErrorPct: 0, coveragePct: 100, measuredPct: 33,
          shortCount: 0, interpolatedCount: 48, maxUnderPct: 0 });
        expect([...c.sectors].every(r => r === 1)).toBe(true);
      }
    }
  });

  it('does not add a partial push, a release or a paused inner arc to an unfinished rim', () => {
    for (const end of [[0, 0], [0, NaN], [25, 1]] as [number, number][]) {
      const c = runTrajectory([[0, 0], [1, 0.38], [2, 0.61], [3, 1], [6, 1], [7, 0.55], [8, 0.24], end]);
      for (const i of [1, 2, 7, 8]) expect(c.sectors[i]).toBe(0);
      expect(c.avgErrorPct).toBeNull();
    }
  });

  it.each([1, -1])('keeps true low samples and connects their continuous short arc (direction %i)', dir => {
    const points = Array.from({ length: 25 }, (_, i): [number, number] =>
      [dir * (i - 2) * 3, i >= 1 && i <= 3 ? 0.66 : 1]);
    const c = runTrajectory([[0, 0], ...points, [0, 0]], 3);
    expect(c).toMatchObject({ coveragePct: 100, measuredPct: 33, shortCount: 3, interpolatedCount: 48 });
    // Two 3-sector linear transitions, plus six constant intervals at 0.66.
    expect(c.avgErrorPct).toBeCloseTo(100 * 0.34 * 9 / 72, 2);
    expect(c.sectors[0]).toBeCloseTo(0.66);
    const path = buildSectorPath(c.sectors, 80, 80, 58, true);
    expect(path.match(/M/g)).toHaveLength(1);
    expect(path.endsWith('Z')).toBe(true);
  });

  it('keeps a deep, single-sector notch between two outer samples', () => {
    const c = runTrajectory([[0, 0], [70, 1], [71, 0.24], [0, 1], [1, 1], [0, 0]]);
    expect(c.shortCount).toBe(1);
    expect(c.sectors[71]).toBeCloseTo(0.24);
    expect(c.maxUnderPct).toBeCloseTo(76);
  });

  it('does not fill the last missing direction with travel from or to rest', () => {
    const arc = Array.from({ length: 71 }, (_, i): [number, number] => [i, 1]);
    for (const samples of [
      [[0, 0], [71, 0.24], ...arc, [0, 0]],
      [[0, 0], ...arc, [71, 0.24], [0, 0]],
    ] as [number, number][][]) {
      const c = runTrajectory(samples, 3);
      expect(c.sectors[71]).toBe(0);
      expect(c.avgErrorPct).toBeNull();
      expect(buildSectorPath(c.sectors, 80, 80, 58, true).endsWith('Z')).toBe(false);
    }
  });

  it('retains a sustained short arc even when the first observed motion started at rest', () => {
    const orbit = Array.from({ length: 72 }, (_, i): [number, number] => [i, i < 10 ? 0.66 : 1]);
    for (const lap of [orbit, [...orbit].reverse()]) {
      const c = runTrajectory([[0, 0], ...lap, [0, 0]]);
      expect(c).toMatchObject({ avgErrorPct: 4.72, shortCount: 10, measuredPct: 100 });
    }
  });

  it('drops a tentative isolated dip when subsequent samples establish a release', () => {
    const orbit = Array.from({ length: 25 }, (_, i): [number, number] => [i * 3, 1]);
    const c = runTrajectory([...orbit, [9, 1], [10, 0.66], [11, 0.4], [0, 0]]);
    expect(c.avgErrorPct).toBe(0);
    expect(c.shortCount).toBe(0);
  });

  it('uses the returning rim peak for interpolation when a low sample lands in its sector', () => {
    const c = runTrajectory([[0, 0], [0, 1], [1, 0.66], [3, 0.25], [3, 1]]);
    expect(c.sectors[1]).toBeCloseTo(0.66);
    expect(c.sectors[2]).toBeCloseTo(0.83);
    expect(c.sectors[3]).toBe(1);
  });

  it('reports ~0% error and full coverage for a perfect circle', () => {
    const c = sweep(() => 1);
    expect(c.coveragePct).toBe(100);
    expect(c.avgErrorPct).not.toBeNull();
    expect(c.avgErrorPct!).toBeLessThan(0.1);
  });

  it('reports the mean (not peak) radial error across all sectors', () => {
    // Overshoot of +10% in a quarter of the sweep only: mean error ≈ 2.5%, peak would be 10%.
    const c = sweep((a) => (a < Math.PI / 2 ? 1.1 : 1));
    expect(c.avgErrorPct!).toBeGreaterThan(2);
    expect(c.avgErrorPct!).toBeLessThan(3.5);
  });

  it('measures a square-gate stick as clearly non-circular', () => {
    const square = (a: number) => 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    expect(sweep(square).avgErrorPct!).toBeGreaterThan(10);
  });

  it('does not score an isolated inner sample or a partial 12-sector arc', () => {
    const c = createCircularity();
    updateCircularity(c, 0.5, 0);
    expect(c.coveragePct).toBe(0);
    for (let i = 0; i < 11; i++) {
      const a = ((i + 0.5) / SECTORS) * Math.PI * 2;
      updateCircularity(c, Math.cos(a), Math.sin(a));
    }
    expect(c.avgErrorPct).toBeNull();
    const a = (11.5 / SECTORS) * Math.PI * 2;
    updateCircularity(c, Math.cos(a), Math.sin(a));
    expect(c.avgErrorPct).toBeNull();
  });

  it('builds a closed SVG path once enough sectors are sampled', () => {
    expect(buildSectorPath(createCircularity().sectors, 80, 80, 58)).toBe('');
    const path = buildSectorPath(sweep(() => 1).sectors, 80, 80, 58);
    expect(path.startsWith('M')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
  });

  it('splits non-contiguous swept arcs into separate subpaths without false chords and merges wrap-around across 0 deg', () => {
    const c = createCircularity();
    // Sweep two opposite quadrants only (sectors 0..10 and 36..46)
    for (const range of [
      [0, 10],
      [36, 46],
    ] as const) {
      for (let i = range[0]; i <= range[1]; i++) {
        const a = ((i + 0.5) / SECTORS) * Math.PI * 2;
        updateCircularity(c, Math.cos(a), Math.sin(a));
      }
    }
    const splitPath = buildSectorPath(c.sectors, 80, 80, 58);
    expect(splitPath.endsWith('Z')).toBe(false);
    expect(splitPath.match(/M/g)).toHaveLength(2);

    // Wrap-around single arc across sector 71 -> 0 (sectors 68..71 and 0..4) merges into 1 subpath
    const wrap = createCircularity();
    for (const i of [68, 69, 70, 71, 0, 1, 2, 3, 4]) {
      const a = ((i + 0.5) / SECTORS) * Math.PI * 2;
      updateCircularity(wrap, Math.cos(a), Math.sin(a));
    }
    const wrapPath = buildSectorPath(wrap.sectors, 80, 80, 58);
    expect(wrapPath.endsWith('Z')).toBe(false);
    expect(wrapPath.match(/M/g)).toHaveLength(1);

    // 4-sector (20 deg) contiguous gap straddling 71 -> 0 ([70, 71, 0, 1]) MUST NOT falsely close with Z
    const gapAtZero = createCircularity();
    for (let i = 2; i <= 69; i++) {
      const a = ((i + 0.5) / SECTORS) * Math.PI * 2;
      updateCircularity(gapAtZero, Math.cos(a), Math.sin(a));
    }
    const gapPath = buildSectorPath(gapAtZero.sectors, 80, 80, 58);
    expect(gapPath.endsWith('Z')).toBe(false);
    expect(gapPath.match(/M/g)).toHaveLength(1);

    // Isolated single-sector hit emits M x,y L x,y so round linecaps draw a visible point
    const single = createCircularity();
    const a10 = ((10 + 0.5) / SECTORS) * Math.PI * 2;
    updateCircularity(single, Math.cos(a10), Math.sin(a10));
    const dotPath = buildSectorPath(single.sectors, 80, 80, 58);
    expect(dotPath).toMatch(/^M[\d.]+,[\d.]+ L[\d.]+,[\d.]+$/);
  });

  it('polar-interpolates fast 60 Hz continuous rim sweeps across skipped sectors without distorting circularity', () => {
    // Realistic fast 60 Hz Gamepad API spin: 2.5 rev/s = 15° (3 sectors) per frame, 1 full lap (25 frames).
    const c = createCircularity();
    for (let f = 0; f <= 24; f++) {
      const a = (f / 24) * Math.PI * 2;
      updateCircularity(c, Math.cos(a), Math.sin(a));
    }
    expect(c.coveragePct).toBe(100);
    expect(c.avgErrorPct).toBe(0);
    const path = buildSectorPath(c.sectors, 80, 80, 58);
    expect(path.endsWith('Z')).toBe(true);
    expect(path.match(/M/g)).toHaveLength(1);

    // Counter-clockwise fast spin crossing the 0°/360° seam also reaches 100% cleanly
    const ccw = createCircularity();
    for (let f = 0; f <= 20; f++) {
      const a = -(f / 20) * Math.PI * 2;
      updateCircularity(ccw, Math.cos(a), Math.sin(a));
    }
    expect(ccw.coveragePct).toBe(100);
    expect(ccw.avgErrorPct).toBe(0);
  });

  it('only replaces a measured entry dip when that sector is actually revisited', () => {
    const c = createCircularity();
    // Stick enters rim at 180° (sector 36) at r=0.78 on its way outward, then sweeps at r=1.0 every 15°
    updateCircularity(c, -0.78, 0.01);
    for (let f = 0; f <= 25; f++) {
      const a = Math.PI + (f / 24) * Math.PI * 2;
      updateCircularity(c, Math.cos(a), Math.sin(a));
    }
    expect(c.coveragePct).toBe(100);
    expect(c.sectors[35]).toBeCloseTo(0.78, 2);
    expect(c.avgErrorPct).toBeCloseTo(100 * 0.22 / 72, 2);
    updateCircularity(c, -1, 0.01);
    expect(c.avgErrorPct).toBe(0);
    expect(c.sectors[36]).toBeCloseTo(1.0, 2);
  });

  it('never interpolates after returning to center or across large angular jumps (>= 45°)', () => {
    // Push right, return to center, push 20° clockwise: must NOT bridge the gap
    const released = createCircularity();
    updateCircularity(released, 1, 0);
    updateCircularity(released, 0, 0);
    const a20 = (20 * Math.PI) / 180;
    updateCircularity(released, Math.cos(a20), Math.sin(a20));
    expect(released.sectors[0]).toBeGreaterThan(0.99);
    expect(released.sectors[1]).toBe(0);
    expect(released.sectors[2]).toBe(0);
    expect(released.sectors[4]).toBeGreaterThan(0.99);

    // 8-point compass poke (45° jumps): must NOT falsely interpolate intermediate sectors
    const compass = createCircularity();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      updateCircularity(compass, Math.cos(a), Math.sin(a));
    }
    let filledCount = 0;
    for (let i = 0; i < SECTORS; i++) if (compass.sectors[i] > 0) filledCount++;
    expect(filledCount).toBe(8);
  });

  it('bridges 1-sector frame skips in open arcs and closes sparse 360° loops with maxGap <= 2', () => {
    // Open partial arc with a single missed sector in the middle stays one unbroken subpath
    const partial = new Float32Array(SECTORS);
    for (let i = 0; i <= 20; i++) {
      if (i !== 10) partial[i] = 1;
    }
    const partialPath = buildSectorPath(partial, 80, 80, 58);
    expect(partialPath.endsWith('Z')).toBe(false);
    expect(partialPath.match(/M/g)).toHaveLength(1);

    // 2-sector gap in a partial sweep still splits cleanly into 2 arcs
    const split2 = new Float32Array(SECTORS);
    for (let i = 0; i <= 10; i++) split2[i] = 1;
    for (let i = 13; i <= 22; i++) split2[i] = 1;
    const split2Path = buildSectorPath(split2, 80, 80, 58);
    expect(split2Path.endsWith('Z')).toBe(false);
    expect(split2Path.match(/M/g)).toHaveLength(2);

    // Full 360° raw sweep with alternating 1-sector skips (36/72 sectors, maxGap = 1) closes smoothly
    const sparseLoop = new Float32Array(SECTORS);
    for (let i = 0; i < SECTORS; i += 2) sparseLoop[i] = 1;
    const sparsePath = buildSectorPath(sparseLoop, 80, 80, 58);
    expect(sparsePath.endsWith('Z')).toBe(true);
    expect(sparsePath.match(/M/g)).toHaveLength(1);
  });
});
