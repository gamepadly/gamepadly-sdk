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

  it('ignores samples inside the stick travel (< 0.72) and needs 12 sectors before reporting', () => {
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
    expect(c.avgErrorPct).not.toBeNull();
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
});
