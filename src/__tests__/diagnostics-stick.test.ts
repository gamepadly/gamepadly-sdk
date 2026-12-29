import { describe, expect, it } from 'vitest';
import { createEmptyInput } from '../index.js';
import { ButtonBounceTracker, StickDriftTracker } from '../diagnostics/index.js';

describe('ButtonBounceTracker', () => {
  it('flags micro-switch contact bounce within 35ms release / 65ms press interval, ignores fast human taps, and clears isolated glitches after clean presses', () => {
    const tracker = new ButtonBounceTracker();
    const base = createEmptyInput().buttons;

    // Normal human double-tap (160ms apart) and fast double-tap (45ms release, 80ms interval) -> NOT flagged
    tracker.update({ ...base, r1: true }, 100);
    tracker.update({ ...base, r1: false }, 180);
    tracker.update({ ...base, r1: true }, 260);
    tracker.update({ ...base, r1: false }, 340);
    tracker.update({ ...base, cross: true }, 400);
    tracker.update({ ...base, cross: false }, 435);
    tracker.update({ ...base, cross: true }, 480);
    tracker.update({ ...base, cross: false }, 540);
    expect(tracker.getBouncedButtons()).toEqual([]);

    // Isolated micro-switch glitch (25ms drop, re-fires 45ms after initial press) -> FLAGGED initially
    tracker.update({ ...base, l1: true }, 600);
    tracker.update({ ...base, l1: false }, 620);
    tracker.update({ ...base, l1: true }, 645);
    tracker.update({ ...base, l1: false }, 720);
    expect(tracker.getBouncedButtons()).toEqual(['l1']);

    // 3 consecutive clean presses clear a single isolated accidental slip
    for (let i = 0; i < 3; i++) {
      const t = 900 + i * 250;
      tracker.update({ ...base, l1: true }, t);
      tracker.update({ ...base, l1: false }, t + 100);
    }
    expect(tracker.getBouncedButtons()).toEqual([]);

    // Repeated faulty switch chatter (2+ bounces) stays flagged even after subsequent clean presses
    tracker.update({ ...base, r1: true }, 2000);
    tracker.update({ ...base, r1: false }, 2015);
    tracker.update({ ...base, r1: true }, 2030);
    tracker.update({ ...base, r1: false }, 2120);
    tracker.update({ ...base, r1: true }, 2300);
    tracker.update({ ...base, r1: false }, 2315);
    tracker.update({ ...base, r1: true }, 2332);
    tracker.update({ ...base, r1: false }, 2420);
    for (let i = 0; i < 4; i++) {
      const t = 2700 + i * 250;
      tracker.update({ ...base, r1: true }, t);
      tracker.update({ ...base, r1: false }, t + 100);
    }
    expect(tracker.getBouncedButtons()).toEqual(['r1']);

    tracker.reset();
    expect(tracker.getBouncedButtons()).toEqual([]);
  });
});

describe('StickDriftTracker', () => {
  it('ignores active pushes and rebound transients, then classifies healthy, mild, and drifting sticks accurately', () => {
    const tracker = new StickDriftTracker();

    // Active circularity push followed by quick spring rebound through 0.18 -> not settled yet
    tracker.update(0.95, 0.1, 0.01, -0.01, 0);
    tracker.update(0.18, 0.02, 0.01, -0.01, 50);
    tracker.update(0.012, -0.008, 0.01, -0.01, 150);
    expect(tracker.getSnapshot().left.settled).toBe(false);

    // Past settleMs (350ms), samples enter the exit-guard queue but do not commit yet
    tracker.update(0.012, -0.008, 0.045, 0.0, 520);
    expect(tracker.getSnapshot().left.settled).toBe(false);

    // Past settleMs (350ms) + exitGuardMs (550ms) -> captures true resting offset without rebound spike (0.18)
    tracker.update(0.012, -0.008, 0.045, 0.0, 1100);
    const healthy = tracker.getSnapshot();
    expect(healthy.left.settled).toBe(true);
    expect(healthy.left.peakOffset).toBeLessThan(0.03);
    expect(healthy.left.verdict).toBe('normal');
    expect(healthy.right.settled).toBe(true);
    expect(healthy.right.verdict).toBe('mild');

    // A single spike is still reflected in both peaks, without diagnosing sustained drift.
    tracker.update(0.012, -0.008, 0.11, 0.0, 1150);
    tracker.update(0.012, -0.008, 0.045, 0.0, 1750);
    const drifting = tracker.getSnapshot();
    expect(drifting.right.peakOffset).toBeGreaterThanOrEqual(0.08);
    expect(drifting.right.peakJitter).toBeGreaterThanOrEqual(0.06);
    expect(drifting.right.verdict).toBe('waiting');
    expect(drifting.right.signal).toBe('transient');

    tracker.reset();
    expect(tracker.getSnapshot().left.settled).toBe(false);
    expect(tracker.getSnapshot().right.verdict).toBe('waiting');
  });

  it('discards slow push ramp-ups and gentle thumb-guided releases during a 360° circularity sweep', () => {
    const tracker = new StickDriftTracker();

    // Realistic healthy resting coordinates (e.g. DualSense ~2.8% left, ~1.1% right)
    tracker.update(-0.0234, 0.0157, 0.0079, -0.0078, 0);
    tracker.update(-0.0234, 0.0157, 0.0079, -0.0078, 360);
    tracker.update(-0.0234, 0.0157, 0.0079, -0.0078, 950);

    const beforeSweep = tracker.getSnapshot();
    expect(beforeSweep.left.verdict).toBe('normal');
    expect(beforeSweep.right.verdict).toBe('normal');

    // Slow thumb ramp-up over 460ms through 0.035..0.211 before crossing restMaxMagnitude (0.22)
    tracker.update(0.035, 0.0, 0.05, 0.0, 1000);
    tracker.update(0.09, 0.01, 0.11, 0.02, 1150);
    tracker.update(0.16, 0.02, 0.18, 0.03, 1300);
    tracker.update(0.211, 0.0, 0.206, 0.0, 1460);
    // Crosses >= 0.22 and completes a 360° rim sweep
    tracker.update(0.32, 0.0, 0.35, 0.0, 1500);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      tracker.update(Math.cos(a), Math.sin(a), Math.cos(a), Math.sin(a), 1560 + i * 30);
    }

    // Ramp-up frames must never pollute peakOffset or peakJitter
    const duringSweep = tracker.getSnapshot();
    expect(duringSweep.left.verdict).toBe('normal');
    expect(duringSweep.left.peakOffset).toBeLessThan(0.03);
    expect(duringSweep.left.peakJitter).toBe(0);
    expect(duringSweep.right.verdict).toBe('normal');
    expect(duringSweep.right.peakOffset).toBeLessThan(0.03);
    expect(duringSweep.right.peakJitter).toBe(0);

    // Gentle thumb-guided release taking 600ms to walk down from 0.21 -> 0.055 -> 0.015
    tracker.update(0.21, 0.0, 0.19, 0.01, 2100);
    tracker.update(0.15, 0.0, 0.13, 0.01, 2250);
    tracker.update(0.1, 0.0, 0.08, 0.0, 2400);
    tracker.update(0.055, 0.0, 0.04, 0.0, 2550);
    tracker.update(0.0079, -0.0156, 0.0079, -0.0078, 2700);
    tracker.update(0.0079, -0.0156, 0.0079, -0.0078, 3100);
    tracker.update(0.0079, -0.0156, 0.0079, -0.0078, 3700);

    const afterSweep = tracker.getSnapshot();
    expect(afterSweep.left.verdict).toBe('normal');
    expect(afterSweep.left.peakOffset).toBeLessThan(0.03);
    expect(afterSweep.left.peakJitter).toBe(0);
    expect(afterSweep.right.verdict).toBe('normal');
    expect(afterSweep.right.peakOffset).toBeLessThan(0.03);
    expect(afterSweep.right.peakJitter).toBe(0);
  });

  it('tolerates normal 8-bit DualSense ±2 LSB center play and isolates grip shifts separated by > jitterWindowMs', () => {
    const tracker = new StickDriftTracker();

    // Right stick shifts between -2 LSB (-0.0156) and +2 LSB (+0.0157): peakOffset = 2.2%, span = 3.14%
    tracker.update(-0.0156, 0.0157, -0.0156, 0.0157, 0);
    tracker.update(-0.0156, 0.0157, -0.0156, 0.0157, 360);
    tracker.update(0.0157, -0.0156, 0.0157, -0.0156, 950);
    tracker.update(0.0157, -0.0156, 0.0157, -0.0156, 1550);

    const playSnap = tracker.getSnapshot();
    expect(playSnap.right.peakOffset).toBeLessThan(0.03);
    expect(playSnap.right.verdict).toBe('normal');

    // Left stick: slow shift 2 seconds later across calm positions should not combine into sliding-window jitter
    const sliding = new StickDriftTracker();
    sliding.update(-0.02, 0.0, 0.0, 0.0, 0);
    sliding.update(-0.02, 0.0, 0.0, 0.0, 360);
    sliding.update(-0.02, 0.0, 0.0, 0.0, 950);
    // 2 seconds later (outside 1000ms jitterWindowMs), rests calmly at +0.025
    sliding.update(0.025, 0.0, 0.0, 0.0, 3000);
    sliding.update(0.025, 0.0, 0.0, 0.0, 3600);
    expect(sliding.getSnapshot().left.peakJitter).toBe(0);
    expect(sliding.getSnapshot().left.verdict).toBe('normal');
  });

  it('still catches post-sweep stuck offset, post-release oscillation, and intermittent in-band wiper spikes', () => {
    const tracker = new StickDriftTracker();

    // Healthy before sweep
    tracker.update(0.0, 0.0, 0.0, 0.0, 0);
    tracker.update(0.0, 0.0, 0.0, 0.0, 360);
    tracker.update(0.0, 0.0, 0.0, 0.0, 950);
    expect(tracker.getSnapshot().left.verdict).toBe('normal');
    expect(tracker.getSnapshot().right.verdict).toBe('normal');

    // Left stick sweeps out and gets stuck off-center at 0.095 after release; right stick stays centered then glitches to 0.12
    tracker.update(0.9, 0.0, 0.0, 0.0, 1000);
    tracker.update(0.095, 0.0, 0.12, 0.0, 1100);
    tracker.update(0.095, 0.0, 0.0, 0.0, 1150);
    tracker.update(0.095, 0.0, 0.0, 0.0, 1500);
    tracker.update(0.095, 0.0, 0.0, 0.0, 2100);

    const snap = tracker.getSnapshot();
    expect(snap.left.verdict).toBe('drift');
    expect(snap.left.peakOffset).toBeCloseTo(0.095, 4);
    expect(snap.right.verdict).toBe('waiting');
    expect(snap.right.signal).toBe('transient');
    expect(snap.right.peakOffset).toBeCloseTo(0.12, 4);
    expect(snap.right.peakJitter).toBeCloseTo(0.12, 4);

    // Rapid post-release oscillation (0.01 <-> 0.075) must not starve settle detection
    const osc = new StickDriftTracker();
    osc.update(0.95, 0.0, 0.0, 0.0, 0);
    for (let t = 50; t <= 1600; t += 50) {
      const x = (t / 50) % 2 === 0 ? 0.075 : 0.005;
      osc.update(x, 0.0, 0.0, 0.0, t);
    }
    const oscSnap = osc.getSnapshot();
    expect(oscSnap.left.settled).toBe(true);
    expect(oscSnap.left.peakJitter).toBeGreaterThanOrEqual(0.06);
    expect(oscSnap.left.verdict).toBe('drift');
  });

  it('supports exitGuardMs: 0 for callers that want immediate commits after settleMs', () => {
    const tracker = new StickDriftTracker({ exitGuardMs: 0 });
    tracker.update(0.01, 0.0, 0.0, 0.0, 0);
    tracker.update(0.01, 0.0, 0.0, 0.0, 360);
    const snap = tracker.getSnapshot();
    expect(snap.left.settled).toBe(true);
    expect(snap.left.verdict).toBe('normal');
  });

  it('classifies a stick pinned outside the rest band (>= 0.22) as severe_stuck without confusing active sweeps, and clears on real re-center', () => {
    const tracker = new StickDriftTracker();

    // Active circularity sweep moving continuously around rim -> stays waiting (NOT severe_stuck)
    for (let t = 0; t <= 4200; t += 100) {
      const a = (t / 600) * Math.PI * 2;
      tracker.update(Math.cos(a), Math.sin(a), 0, 0, t);
    }
    expect(tracker.getSnapshot().left.verdict).toBe('waiting');

    // Broken potentiometer pinned steadily around (0.48, -0.04) for >= 3500ms -> severe_stuck
    const broken = new StickDriftTracker();
    broken.update(1, 0, 0, 0, -100);
    for (let t = 0; t <= 3600; t += 200) {
      const noise = ((t / 200) % 2) * 0.005;
      broken.update(0.48 + noise, -0.04, 0.005, 0.004, t);
    }
    const stuckSnap = broken.getSnapshot();
    expect(stuckSnap.left.settled).toBe(true);
    expect(stuckSnap.left.verdict).toBe('severe_stuck');
    expect(stuckSnap.left.peakOffset).toBeGreaterThanOrEqual(0.48);
    expect(stuckSnap.right.verdict).toBe('normal');

    // Small anchor creep within <= 0.12 preserves severe_stuck and NEVER shrinks peakOffset downwards
    broken.update(0.43, -0.02, 0.005, 0.004, 3650);
    expect(broken.getSnapshot().left.verdict).toBe('severe_stuck');
    expect(broken.getSnapshot().left.peakOffset).toBeGreaterThanOrEqual(0.48);

    // Deliberate large steering across the rim (> 0.12 displacement) clears severe_stuck
    broken.update(0.0, 0.9, 0.005, 0.004, 3680);
    expect(broken.getSnapshot().left.verdict).toBe('waiting');

    // If user simply had been holding the stick still and later releases it cleanly back to center -> recovers to normal
    broken.update(0.01, 0.0, 0.005, 0.004, 3700);
    broken.update(0.01, 0.0, 0.005, 0.004, 4100);
    broken.update(0.01, 0.0, 0.005, 0.004, 4700);
    const recovered = broken.getSnapshot();
    expect(recovered.left.verdict).toBe('normal');
    expect(recovered.left.peakOffset).toBeLessThan(0.03);
  });

  it('recovers cleanly to normal after light thumb brushes, small in-band circles, and slow pre-sweep ramps', () => {
    // 1. Slow 900ms thumb ramp before crossing 0.22 for a big circle -> trimmed immediately and clean after release
    const ramp = new StickDriftTracker();
    for (let ms = 0; ms <= 1000; ms += 16) ramp.update(0.0079, -0.0078, 0, 0, ms);
    for (let ms = 1016; ms <= 1916; ms += 16) {
      const f = (ms - 1016) / 900;
      ramp.update(0.0079 + f * 0.195, -0.0078, 0, 0, ms);
    }
    for (let ms = 1932; ms <= 2500; ms += 16) {
      const a = ((ms - 1932) / 450) * Math.PI * 2;
      ramp.update(Math.cos(a), Math.sin(a), 0, 0, ms);
    }
    expect(ramp.getSnapshot().left.verdict).toBe('normal');
    for (let ms = 2516; ms <= 3600; ms += 16) ramp.update(0.0079, -0.0078, 0, 0, ms);
    const afterRamp = ramp.getSnapshot().left;
    expect(afterRamp.settled).toBe(true);
    expect(afterRamp.verdict).toBe('normal');
    expect(afterRamp.peakOffset).toBeLessThan(0.02);
    expect(afterRamp.peakJitter).toBe(0);

    // 2. Single 150ms light thumb brush (0.09) while spinning the other stick -> recovers after evalWindowMs (2500ms)
    const brush = new StickDriftTracker();
    for (let ms = 0; ms <= 1000; ms += 16) brush.update(0.0079, -0.0078, 0, 0, ms);
    for (let ms = 1016; ms <= 1166; ms += 16) brush.update(0.09, 0.02, 0.95, 0, ms);
    for (let ms = 1182; ms <= 4600; ms += 16) brush.update(0.0079, -0.0078, 0, 0, ms);
    const afterBrush = brush.getSnapshot().left;
    expect(afterBrush.settled).toBe(true);
    expect(afterBrush.verdict).toBe('normal');
    expect(afterBrush.peakOffset).toBeLessThan(0.02);
    expect(afterBrush.peakJitter).toBe(0);

    // 3. Real recurring oxidized-wiper spikes (every 800ms while untouched) remain flagged as drift
    const faulty = new StickDriftTracker();
    for (let ms = 0; ms <= 6000; ms += 16) {
      const spike = ms >= 1000 && ms % 800 < 32 ? 0.11 : 0.005;
      faulty.update(spike, 0, 0, 0, ms);
    }
    expect(faulty.getSnapshot().left.verdict).toBe('drift');
    expect(faulty.getSnapshot().left.peakOffset).toBeGreaterThanOrEqual(0.08);
  });

  it('[SDK-7C] ignores NaN and Infinity axis coordinates or timestamps without poisoning metrics', () => {
    const tracker = new StickDriftTracker();
    tracker.update(0.01, -0.01, 0.01, 0.01, 0);
    tracker.update(0.01, -0.01, 0.01, 0.01, 400);
    tracker.update(0.01, -0.01, 0.01, 0.01, 1000);
    expect(tracker.getSnapshot().left.verdict).toBe('normal');

    // Non-finite left stick samples must be ignored while right stick still updates cleanly
    tracker.update(Number.NaN, 0.01, 0.01, 0.01, 1100);
    tracker.update(0.01, Number.POSITIVE_INFINITY, 0.01, 0.01, 1200);
    tracker.update(0.01, 0.01, 0.01, 0.01, Number.NaN);
    tracker.update(0.01, 0.01, 0.01, 0.01, Number.POSITIVE_INFINITY);

    const snap = tracker.getSnapshot();
    expect(Number.isFinite(snap.left.peakOffset)).toBe(true);
    expect(Number.isFinite(snap.left.peakJitter)).toBe(true);
    expect(snap.left.verdict).toBe('normal');
    expect(snap.right.verdict).toBe('normal');
  });
});
