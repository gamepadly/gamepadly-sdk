import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUTTON_ALIASES,
  DualSenseControllerManager,
  createActionTracker,
  createEmptyInput,
  createGamepadly,
  getButtonLabel,
  resolveButtonName,
  type PlayerHandle,
} from '../index.js';
import { createKeyMouseBridge } from '../bridge/index.js';

function makePad(opts: {
  id?: string;
  mapping?: '' | 'standard';
  axes?: number[];
  pressed?: number[];
  values?: Record<number, number>;
}) {
  return {
    index: 0,
    id: opts.id ?? 'Generic USB Joystick (Vendor: 0079 Product: 0006)',
    connected: true,
    ...(opts.mapping === undefined ? {} : { mapping: opts.mapping }),
    axes: opts.axes ?? [0, 0, 0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, (_, i) => ({
      pressed: Boolean(opts.pressed?.includes(i)),
      touched: false,
      value: opts.values?.[i] ?? (opts.pressed?.includes(i) ? 1 : 0),
    })),
    vibrationActuator: null,
  };
}

describe('position-based button aliases', () => {
  it('resolves aliases to SDK names and leaves other names untouched', () => {
    expect(resolveButtonName('south')).toBe('cross');
    expect(resolveButtonName('east')).toBe('circle');
    expect(resolveButtonName('west')).toBe('square');
    expect(resolveButtonName('north')).toBe('triangle');
    expect(resolveButtonName('start')).toBe('options');
    expect(resolveButtonName('r1')).toBe('r1');
    expect(resolveButtonName('Space')).toBe('Space');
    expect(Object.keys(BUTTON_ALIASES)).toHaveLength(7);
  });

  it('labels the same physical button the way each brand prints it', () => {
    expect(getButtonLabel('south', 'xbox')).toBe('A');
    expect(getButtonLabel('south', 'sony')).toBe('Cross');
    expect(getButtonLabel('south', 'nintendo')).toBe('B');
    expect(getButtonLabel('east', 'nintendo')).toBe('A');
    expect(getButtonLabel('r2Btn', 'nintendo')).toBe('ZR');
    expect(getButtonLabel('start', 'xbox')).toBe('Menu');
    // Generic and disconnected pads fall back to the A/B/X/Y labels most PC pads print
    expect(getButtonLabel('north', 'generic')).toBe('Y');
    expect(getButtonLabel('north', 'none')).toBe('Y');
  });

  it('accepts aliases in action maps', () => {
    const tracker = createActionTracker({
      attachWindowListeners: false,
      actions: { jump: ['south'] },
      axes: { moveX: { negativeButtons: ['west'], positiveButtons: ['east'] } },
    });
    const input = createEmptyInput();
    input.connected = true;
    input.source = 'gamepad';
    input.buttons.cross = true;
    input.buttons.circle = true;
    tracker.update(input, 0);
    expect(tracker.justPressed('jump')).toBe(true);
    expect(tracker.axis('moveX')).toBe(1);
    tracker.dispose();
  });

  it('accepts aliases in key/mouse bridge profiles', () => {
    const state = createEmptyInput();
    state.connected = true;
    state.source = 'gamepad';
    const player = {
      getSlotId: () => 'gp-0',
      input: { getState: () => state, applyDeadzone: (v: number) => v },
      triggers: { reset: vi.fn(), setLeft: vi.fn(), setRight: vi.fn(), setBoth: vi.fn() },
      haptics: { playPreset: vi.fn(), pulse: vi.fn() },
    } as unknown as PlayerHandle;
    const target = new EventTarget();
    const codes: string[] = [];
    target.addEventListener('keydown', (e) => codes.push((e as KeyboardEvent).code));

    const bridge = createKeyMouseBridge({
      player,
      keyTarget: target,
      pointerTarget: null,
      autoRaf: false,
      profile: { name: 'Alias test', keys: { south: 'Space' } },
    });
    bridge.start();
    state.buttons.cross = true;
    bridge.tick(1 / 60, 0);
    expect(codes).toContain('Space');
    bridge.dispose();
  });
});

describe('Gamepad API mapping', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports standard, non-standard and missing mapping correctly', () => {
    const pad = makePad({ mapping: 'standard', pressed: [0] });
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    const hid = new DualSenseControllerManager();
    expect(hid.getInputStateForSlot('gp-0').mapping).toBe('standard');
    expect(hid.getInputStateForSlot('gp-0').buttons.cross).toBe(true);

    vi.stubGlobal('navigator', { getGamepads: () => [makePad({ mapping: '' })] });
    expect(hid.getInputStateForSlot('gp-0').mapping).toBe('nonstandard');
    const caps = hid.getCapabilityMatrixForSlot('gp-0');
    expect(caps.standard_input.availability).toBe('ready');
    expect(caps.standard_input.reason).toMatch(/non-standard/);

    // Older shims omit the field entirely: treated as standard
    vi.stubGlobal('navigator', { getGamepads: () => [makePad({})] });
    expect(hid.getInputStateForSlot('gp-0').mapping).toBe('standard');
  });

  it('applies the first matching custom rule to buttons, sticks and axis triggers', () => {
    const pad = makePad({ mapping: '', pressed: [2], axes: [0.1, 0.2, 0.3, -1, 0.5, 0.4] });
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });

    const hub = createGamepadly({
      capabilityPollMs: 0,
      autoHotplug: false,
      autoEmergencyReset: false,
      gamepadMappings: [
        {
          match: (p) => p.mapping === '' && p.id.includes('0079'),
          buttons: { cross: 2, square: 0 },
          axes: { rx: 4, ry: { index: 2, invert: true } },
          triggers: { r2: { axis: 5 }, l2: { axis: 3 } },
        },
        { match: () => true, buttons: { cross: 9 } },
      ],
    });
    const s = hub.player(0).input.getState();
    expect(s.mapping).toBe('custom');
    expect(s.buttons.cross).toBe(true);
    expect(s.buttons.square).toBe(false);
    expect(s.lx).toBeCloseTo(0.1);
    expect(s.rx).toBeCloseTo(0.5);
    expect(s.ry).toBeCloseTo(-0.3);
    expect(s.r2).toBeCloseTo(0.7); // signed axis 0.4 -> (0.4 + 1) / 2
    expect(s.l2).toBeCloseTo(0); // signed axis at rest (-1)
    expect(s.buttons.r2Btn).toBe(true);
    hub.dispose();
  });

  it('ignores rules whose match() throws', () => {
    vi.stubGlobal('navigator', { getGamepads: () => [makePad({ mapping: '' })] });
    const hid = new DualSenseControllerManager({
      gamepadMappings: [
        {
          match: () => {
            throw new Error('bad rule');
          },
        },
      ],
    });
    expect(hid.getInputStateForSlot('gp-0').mapping).toBe('nonstandard');
  });
});
