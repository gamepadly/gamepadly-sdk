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

  it('holds the active slot with zero ping-pong on same-frame simultaneous mirrored input', () => {
    const switcher = new SlotAutoSwitcher();
    // Place inactive slot before active slot to confirm order independence
    expect(switcher.evaluate([sample('gp-virtual'), sample('hid-phys')], 'hid-phys', 100)).toEqual({
      switchTo: null,
      triggeredSlotId: null,
    });

    // Repeated simultaneous button presses and stick pushes well past 280ms cooldown and 500ms hold
    for (let cycle = 0; cycle < 5; cycle++) {
      const t = 200 + cycle * 900;
      const push = switcher.evaluate(
        [
          sample('gp-virtual', { lastActivityAt: t, lx: 0.85 }),
          sample('hid-phys', { lastActivityAt: t, lx: 0.85 }),
        ],
        'hid-phys',
        t
      );
      expect(push).toEqual({ switchTo: null, triggeredSlotId: 'hid-phys' });

      // Release back to center on both slots must not trigger a switch either
      const release = switcher.evaluate(
        [
          sample('gp-virtual', { lastActivityAt: t, lx: 0 }),
          sample('hid-phys', { lastActivityAt: t, lx: 0 }),
        ],
        'hid-phys',
        t + 600
      );
      expect(release).toEqual({ switchTo: null, triggeredSlotId: null });
    }
  });

  it('suppresses staggered physical-before-virtual mirrored input right after manual select and across idle/active cycles', () => {
    const switcher = new SlotAutoSwitcher();
    const initial = [sample('hid-phys'), sample('gp-virtual')];
    expect(switcher.detectTargetSlot(initial, 'hid-phys', 100)).toBeNull();

    // User manually selects the virtual Xbox tab (P3)
    switcher.notifyManualSelect(initial, 200);
    let active: string = 'gp-virtual';

    // During manual-select cooldown, physical HID fires 12ms before mirrored virtual XInput
    expect(
      switcher.detectTargetSlot(
        [sample('hid-phys', { lastActivityAt: 260, lx: 0.8 }), sample('gp-virtual')],
        active,
        260
      )
    ).toBeNull();
    expect(
      switcher.evaluate(
        [
          sample('hid-phys', { lastActivityAt: 260, lx: 0.8 }),
          sample('gp-virtual', { lastActivityAt: 272, lx: 0.8 }),
        ],
        active,
        272
      )
    ).toEqual({ switchTo: null, triggeredSlotId: 'gp-virtual' });

    // Release both sticks and stay idle well past cooldown (280ms) and active hold (500ms)
    expect(
      switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: 260, lx: 0 }),
          sample('gp-virtual', { lastActivityAt: 272, lx: 0 }),
        ],
        active,
        1200
      )
    ).toBeNull();

    // Repeated idle/active cycles where physical leads virtual by 5-16ms must never ping-pong
    const leads = [5, 10, 16, 8];
    let lastPhysAt = 260;
    let lastVirtAt = 272;
    for (let i = 0; i < leads.length; i++) {
      const lead = leads[i];
      const tPhys = 2000 + i * 1500;
      const tVirt = tPhys + lead;
      lastPhysAt = tPhys;

      // Physical HID fires first while active is still virtual
      const beforeMirror = switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: lastPhysAt, lx: 0.9 }),
          sample('gp-virtual', { lastActivityAt: lastVirtAt, lx: 0 }),
        ],
        active,
        tPhys
      );
      expect(beforeMirror).toBeNull();

      // Virtual XInput fires lead ms later
      lastVirtAt = tVirt;
      const onMirror = switcher.evaluate(
        [
          sample('hid-phys', { lastActivityAt: lastPhysAt, lx: 0.9 }),
          sample('gp-virtual', { lastActivityAt: lastVirtAt, lx: 0.9 }),
        ],
        active,
        tVirt
      );
      expect(onMirror).toEqual({ switchTo: null, triggeredSlotId: 'gp-virtual' });

      // Release back to center before next idle period
      expect(
        switcher.detectTargetSlot(
          [
            sample('hid-phys', { lastActivityAt: lastPhysAt, lx: 0 }),
            sample('gp-virtual', { lastActivityAt: lastVirtAt, lx: 0 }),
          ],
          active,
          tVirt + 100
        )
      ).toBeNull();
    }
  });

  it('learns correlation when a previously idle slot switches and the prior active slot mirrors right behind it', () => {
    const switcher = new SlotAutoSwitcher();
    expect(
      switcher.detectTargetSlot([sample('hid-phys'), sample('gp-virtual')], 'gp-virtual', 100)
    ).toBeNull();

    // With no prior correlation, physical HID firing alone switches once
    let active: string = 'gp-virtual';
    const firstSwitch = switcher.detectTargetSlot(
      [sample('hid-phys', { lastActivityAt: 1000 }), sample('gp-virtual')],
      active,
      1000
    );
    expect(firstSwitch).toBe('hid-phys');
    active = firstSwitch!;

    // Virtual slot mirrors 12ms later -> correlation learned, must NOT bounce back
    expect(
      switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: 1000 }),
          sample('gp-virtual', { lastActivityAt: 1012 }),
        ],
        active,
        1012
      )
    ).toBeNull();

    // Even after cooldown + hold expire, mirrored input on virtual never bounces back
    expect(
      switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: 1000 }),
          sample('gp-virtual', { lastActivityAt: 2500 }),
        ],
        active,
        2500
      )
    ).toBeNull();

    // And manual switch back to virtual preserves the learned pair so physical leading by 10ms stays put
    switcher.notifyManualSelect(
      [
        sample('hid-phys', { lastActivityAt: 1000 }),
        sample('gp-virtual', { lastActivityAt: 2500 }),
      ],
      3000
    );
    active = 'gp-virtual';

    expect(
      switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: 4500 }),
          sample('gp-virtual', { lastActivityAt: 2500 }),
        ],
        active,
        4500
      )
    ).toBeNull();
    expect(
      switcher.evaluate(
        [
          sample('hid-phys', { lastActivityAt: 4500 }),
          sample('gp-virtual', { lastActivityAt: 4510 }),
        ],
        active,
        4510
      )
    ).toEqual({ switchTo: null, triggeredSlotId: 'gp-virtual' });
  });

  it('auto-switches immediately on frame 0 to an independent 3rd controller even when two slots are correlated', () => {
    const switcher = new SlotAutoSwitcher();
    const seed = [sample('hid-phys'), sample('gp-virtual'), sample('sony-3')];
    expect(switcher.detectTargetSlot(seed, 'hid-phys', 100)).toBeNull();

    // Establish correlation between hid-phys and gp-virtual
    expect(
      switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: 200 }),
          sample('gp-virtual', { lastActivityAt: 200 }),
          sample('sony-3'),
        ],
        'hid-phys',
        200
      )
    ).toBeNull();

    // After active hold expires, gp-virtual is still suppressed while independent sony-3 switches on frame 0
    expect(
      switcher.detectTargetSlot(
        [
          sample('hid-phys', { lastActivityAt: 200 }),
          sample('gp-virtual', { lastActivityAt: 1000 }),
          sample('sony-3'),
        ],
        'hid-phys',
        1000
      )
    ).toBeNull();

    expect(
      switcher.evaluate(
        [
          sample('hid-phys', { lastActivityAt: 200 }),
          sample('gp-virtual', { lastActivityAt: 1000 }),
          sample('sony-3', { lastActivityAt: 1016 }),
        ],
        'hid-phys',
        1016
      )
    ).toEqual({ switchTo: 'sony-3', triggeredSlotId: 'sony-3' });
  });

  it('keeps a mirrored copy suppressed without locking out the opposite Joy-Con', () => {
    const switcher = new SlotAutoSwitcher();
    const left = sample('hid-1', { joyConSide: 'left' });
    const right = sample('gp-0', { joyConSide: 'right' });
    const mirror = sample('gp-1');
    const slots = [right, mirror, left];
    switcher.evaluate(slots, left.id, 0);
    for (const s of slots) s.lastActivityAt = 100;
    expect(switcher.detectTargetSlot(slots, left.id, 100)).toBeNull();
    mirror.lastActivityAt = 1000;
    expect(switcher.detectTargetSlot(slots, left.id, 1000)).toBeNull();
    right.lastActivityAt = 1016;
    expect(switcher.detectTargetSlot(slots, left.id, 1016)).toBe(right.id);
  });

  it('holds activeSlotId for the active-hold window and does not fire queued deltas after hold expires', () => {
    const switcher = new SlotAutoSwitcher();
    expect(
      switcher.detectTargetSlot([sample('slot-a'), sample('slot-b')], 'slot-a', 100)
    ).toBeNull();

    // Active slot receives intentional input at t=200 -> held until t=700
    expect(
      switcher.evaluate(
        [sample('slot-a', { lx: 0.8 }), sample('slot-b')],
        'slot-a',
        200
      )
    ).toEqual({ switchTo: null, triggeredSlotId: 'slot-a' });

    // Uncorrelated input on slot-b at t=400 (dt=200ms > 80ms, still inside 500ms hold) is suppressed
    expect(
      switcher.detectTargetSlot(
        [sample('slot-a', { lx: 0.8 }), sample('slot-b', { lx: 0.85 })],
        'slot-a',
        400
      )
    ).toBeNull();

    // After hold expires at t=750, the already-consumed lx=0.85 on slot-b must NOT trigger a late switch
    expect(
      switcher.detectTargetSlot(
        [sample('slot-a', { lx: 0.8 }), sample('slot-b', { lx: 0.85 })],
        'slot-a',
        750
      )
    ).toBeNull();

    // A fresh intentional input on slot-b after hold expires switches immediately
    expect(
      switcher.detectTargetSlot(
        [sample('slot-a', { lx: 0.8 }), sample('slot-b', { lastActivityAt: 760, lx: 0.85 })],
        'slot-a',
        760
      )
    ).toBe('slot-b');
  });

  it('clears correlation state cleanly when a correlated slot disconnects', () => {
    const switcher = new SlotAutoSwitcher();
    expect(
      switcher.detectTargetSlot([sample('hid-phys'), sample('gp-0')], 'hid-phys', 100)
    ).toBeNull();

    // Correlate hid-phys and gp-0
    expect(
      switcher.detectTargetSlot(
        [sample('hid-phys', { lastActivityAt: 200 }), sample('gp-0', { lastActivityAt: 208 })],
        'hid-phys',
        208
      )
    ).toBeNull();

    // Disconnect gp-0
    expect(
      switcher.detectTargetSlot([sample('hid-phys', { lastActivityAt: 200 })], 'hid-phys', 400)
    ).toBeNull();

    // A new independent controller reconnects under the same slot ID gp-0
    expect(
      switcher.detectTargetSlot(
        [sample('hid-phys', { lastActivityAt: 200 }), sample('gp-0')],
        'hid-phys',
        1000
      )
    ).toBeNull();

    // Independent input on the reconnected gp-0 must auto-switch immediately
    expect(
      switcher.detectTargetSlot(
        [sample('hid-phys', { lastActivityAt: 200 }), sample('gp-0', { lastActivityAt: 1050 })],
        'hid-phys',
        1050
      )
    ).toBe('gp-0');
  });

  it('expires correlation after 30s of non-correlation so independent controllers can switch again', () => {
    const switcher = new SlotAutoSwitcher();
    expect(
      switcher.detectTargetSlot([sample('slot-a'), sample('slot-b')], 'slot-a', 100)
    ).toBeNull();

    // Accidental simultaneous press correlates (slot-a, slot-b) at t=200
    expect(
      switcher.detectTargetSlot(
        [sample('slot-a', { lastActivityAt: 200 }), sample('slot-b', { lastActivityAt: 200 })],
        'slot-a',
        200
      )
    ).toBeNull();

    // Still suppressed inside the 30s window
    expect(
      switcher.detectTargetSlot(
        [sample('slot-a', { lastActivityAt: 200 }), sample('slot-b', { lastActivityAt: 5000 })],
        'slot-a',
        5000
      )
    ).toBeNull();

    // After 30s of non-correlation (t = 30_250 > 200 + 30_000), slot-b can auto-switch again
    expect(
      switcher.detectTargetSlot(
        [sample('slot-a', { lastActivityAt: 200 }), sample('slot-b', { lastActivityAt: 30_250 })],
        'slot-a',
        30_250
      )
    ).toBe('slot-b');
  });
});
