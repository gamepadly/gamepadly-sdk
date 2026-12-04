import { describe, expect, it, vi } from 'vitest';
import { createEmptyInput, type PlayerHandle } from '../index.js';
import { createKeyMouseBridge } from '../bridge/index.js';

function createMockPlayer() {
  const state = createEmptyInput();
  state.connected = true;
  state.source = 'gamepad';

  const pulse = vi.fn();
  const playPreset = vi.fn();
  const setRight = vi.fn();
  const setLeft = vi.fn();
  const setBoth = vi.fn();
  const reset = vi.fn();

  const player = {
    getSlotId: () => 'gp-0',
    getCapabilities: vi.fn(),
    input: {
      getState: () => state,
      applyDeadzone: (v: number) => v,
    },
    triggers: {
      reset,
      setLeft,
      setRight,
      setBoth,
      applyPreset: vi.fn(),
      pulseImpulse: vi.fn(),
    },
    haptics: {
      pulse,
      sweep: vi.fn(),
      rumble: vi.fn(),
      hdRumble: vi.fn(),
      hdSequence: vi.fn(),
      playPreset,
      createContinuous: vi.fn(),
      playComboPreset: vi.fn(),
      stop: vi.fn(),
    },
    audio: {
      playPcTone: vi.fn(),
      playPcNoise: vi.fn(),
      playControllerSpeakerTone: vi.fn(),
    },
    lightbar: {
      setColor: vi.fn(),
      flash: vi.fn(),
    },
    createActions: vi.fn(),
  } as unknown as PlayerHandle;

  return { state, player, pulse, playPreset, setRight, reset };
}

describe('createKeyMouseBridge', () => {
  it('dispatches keydown, repeat, keyup and fires input-linked haptics & trigger presets', () => {
    const { state, player, playPreset, setRight, reset } = createMockPlayer();
    const target = new EventTarget();
    const events: Array<{ type: string; code: string; repeat: boolean }> = [];

    const capture = (type: string) => (ev: Event) => {
      const ke = ev as Event & { code: string; repeat: boolean };
      events.push({ type, code: ke.code, repeat: Boolean(ke.repeat) });
    };
    target.addEventListener('keydown', capture('keydown'));
    target.addEventListener('keyup', capture('keyup'));

    const bridge = createKeyMouseBridge({
      player,
      keyTarget: target,
      pointerTarget: null,
      autoRaf: false,
      profile: {
        name: 'Test',
        keys: {
          right: { code: 'ArrowRight', repeatMs: 100, repeatDelayMs: 200, hapticOnPress: 'ratchet', hapticPan: 0.5 },
          r2: { code: 'Space', hapticOnPress: 'recoil' },
        },
        triggers: { right: 'weapon' },
      },
    });

    bridge.start();
    expect(setRight).toHaveBeenCalledWith({ type: 'weapon', startZone: 2, endZone: 5, strength: 7 });

    // Press D-pad right at t=0
    state.buttons.right = true;
    bridge.tick(1 / 60, 0);
    expect(events).toEqual([{ type: 'keydown', code: 'ArrowRight', repeat: false }]);
    expect(playPreset).toHaveBeenCalledWith('ratchet', { pan: 0.5 });

    // Hold past repeatDelayMs (200ms) -> repeat fires
    bridge.tick(1 / 60, 210);
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({ type: 'keydown', code: 'ArrowRight', repeat: true });

    // Release -> keyup fires
    state.buttons.right = false;
    bridge.tick(1 / 60, 250);
    expect(events.at(-1)).toEqual({ type: 'keyup', code: 'ArrowRight', repeat: false });

    // Hold R2 then stop() -> cleanly releases synthetic Space key
    state.r2 = 0.9;
    bridge.tick(1 / 60, 300);
    expect(events.at(-1)).toEqual({ type: 'keydown', code: 'Space', repeat: false });
    bridge.dispose();
    expect(events.at(-1)).toEqual({ type: 'keyup', code: 'Space', repeat: false });
    expect(reset).toHaveBeenCalled();
  });

  it('moves virtual cursor via stick and dispatches click/haptic on pointerTarget', () => {
    const { state, player, playPreset } = createMockPlayer();
    const pointerTarget = new EventTarget() as unknown as HTMLElement;
    (pointerTarget as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);

    const cursors: Array<{ x: number; y: number; down: boolean }> = [];
    const bridge = createKeyMouseBridge({
      player,
      keyTarget: new EventTarget(),
      pointerTarget,
      autoRaf: false,
      profile: 'twin-stick',
      onCursorUpdate: (c) => cursors.push({ x: c.x, y: c.y, down: c.down }),
    });

    bridge.start();
    state.rx = 1;
    state.r2 = 0.9;
    bridge.tick(0.1, 100);

    const cur = bridge.getCursor();
    expect(cur.x).toBeGreaterThan(200);
    expect(cur.down).toBe(true);
    expect(playPreset).toHaveBeenCalledWith('recoil', undefined);
    expect(cursors.length).toBe(1);

    bridge.dispose();
  });

  describe('default keyTarget', () => {
    const codesFrom = (target: EventTarget) => {
      const codes: string[] = [];
      target.addEventListener('keydown', (e) => codes.push((e as Event & { code: string }).code));
      return codes;
    };
    const pressSouth = () => {
      const { state, player } = createMockPlayer();
      const bridge = createKeyMouseBridge({ player, pointerTarget: null, autoRaf: false, profile: 'platformer' });
      bridge.start();
      state.buttons.cross = true;
      bridge.tick(1 / 60, 16);
      bridge.dispose();
    };

    it('dispatches on document, so games listening on document receive the keys', () => {
      const doc = new EventTarget();
      vi.stubGlobal('document', doc);
      vi.stubGlobal('window', new EventTarget());
      try {
        const codes = codesFrom(doc);
        pressSouth();
        expect(codes).toEqual(['Space']);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('falls back to window where there is no document', () => {
      const win = new EventTarget();
      vi.stubGlobal('document', undefined);
      vi.stubGlobal('window', win);
      try {
        const codes = codesFrom(win);
        pressSouth();
        expect(codes).toEqual(['Space']);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
