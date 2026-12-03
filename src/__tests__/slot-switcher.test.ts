import { describe, expect, it } from 'vitest';
import { SlotAutoSwitcher, type SlotMotionSample } from '../index.js';

function sample(id: string, overrides: Partial<SlotMotionSample> = {}): SlotMotionSample {
  return {
    id,
    lastActivityAt: 0,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    l2: 0,
    r2: 0,
    ...overrides,
  };
}

describe('SlotAutoSwitcher', () => {
  it('auto-switches when an inactive controller receives a new button press', () => {
    const switcher = new SlotAutoSwitcher();
    const s1 = sample('hid-1', { lastActivityAt: 100 });
    const s2 = sample('gp-0', { lastActivityAt: 50 });

    // Initial seed never spuriously switches
    expect(switcher.detectTargetSlot([s1, s2], 'hid-1', 200)).toBeNull();

    // Fresh button press on gp-0 switches to gp-0
    const next = switcher.detectTargetSlot(
      [s1, sample('gp-0', { lastActivityAt: 250 })],
      'hid-1',
      250
    );
    expect(next).toBe('gp-0');
  });

  it('auto-switches on intentional stick push or trigger squeeze on another controller', () => {
    const switcher = new SlotAutoSwitcher();
    expect(switcher.detectTargetSlot([sample('hid-1'), sample('gp-0')], 'hid-1', 100)).toBeNull();

    // Push stick on gp-0
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0.45 })], 'hid-1', 150)
    ).toBe('gp-0');

    // After cooldown, squeeze R2 on hid-1 to switch back
    expect(
      switcher.detectTargetSlot([sample('hid-1', { r2: 0.6 }), sample('gp-0', { lx: 0.45 })], 'gp-0', 500)
    ).toBe('hid-1');
  });

  it('ignores static stick drift and micro-jitter on an idle controller', () => {
    const switcher = new SlotAutoSwitcher();
    // gp-0 is sitting on the desk with heavy 0.32 static drift
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0.32, ly: -0.05 })], 'hid-1', 100)
    ).toBeNull();

    // Small drift noise around 0.32..0.38 must NOT steal focus
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0.37, ly: -0.02 })], 'hid-1', 200)
    ).toBeNull();
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0.28, ly: -0.08 })], 'hid-1', 400)
    ).toBeNull();
  });

  it('ignores spring-back to center when a released stick snaps back after switching away', () => {
    const switcher = new SlotAutoSwitcher();
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0.9 })], 'gp-0', 100)
    ).toBeNull();

    // User manually switches to hid-1 while gp-0 stick is still held at 0.9
    switcher.notifyManualSelect([sample('hid-1'), sample('gp-0', { lx: 0.9 })], 120);

    // After cooldown, gp-0 snaps back to 0.0 -> must NOT steal focus back
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0 })], 'hid-1', 500)
    ).toBeNull();

    // Subsequent intentional push to 0.85 on gp-0 DOES switch back cleanly
    expect(
      switcher.detectTargetSlot([sample('hid-1'), sample('gp-0', { lx: 0.85 })], 'hid-1', 560)
    ).toBe('gp-0');
  });

  it('respects manual tab selection cooldown and does not yank back to an older timestamp', () => {
    const switcher = new SlotAutoSwitcher();
    const s1 = sample('hid-1', { lastActivityAt: 100 });
    const s2 = sample('gp-0', { lastActivityAt: 200 });
    switcher.notifyManualSelect([s1, s2], 300);

    // Even though gp-0 had a higher historical timestamp, no NEW activity occurred
    expect(switcher.detectTargetSlot([s1, s2], 'hid-1', 700)).toBeNull();

    // During cooldown window, even a new bump is ignored
    expect(
      switcher.detectTargetSlot([s1, sample('gp-0', { lastActivityAt: 350 })], 'hid-1', 350)
    ).toBeNull();
  });

  it('reports intentional input on a single controller while ignoring static drift (for scroll-to-tester)', () => {
    const switcher = new SlotAutoSwitcher();
    // Seed with slight resting drift
    expect(switcher.evaluate([sample('gp-0', { lx: 0.12 })], 'gp-0', 100)).toEqual({
      switchTo: null,
      triggeredSlotId: null,
    });
    // Small drift jitter must NOT trigger scroll
    expect(switcher.evaluate([sample('gp-0', { lx: 0.16 })], 'gp-0', 150)).toEqual({
      switchTo: null,
      triggeredSlotId: null,
    });
    // Smooth deliberate push past threshold DOES report triggeredSlotId
    expect(switcher.evaluate([sample('gp-0', { lx: 0.24 })], 'gp-0', 180).triggeredSlotId).toBeNull();
    expect(switcher.evaluate([sample('gp-0', { lx: 0.42 })], 'gp-0', 210)).toEqual({
      switchTo: null,
      triggeredSlotId: 'gp-0',
    });
  });
});
