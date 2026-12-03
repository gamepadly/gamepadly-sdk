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
});
