import { afterEach, describe, expect, it, vi } from 'vitest';
import { DualSenseControllerManager, createEmptyInput, attachControllerLifecycle } from '../index.js';
import { buildSectorPath, createCircularity, updateCircularity, createControllerTelemetry,
  StickDriftTracker, ButtonBounceTracker } from '../diagnostics/index.js';

function point(c: ReturnType<typeof createCircularity>, i: number, radius: number, ms?: number) {
  const a = (i + 0.5) * Math.PI / 36;
  updateCircularity(c, radius * Math.cos(a), radius * Math.sin(a), ms);
}

describe('measured perimeter', () => {
  it.each([1, -1])('scores the same closed trace from every starting sector (step %i)', step => {
    for (let start = 0; start < 72; start++) {
      const short = createCircularity();
      const inner = createCircularity();
      for (let j = 0; j < 72; j++) {
        const i = (start + step * j + 72) % 72;
        point(short, i, i < 40 ? 0.66 : 1, j * 10);
        point(inner, i, i === 0 ? 1 : 0.45, j * 10);
      }
      expect(short).toMatchObject({ measuredPct: 100, shortCount: 40, avgErrorPct: 18.89 });
      expect(inner).toMatchObject({ measuredPct: 1, shortCount: 0, avgErrorPct: null });
    }
  });

  it.each([[1, 0], [0.76, 3.33], [0.66, 4.72]])('keeps ten sectors of radius %f', (r, expected) => {
    for (const start of [0, 5, 20, 62, 69]) {
      const c = createCircularity();
      for (let i = 0; i < 72; i++) point(c, i, (i - start + 72) % 72 < 10 ? r : 1);
      expect(c.measuredPct).toBe(100);
      expect(c.avgErrorPct).toBe(expected);
      expect(c.shortCount).toBe(r < 0.72 ? 10 : 0);
      expect(c.maxUnderPct).toBeCloseTo((1 - r) * 100, 4);
      for (let i = 0; i < 72; i++) point(c, i, 1);
      expect(c.avgErrorPct).toBe(0);
    }
  });

  it('distinguishes missing, estimated, short and direct sectors, in either sample order', () => {
    for (const directFirst of [true, false]) {
      const c = createCircularity();
      const direct = () => { point(c, 9, 1); point(c, 10, 0.66); };
      if (directFirst) direct();
      for (let i = 0; i <= 72; i += 3) point(c, i, 1);
      if (!directFirst) {
        expect(c.measuredPct).toBe(33);
        expect(c.interpolatedCount).toBe(48);
        direct();
      }
      expect(c.sectors[10]).toBeCloseTo(0.66);
      expect(c.avgErrorPct).toBeCloseTo(34 / 72, 2);
    }
    const partial = createCircularity();
    for (let i = 0; i < 62; i++) point(partial, i, 1);
    expect(partial.measuredPct).toBe(86);
    expect(partial.avgErrorPct).toBeNull();
    const pause = createCircularity();
    point(pause, 1, 1, 10);
    point(pause, 4, 1, 120);
    expect(pause.interpolatedCount).toBe(0);
  });

  it('keeps a real missing sector open and ignores a small inner circle followed by a push', () => {
    const c = createCircularity();
    for (let i = 0; i < 72; i++) point(c, i, 0.45);
    point(c, 0, 1);
    expect(c.avgErrorPct).toBeNull();
    for (let i = 1; i < 71; i++) point(c, i, 1);
    expect(buildSectorPath(c.sectors, 0, 0, 10, true).endsWith('Z')).toBe(false);
  });

  it.each([30, 60, 125, 250])('matches an analytic ellipse after slow sweeps at %i Hz', hz => {
    const c = createCircularity();
    const radius = (theta: number) => 1 / Math.hypot(Math.cos(theta), Math.sin(theta) / 0.8);
    // Each angular bin peaks at the endpoint nearest the horizontal axis.
    const ideal = Array.from({ length: 72 }, (_, i) =>
      1 - Math.max(radius(i * Math.PI / 36), radius((i + 1) * Math.PI / 36)));
    for (let i = 0; i <= 4 * hz; i++) {
      const a = i * 2 * Math.PI / (4 * hz);
      updateCircularity(c, radius(a) * Math.cos(a), radius(a) * Math.sin(a), i * 1000 / hz);
    }
    expect(c.measuredPct).toBe(100);
    expect(Math.abs(c.avgErrorPct! - ideal.reduce((a,b) => a+b) * 100 / 72)).toBeLessThan(0.6);
  });
});

describe('diagnostic evidence', () => {
  it.each([60, 125, 144, 250, 500, 1000])('keeps the same low-noise offset across opposite releases at %i Hz', hz => {
    // A 60 ms return traverses the center between frames at some sample phases.
    const dt = 1000 / hz;
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      const tracker = new StickDriftTracker();
      const end = hz * 5;
      for (let i = 0; i <= end; i++) {
        const ms = i * dt;
        const progress = Math.max(0, Math.min(1, (ms - 2500 - phase * dt) / 60));
        const x = ms < 250 ? 1 : ms < 2000 ? 0.10 : -1 + 1.1 * progress;
        tracker.update(x + (i % 2 ? 0.002 : -0.002), 0, 0, 0, ms);
        if (i === hz * 1.5 || i === end) {
          expect(tracker.getSnapshot().left).toMatchObject({ settled: true, verdict: 'drift', signal: 'offset' });
        }
      }
    }
  });

  it('does not turn a single centered reading into permanent evidence of a new touch', () => {
    const t = new StickDriftTracker();
    for (let i = 0; i <= 64000; i += 10) {
      t.update(i < 300 ? -1 : i === 300 || i === 3000 ? 0 : 0.10, 0, 0, 0, i);
    }
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'drift', signal: 'offset', peakOffset: 0.10 });
  });

  it('keeps low-noise startup readings ordered at the exact threshold', () => {
    for (const x of [0.05, 0.079, 0.08, 0.12]) {
      const t = new StickDriftTracker();
      for (let i = 0; i <= 6000; i += 10) t.update(x, 0, 0, 0, i);
      expect(t.getSnapshot().left).toMatchObject({ verdict: x < 0.08 ? 'mild' : 'drift', signal: 'offset', peakOffset: x });
    }
  });

  it('separates a partial in-band return from a touch with an isolated outlier', () => {
    const t = new StickDriftTracker();
    for (let i = 0; i <= 6000; i += 10) {
      t.update(i < 1200 ? 0.005 : i < 1450 ? 0.18 : 0.1, 0,
        i < 1200 ? 0.005 : i === 1600 ? 0.18 : 0.1, 0, i);
    }
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'drift', signal: 'return', peakOffset: 0.1 });
    expect(t.getSnapshot().right).toMatchObject({ verdict: 'waiting', signal: 'held' });
  });

  it.each([0, 0.04, 0.055, 0.065, 0.16, -0.06])('keeps an isolated %f outlier during a light hold neutral', outlier => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 7000; ms += 10) {
      t.update(ms < 1200 ? 0 : ms === 2500 ? outlier : 0.1, 0, 0, 0, ms);
      if (ms >= 3000) expect(t.getSnapshot().left.verdict).toBe('waiting');
      if (ms === 4200) expect(t.getSnapshot().left.peakJitter).toBeCloseTo(Math.abs(outlier - 0.1));
    }
    expect(t.getSnapshot().left.signal).toBe('held');
  });

  it.each([60, 125, 250])('preserves raw outliers during a stationary return but resets on actual motion at %i Hz', hz => {
    const t = new StickDriftTracker();
    t.update(1, 0, 1, 0, -100);
    for (let i = 0; i <= 4 * hz; i++) {
      // Two 8-bit readings separated by five codes can straddle the
      // stationary tolerance even though both lie close to the true rest.
      const code = i === 0 ? 166 : i === 2 * hz || i === 3 * hz ? 171 : 168;
      t.update(code / 127.5 - 1, -0.08, i % 2 ? 0.32 : 0.37, 0, i * 1000 / hz);
    }
    const { left, right } = t.getSnapshot();
    expect(left.verdict).toBe('severe_stuck');
    expect(left.peakJitter).toBeCloseTo(3 / 127.5);
    expect(right.verdict).toBe('waiting');
    t.update(0.32, 0.8, 0, 0, 4010);
    expect(t.getSnapshot().left.verdict).toBe('waiting');
  });

  it('does not restart the entire interrupted return for one deviation beyond the anchor tolerance', () => {
    const t = new StickDriftTracker();
    t.update(1, 0, 1, 0, -10);
    for (let i = 0; i <= 3500; i += 10) {
      t.update(i === 3000 ? 0.36 : 0.32, 0, i >= 3000 ? 0.36 : 0.32, 0, i);
    }
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'severe_stuck', peakOffset: 0.36 });
    expect(t.getSnapshot().left.peakJitter).toBeCloseTo(0.04);
    expect(t.getSnapshot().right.verdict).toBe('waiting');
  });

  it.each([16, 32])('grades the same 4%% jitter on low and high holds with %i ms half-cycles', half => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 4800; ms += 8) {
      const up = Math.floor(ms / half) % 2;
      t.update(ms < 1200 ? 0 : up ? 0.07 : 0.03, 0, 0, ms < 1200 ? 0 : up ? 0.125 : 0.085, ms);
    }
    for (const side of Object.values(t.getSnapshot())) {
      expect(side.peakJitter).toBeCloseTo(0.04);
      expect(side).toMatchObject({ verdict: 'mild', signal: 'jitter' });
    }
  });

  it.each([[0.034, 'waiting'], [0.035, 'mild'], [0.059, 'mild'], [0.06, 'drift']] as const)(
    'uses peak-to-peak thresholds for %f jitter during an otherwise unconfirmed hold', (span, verdict) => {
      const t = new StickDriftTracker();
      for (let ms = 0; ms <= 4800; ms += 16) {
        t.update(ms < 1200 ? 0 : 0.085 + (ms % 32 ? span : 0), 0, 0, 0, ms);
      }
      expect(t.getSnapshot().left).toMatchObject({ verdict, signal: verdict === 'waiting' ? 'held' : 'jitter' });
    }
  );

  it('preserves a confirmed 18% to 10% return with or without 4% peak-to-peak jitter', () => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 5000; ms += 16) {
      const push = ms < 1200 ? 0 : 0.18;
      t.update(ms < 1600 ? push : 0.1, 0, ms < 1600 ? push : ms % 32 ? 0.08 : 0.12, 0, ms);
    }
    const { left, right } = t.getSnapshot();
    expect(left).toMatchObject({ verdict: 'drift', signal: 'return', peakJitter: 0 });
    expect(right).toMatchObject({ verdict: 'drift', signal: 'return' });
    expect(right.peakJitter).toBeCloseTo(0.04);
  });

  it.each([0.05, 0.059])('keeps the same return severity across phases of %f jitter straddling 8%%', span => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 5100; ms += 8) {
      const push = ms < 1200 ? 0 : 0.18;
      const noise = ms % 64 < 32 ? -span / 2 : span / 2;
      t.update(ms < 1600 ? push : 0.10 + noise, 0, ms < 1600 ? push : 0.06 + noise, 0, ms);
      if (ms >= 5000) {
        const { left, right } = t.getSnapshot();
        expect(left).toMatchObject({ verdict: 'drift', signal: 'return' });
        expect(right).toMatchObject({ verdict: 'mild', signal: 'return' });
      }
    }
  });

  it.each([60, 125, 250])('distinguishes a 200 ms center crossing from a 300 ms pause at %i Hz', hz => {
    const t = new StickDriftTracker();
    for (let i = 0; i <= hz * 8; i++) {
      const ms = i * 1000 / hz;
      const x = Math.max(-1, Math.min(0.1, (ms - 4000) * 0.0003));
      const centered = i % 2 ? 0.012 : -0.012;
      t.update(x, 0, ms < 4000 ? Math.min(0, x) : ms < 4300 ? centered : 0.1, 0, ms);
    }
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'drift', signal: 'offset' });
    expect(t.getSnapshot().right).toMatchObject({ verdict: 'waiting', signal: 'held' });
  });

  it.each([false, true])('remembers a 1%%/s rise across windows without accumulating symmetric noise (quantized %s)', quantized => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 15000; ms += 10) {
      const rise = Math.min(0.1, Math.max(0, ms - 1200) / 100000);
      const noise = ms % 20 ? 0.002 : -0.002;
      t.update(0, quantized ? Math.round(rise * 128) / 128 : rise, ms < 1200 ? noise : 0.1 + noise, 0, ms);
      if (ms === 7000) expect(t.getSnapshot().left).toMatchObject({ verdict: 'mild', signal: 'creep' });
    }
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'drift', signal: 'creep', peakJitter: 0 });
    expect(t.getSnapshot().right).toMatchObject({ verdict: 'waiting', signal: 'held' });
    for (let ms = 15010; ms <= 21000; ms += 10) t.update(ms < 17000 ? 0 : 0.1, 0, 0, 0, ms);
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'waiting', signal: 'held' });
  });

  it('preserves a gradual offset on a plateau without needing a mid-ramp snapshot and clears on recenter', () => {
    const t = new StickDriftTracker();
    for (let i = 0; i <= 6000; i += 10) t.update(Math.min(0.1, i / 25000), 0, 0, 0, i);
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'drift', signal: 'creep', peakJitter: 0 });
    for (let i = 6010; i <= 9000; i += 10) t.update(0, 0, 0, 0, i);
    expect(t.getSnapshot().left.verdict).toBe('normal');
    for (let i = 9010; i <= 13000; i += 10) t.update(0.1, 0, 0, 0, i);
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'waiting', signal: 'held' });
  });

  it.each([[0, 0.5], [0.1, 0]])('separates a new push (%f, %f) after 300 ms at center', (x, y) => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 5000; ms += 10) {
      t.update(ms <= 500 ? 1 : ms <= 800 ? 0 : x, ms <= 800 ? 0 : y, 0, 0, ms);
    }
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'waiting', signal: 'held' });
  });

  it('does not treat steering along a square gate or across axes as a stalled return', () => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 5000; ms += 10) {
      t.update(1, ms <= 500 ? 1 : 0, ms <= 500 ? 1 : 0, ms <= 500 ? 0 : 0.5, ms);
    }
    for (const result of Object.values(t.getSnapshot())) {
      expect(result).toMatchObject({ verdict: 'waiting', signal: 'held' });
    }
  });

  it.each([[50, false], [307, false], [308, true]])('honors an explicit %i ms press interval on interrupted holds', (limit, expected) => {
    const tracker = new ButtonBounceTracker({ pressIntervalMaxMs: limit });
    const keys = createEmptyInput().buttons;
    for (const ms of [0, 300, 308]) tracker.update({ ...keys, cross: ms !== 300 }, ms);
    expect(tracker.getBouncedButtons().includes('cross')).toBe(expected);
  });

  it('allows a caller to widen both timing limits on short pulses', () => {
    const tracker = new ButtonBounceTracker({ pressIntervalMaxMs: 80, releaseMaxMs: 70 });
    const keys = createEmptyInput().buttons;
    for (const ms of [0, 15, 75]) tracker.update({ ...keys, cross: ms !== 15 }, ms);
    expect(tracker.getBouncedButtons()).toEqual(['cross']);
  });

  it.each([0.1, 0.5, 1])('does not diagnose a sustained push at %f', value => {
    const tracker = new StickDriftTracker();
    for (let t = 0; t <= 6000; t += 10) tracker.update(t < 1200 ? 0 : value, 0, 0, 0, t);
    expect(tracker.getSnapshot().left).toMatchObject({ verdict: 'waiting', signal: 'held' });
    for (let t = 6010; t <= 7400; t += 10) tracker.update(0, 0, 0, 0, t);
    expect(tracker.getSnapshot().left.verdict).not.toBe('drift');
  });

  it('keeps the radial peak for an isolated outlier and detects slow creep independently', () => {
    const tracker = new StickDriftTracker();
    for (let t = 0; t <= 2700; t += 10) {
      tracker.update(t === 1500 ? 0.09 : 0, t === 1500 ? 0.12 : 0, t * 0.00005, 0, t);
    }
    const { left, right } = tracker.getSnapshot();
    expect(left.peakOffset).toBeCloseTo(0.15);
    expect(left.peakJitter).toBeCloseTo(0.12);
    expect(left.signal).toBe('transient');
    expect(right.signal).toBe('creep');
  });

  it('distinguishes an already displaced stick from a stalled return and measures its jitter', () => {
    const t = new StickDriftTracker();
    for (let ms = 0; ms <= 4000; ms += 10) t.update(0.32, 0, 0, 0, ms);
    expect(t.getSnapshot().left).toMatchObject({ verdict: 'waiting', signal: 'held' });
    t.update(1, 0, 0, 0, 4100);
    for (let ms = 4200; ms <= 8200; ms += 10) t.update(ms % 20 ? 0.31 : 0.33, 0, 0, 0, ms);
    const m = t.getSnapshot().left;
    expect(m.verdict).toBe('severe_stuck');
    expect(m.peakOffset).toBeCloseTo(0.33);
    expect(m.peakJitter).toBeCloseTo(0.02);
  });

  it.each([[5, 4, true], [14, 14, true], [280, 8, true], [30, 30, false], [50, 40, false]])(
    'distinguishes %i ms down and %i ms up', (down, gap, suspected) => {
      const b = new ButtonBounceTracker();
      const keys = createEmptyInput().buttons;
      b.update({ ...keys, cross: true }, 0);
      b.update(keys, down);
      b.update({ ...keys, cross: true }, down + gap);
      expect(b.getBouncedButtons().includes('cross')).toBe(suspected);
    });
});

describe('connection boundaries', () => {
  afterEach(() => vi.unstubAllGlobals());
  function pad(index: number, id = 'Xbox Wireless Controller') {
    return { id, index, mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  }
  it.each(['unplug', 'same model', 'different model'])('clears only the reused slot on %s', mode => {
    const pads = [pad(0), pad(1)];
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    const source = new DualSenseControllerManager();
    const t = createControllerTelemetry({ source });
    pads[0].axes[0] = 1;
    pads[0].buttons[6].value = 0.96;
    pads[0].buttons[0].pressed = true;
    pads[1].buttons[1].pressed = true;
    t.update(0);
    pads[0].buttons[0].pressed = false;
    t.sampleGamepads!(4);
    pads[0].buttons[0].pressed = true;
    t.sampleGamepads!(8);
    const a = t.getDiagnostics('gp-0');
    expect(a.bounce.getBouncedButtons()).toContain('cross');
    expect(a.triggers!.left.max).toBe(0.96);
    expect(a.circularity.left.maxMag).toBe(1);
    t.selectSlot('gp-1', 10);
    t.update(20);
    if (mode === 'unplug') {
      pads[0].connected = false;
      t.update(21);
    } else if (mode === 'same model') {
      const target = new EventTarget();
      vi.stubGlobal('window', target);
      const cleanup = attachControllerLifecycle(source);
      target.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: pads[0] }));
      cleanup();
    }
    pads[0] = pad(0, mode === 'different model' ? '54c-9cc-DualShock 4' : undefined);
    t.sampleGamepads!(23);
    t.update(25);
    const b = t.getDiagnostics('gp-0');
    expect(b).not.toBe(a);
    expect(b.bounce.getBouncedButtons()).toEqual([]);
    expect(b.triggers!.left.max).toBe(0);
    expect(b.circularity.left.maxMag).toBe(0);
    expect(b.tested.size).toBe(0);
    expect(b.drift.getSnapshot().left.settled).toBe(false);
    expect(t.getDiagnostics('gp-1').tested.has('circle')).toBe(true);
    t.dispose();
  });

  it('captures sub-frame presses without inventing standard controls for raw DirectInput', () => {
    const pads = [pad(0), pad(1)];
    pads[1].mapping = '';
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    const t = createControllerTelemetry({ source: new DualSenseControllerManager() });
    t.update(0);
    for (const p of pads) p.buttons[3].pressed = true;
    t.sampleGamepads!(4);
    for (const p of pads) p.buttons[3].pressed = false;
    t.update(17);
    expect(t.getDiagnostics('gp-0').tested.has('triangle')).toBe(true);
    expect(t.getDiagnostics('gp-1').tested.size).toBe(0);
    expect(t.getDiagnostics('gp-1').rawTested?.has(3)).toBe(true);
  });
});
