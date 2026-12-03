import { describe, expect, it } from 'vitest';
import { createEmptyInput } from '../index.js';
import { ButtonBounceTracker, StickDriftTracker } from '../diagnostics/index.js';

describe('ButtonBounceTracker', () => {
  it('flags micro-switch contact bounce within 55ms release / 90ms press interval and ignores normal tapping', () => {
    const tracker = new ButtonBounceTracker();
    const base = createEmptyInput().buttons;

    // Normal human double-tap (160ms apart) -> NOT flagged
    tracker.update({ ...base, r1: true }, 100);
    tracker.update({ ...base, r1: false }, 180);
    tracker.update({ ...base, r1: true }, 260);
    tracker.update({ ...base, r1: false }, 340);
    expect(tracker.getBouncedButtons()).toEqual([]);

    // Faulty micro-switch bounce (25ms glitch drop, re-fires 45ms after initial press) -> FLAGGED
    tracker.update({ ...base, l1: true }, 500);
    tracker.update({ ...base, l1: false }, 520);
    tracker.update({ ...base, l1: true }, 545);
    expect(tracker.getBouncedButtons()).toEqual(['l1']);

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

    // Settled at rest after 350ms -> captures true healthy resting offset without rebound spike (0.18)
    tracker.update(0.012, -0.008, 0.045, 0.0, 420);
    const healthy = tracker.getSnapshot();
    expect(healthy.left.settled).toBe(true);
    expect(healthy.left.peakOffset).toBeLessThan(0.03);
    expect(healthy.left.verdict).toBe('normal');
    expect(healthy.right.settled).toBe(true);
    expect(healthy.right.verdict).toBe('mild');

    // Potentiometer jitter spike on right stick -> escalates verdict to drift
    tracker.update(0.012, -0.008, 0.09, 0.0, 500);
    const drifting = tracker.getSnapshot();
    expect(drifting.right.peakOffset).toBeGreaterThanOrEqual(0.08);
    expect(drifting.right.peakJitter).toBeGreaterThanOrEqual(0.03);
    expect(drifting.right.verdict).toBe('drift');

    tracker.reset();
    expect(tracker.getSnapshot().left.settled).toBe(false);
    expect(tracker.getSnapshot().right.verdict).toBe('waiting');
  });
});
