import { describe, expect, it, vi } from 'vitest';
import { createEmptyInput, type ControllerSlotInfo, type UnifiedInputState } from '../index.js';
import { createControllerTelemetry, type TelemetrySource } from '../diagnostics/index.js';

function slot(id: string, brand: 'sony' | 'xbox' | 'nintendo'): ControllerSlotInfo {
  const input = createEmptyInput();
  return {
    id,
    playerNumber: 1,
    source: 'gamepad',
    identity: { ...input.identity, brand },
    battery: { percent: 100, charging: false, full: false, known: false },
    observedReportHz: null,
    lastActivityAt: 0,
  };
}

function connectedInput(): UnifiedInputState {
  const s = createEmptyInput();
  s.connected = true;
  s.source = 'gamepad';
  return s;
}

function makeSource(slots: ControllerSlotInfo[], active: string | null) {
  const states = new Map(slots.map((s) => [s.id, connectedInput()]));
  let activeId = active;
  const source: TelemetrySource & { states: typeof states } = {
    states,
    getConnectedControllers: () => slots,
    getActiveSlotId: () => activeId,
    getInputState: (id?: string) => states.get(id ?? activeId ?? '') ?? createEmptyInput(),
    setActiveSlot: vi.fn((id: string) => {
      activeId = id;
      return true;
    }),
  };
  return source;
}

describe('@gamepadly/sdk/diagnostics createControllerTelemetry', () => {
  it('records circularity, tested buttons and keeps memory per controller', () => {
    const source = makeSource([slot('a', 'sony'), slot('b', 'xbox')], 'a');
    const telemetry = createControllerTelemetry({ source });

    const a = source.states.get('a')!;
    a.lx = 1;
    a.ly = 0;
    a.buttons.cross = true;
    const frame = telemetry.update(1000);
    expect(frame.activeSlotId).toBe('a');
    expect(frame.slotKey).toBe('a');
    expect(frame.slots).toHaveLength(2);
    expect(frame.diagnostics.tested.has('cross')).toBe(true);
    expect(frame.diagnostics.circularity.left.coveragePct).toBeGreaterThan(0);

    // Manual switch to B: B has its own, empty memory
    telemetry.selectSlot('b', 1016);
    expect(source.setActiveSlot).toHaveBeenCalledWith('b');
    const frameB = telemetry.update(1032);
    expect(frameB.activeSlotId).toBe('b');
    expect(frameB.diagnostics.tested.size).toBe(0);
    expect(telemetry.getDiagnostics('a').tested.has('cross')).toBe(true);

    telemetry.resetActive();
    expect(telemetry.getDiagnostics('b').tested.size).toBe(0);
    expect(telemetry.getDiagnostics('a').tested.size).toBe(1);
  });

  it.each(['gamepad', 'webhid'] as const)('keeps switching between %s Joy-Con halves after overlapping input', kind => {
    const pair = (['left', 'right'] as const).map(side => {
      const controller = slot(side, 'nintendo');
      controller.source = kind;
      controller.identity = { ...controller.identity, model: 'joycon', joyCon: { generation: 2, side }, source: kind };
      return controller;
    });
    const source = makeSource(pair, 'left');
    for (const { id, identity, source: inputSource } of pair) {
      Object.assign(source.states.get(id)!, { identity, source: inputSource });
    }
    const telemetry = createControllerTelemetry({ source });
    const move = (now: number, lx: number, rx: number) => {
      source.states.get('left')!.lx = lx;
      source.states.get('right')!.rx = rx;
      return telemetry.update(now).activeSlotId;
    };
    expect(move(0, 0, 0)).toBe('left');
    expect(move(100, 0, 0.8)).toBe('right');
    expect(move(200, 0, 0)).toBe('right');
    // The other stick moves 16 ms later. Both halves return to rest.
    move(800, 0, 0.9);
    move(816, 0.7, 0.9);
    move(900, 0, 0);
    for (let i = 0; i < 10; i++) {
      const time = 1500 + i * 650;
      const left = i % 2 === 0;
      expect(move(time, left ? 0.8 : 0, left ? 0 : 0.8)).toBe(left ? 'left' : 'right');
      move(time + 100, 0, 0);
    }
    pair[0].lastActivityAt = 9000;
    expect(move(9000, 0, 0)).toBe('left');
    telemetry.dispose();
  });

  it('scopes to brandFilter, binds the first matching controller and reports others', () => {
    const source = makeSource([slot('x', 'xbox'), slot('n', 'nintendo')], 'x');
    const setActiveSlot = vi.fn();
    const telemetry = createControllerTelemetry({ source, brandFilter: 'nintendo', setActiveSlot });

    const frame = telemetry.update(500);
    expect(frame.slots.map((s) => s.id)).toEqual(['n']);
    expect(frame.otherSlots.map((s) => s.id)).toEqual(['x']);
    expect(frame.activeSlotId).toBe('n');
    expect(setActiveSlot).toHaveBeenCalledWith('n');
    expect(source.setActiveSlot).not.toHaveBeenCalled();
  });

  it('uses a placeholder key and empty input when no brand-matching controller is connected', () => {
    const source = makeSource([slot('x', 'xbox')], 'x');
    const telemetry = createControllerTelemetry({ source, brandFilter: 'sony' });
    const frame = telemetry.update(100);
    expect(frame.activeSlotId).toBeNull();
    expect(frame.slotKey).toBe('__none_sony__');
    expect(frame.input.connected).toBe(false);
  });

  it('captures sub-frame micro-switch bounce and circularity peaks from onRawInput and cleans up on dispose()', () => {
    const hidSlot: ControllerSlotInfo = {
      ...slot('hid-1', 'sony'),
      source: 'webhid',
    };
    const listeners = new Set<
      (ev: {
        slotId: string;
        now: number;
        lx: number;
        ly: number;
        rx: number;
        ry: number;
        l2: number;
        r2: number;
        buttons: UnifiedInputState['buttons'];
      }) => void
    >();
    const source = makeSource([hidSlot], 'hid-1');
    const hidState = source.states.get('hid-1')!;
    hidState.source = 'webhid';
    source.onRawInput = (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    };

    const telemetry = createControllerTelemetry({ source });
    expect(listeners.size).toBe(1);

    // Emit a 4ms micro-switch drop + re-press completely between two 60Hz animation frames (t=100 -> t=116.7)
    const emit = (r1: boolean, lx: number, now: number) => {
      const buttons = { ...createEmptyInput().buttons, r1 };
      for (const fn of listeners) {
        fn({ slotId: 'hid-1', now, lx, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, buttons });
      }
    };

    emit(true, 1.0, 100);
    emit(false, 0.95, 104);
    emit(true, 0.9, 108);
    hidState.buttons.r1 = true;

    const frame = telemetry.update(116.7);
    expect(frame.diagnostics.bounce.getBouncedButtons()).toEqual(['r1']);
    expect(frame.diagnostics.tested.has('r1')).toBe(true);
    expect(frame.diagnostics.circularity.left.coveragePct).toBeGreaterThan(0);

    telemetry.dispose();
    expect(listeners.size).toBe(0);

    // After dispose(), frame-rate bounce fallback works again instead of staying permanently disabled
    hidState.buttons.l1 = true;
    telemetry.update(200);
    hidState.buttons.l1 = false;
    telemetry.update(220);
    hidState.buttons.l1 = true;
    const afterDispose = telemetry.update(240);
    expect(afterDispose.diagnostics.bounce.getBouncedButtons()).toContain('l1');
  });

  it('filters out non-matching brands in onRawInput when brandFilter is set', () => {
    const sonySlot: ControllerSlotInfo = { ...slot('hid-1', 'sony'), source: 'webhid' };
    const nintendoSlot: ControllerSlotInfo = { ...slot('hid-2', 'nintendo'), source: 'webhid' };
    const listeners = new Set<
      (ev: {
        slotId: string;
        now: number;
        lx: number;
        ly: number;
        rx: number;
        ry: number;
        l2: number;
        r2: number;
        buttons: UnifiedInputState['buttons'];
      }) => void
    >();
    const source = makeSource([sonySlot, nintendoSlot], 'hid-1');
    source.states.get('hid-1')!.identity.brand = 'sony';
    source.states.get('hid-2')!.identity.brand = 'nintendo';
    source.onRawInput = (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    };

    const telemetry = createControllerTelemetry({ source, brandFilter: 'sony' });
    const buttons = { ...createEmptyInput().buttons, cross: true };
    for (const fn of listeners) {
      fn({ slotId: 'hid-2', now: 100, lx: 1, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, buttons });
    }
    expect(telemetry.getDiagnostics('hid-2').tested.size).toBe(0);
    telemetry.dispose();
  });

  it('ignores analog trigger threshold flutter on DualSense/Xbox while keeping digital ZL/ZR bounce on Switch Pro', () => {
    const dsSlot: ControllerSlotInfo = { ...slot('ds-1', 'sony'), source: 'webhid' };
    const swSlot: ControllerSlotInfo = { ...slot('sw-1', 'nintendo'), source: 'webhid' };
    const listeners = new Set<
      (ev: {
        slotId: string;
        now: number;
        lx: number;
        ly: number;
        rx: number;
        ry: number;
        l2: number;
        r2: number;
        buttons: UnifiedInputState['buttons'];
      }) => void
    >();
    const source = makeSource([dsSlot, swSlot], 'ds-1');
    source.states.get('ds-1')!.identity.model = 'dualsense';
    source.states.get('sw-1')!.identity.model = 'switch_pro';
    source.onRawInput = (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    };

    const telemetry = createControllerTelemetry({ source });
    const emit = (slotId: string, l2Btn: boolean, l2: number, now: number) => {
      const buttons = { ...createEmptyInput().buttons, l2Btn };
      for (const fn of listeners) {
        fn({ slotId, now, lx: 0, ly: 0, rx: 0, ry: 0, l2, r2: 0, buttons });
      }
    };

    // DualSense analog L2 feathering across threshold bit at 250Hz -> MUST NOT flag bounce
    emit('ds-1', true, 0.02, 100);
    emit('ds-1', false, 0.01, 104);
    emit('ds-1', true, 0.02, 108);
    expect(telemetry.getDiagnostics('ds-1').bounce.getBouncedButtons()).toEqual([]);

    // Switch Pro digital ZL micro-switch chatter -> MUST still flag bounce
    emit('sw-1', true, 1, 200);
    emit('sw-1', false, 0, 208);
    emit('sw-1', true, 1, 216);
    expect(telemetry.getDiagnostics('sw-1').bounce.getBouncedButtons()).toEqual(['l2Btn']);

    telemetry.dispose();
  });
});
