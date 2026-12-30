import { afterEach, describe, expect, it, vi } from 'vitest';
import { DualSenseControllerManager, identifyGamepadFromId, type ButtonName } from '../hid/index.js';
import { getButtonLabel } from '../input/buttons.js';

const pad = (pid: number, index: number, axes: number[], down: number[], count = 16, mapping = '') => ({
  id: 'USB Gamepad (Vendor: 057e Product: ' + pid.toString(16) + ')', index, connected: true, axes, mapping,
  buttons: Array.from({ length: count }, (_, i) => ({ pressed: down.includes(i), value: Number(down.includes(i)) })),
});

function setup(pid: number, pads: ReturnType<typeof pad>[] = []) {
  const send = (reportId: number, data: DataView) =>
    device.dispatchEvent(Object.assign(new Event('inputreport'), { reportId, data }));
  const device = Object.assign(new EventTarget(), {
    vendorId: 0x057e, productId: pid, opened: false, productName: 'Gamepad',
    collections: [{ outputReports: [{ reportId: 1, items: [{ reportSize: 8, reportCount: 63 }] }] }],
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    sendReport: vi.fn(async (id: number, data: Uint8Array) => {
      if (pid > 0x2007 || id !== 1) return;
      const reply = new DataView(new ArrayBuffer(63));
      reply.setUint8(12, 0x80);
      reply.setUint8(13, data[9]);
      reply.setUint32(14, new DataView(data.buffer).getUint32(10, true), true);
      send(0x21, reply);
    }),
  });
  const hid = Object.assign(new EventTarget(), {
    requestDevice: vi.fn(async () => [device]),
    getDevices: async () => [device],
  });
  const usb = { requestDevice: vi.fn() };
  vi.stubGlobal('navigator', { hid, usb, getGamepads: () => pads });
  return { manager: new DualSenseControllerManager(), device, hid, usb, send };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('separate Joy-Con outputs', () => {
  it('distinguishes generation, side, paired devices and other manufacturers', () => {
    expect(identifyGamepadFromId('Joy-Con 2 (R)')).toMatchObject({ productId: 0x2066, joyCon: { side: 'right', generation: 2 } });
    expect(identifyGamepadFromId('057e-2006-Joy-Con')).toMatchObject({ displayName: 'Nintendo Joy-Con (L)' });
    expect(identifyGamepadFromId('Joy-Con (L+R) (Vendor: 057e Product: 200e)').joyCon).toBeUndefined();
    expect(identifyGamepadFromId('Joy-Con 2 (L) (Vendor: 2dc8 Product: 2067)').model).toBe('generic');
    expect(identifyGamepadFromId('Switch Pro (Vendor: 057e Product: 2009)').model).toBe('switch_pro');
    expect(identifyGamepadFromId('Xbox 360 Controller (XInput STANDARD GAMEPAD)').model).toBe('xbox_360');
    expect(getButtonLabel('sl', 'nintendo')).toBe('SL');
    expect(getButtonLabel('sr', 'nintendo')).toBe('SR');
  });

  it('keeps each half visible without a picker and deduplicates only the authorized side', async () => {
    const pads = [
      pad(0x2067, 0, [0.001, 1], [2, 4, 6, 8, 15]),
      pad(0x2066, 1, [-1, 0.125], [1, 5, 6, 8, 12, 14]),
      pad(0x2007, 2, [0, 0, 1, -1, 1.28], [0, 7, 12, 15]),
    ];
    const { manager, hid } = setup(0x2066, pads);
    expect(manager.getConnectedControllers().map(s => s.identity.displayName)).toEqual([
      'Nintendo Joy-Con 2 (L)', 'Nintendo Joy-Con 2 (R)', 'Nintendo Joy-Con (R)',
    ]);
    expect(manager.getInputStateForSlot('gp-0')).toMatchObject({
      mapping: 'custom', lx: 0.001, ly: -1, rx: 0, ry: 0, l2: 0, r2: 0,
      buttons: { left: true, l1: true, create: true, touchpadClick: true, sl: true, c: false, ps: false },
    });
    expect(manager.getInputStateForSlot('gp-1')).toMatchObject({
      mapping: 'custom', lx: 0, ly: 0, rx: -1, ry: -0.125, l2: 0, r2: 1,
      buttons: { circle: true, options: true, ps: true, c: true, sr: true, left: false, sl: false },
    });
    expect(manager.getInputStateForSlot('gp-2')).toMatchObject({
      rx: 1, ry: -1, r2: 1, buttons: { cross: true, sr: true, c: false, ps: true },
    });
    expect(hid.requestDevice).not.toHaveBeenCalled();
    await manager.connect();
    expect(manager.getConnectedControllers().map(s => s.id)).toEqual(['hid-1', 'gp-0', 'gp-2']);
    await manager.disconnect();
    expect(manager.getConnectedControllers().map(s => s.id)).toEqual(['gp-0', 'gp-1', 'gp-2']);
  });

  it('reads and releases every right Joy-Con 2 button on SDL 0x05 without a picker', () => {
    const pads = [pad(0x2066, 0, [0, 0, 0, 0], [], 32)];
    const { manager, hid, usb } = setup(0x2066, pads);
    const keys: [number, ButtonName][] = [
      [0, 'square'], [1, 'triangle'], [2, 'cross'], [3, 'circle'], [4, 'sr'], [5, 'sl'],
      [6, 'r1'], [7, 'r2Btn'], [9, 'options'], [10, 'r3'], [12, 'ps'], [14, 'c'],
    ];
    for (const [bit, key] of keys) {
      for (const pressed of [true, false]) {
        pads[0] = pad(0x2066, 0, [0, 0, 0, 0], pressed ? [16 + bit] : [], 32);
        const state = manager.getInputStateForSlot('gp-0');
        expect(state.mapping).toBe('custom');
        expect(Object.keys(state.buttons).filter(k => state.buttons[k as ButtonName])).toEqual(pressed ? [key] : []);
        expect(state.r2).toBe(Number(pressed && bit === 7));
      }
    }
    expect(hid.requestDevice).not.toHaveBeenCalled();
    expect(usb.requestDevice).not.toHaveBeenCalled();
  });

  it('counts a right-side C press on 0x05 as activity for automatic player selection', () => {
    const pads = [pad(0x2067, 0, [0, 0], []), pad(0x2066, 1, [0, 0, 0, 0], [], 32)];
    const { manager } = setup(0x2066, pads);
    expect(manager.getConnectedControllers().map(s => s.lastActivityAt)).toEqual([0, 0]);
    pads[1] = pad(0x2066, 1, [0, 0, 0, 0], [30], 32);
    const [left, right] = manager.getConnectedControllers();
    expect(left.lastActivityAt).toBe(0);
    expect(right.lastActivityAt).toBeGreaterThan(0);
    expect(manager.getConnectedControllers()[1].lastActivityAt).toBe(right.lastActivityAt);
  });

  it('follows 0x08 to 0x05 and back when Windows retains values for the inactive report ID', () => {
    const pads = [pad(0x2066, 0, [-1, 0.5, 0, 0], [1, 5], 32)];
    const { manager } = setup(0x2066, pads);
    const read = () => manager.getInputStateForSlot('gp-0');
    expect(read()).toMatchObject({ rx: -1, ry: -0.5, r2: 1, buttons: { circle: true } });
    pads[0] = pad(0x2066, 0, [-1, 0.5, 0.25, -1], [1, 5, 16, 30], 32);
    expect(read()).toMatchObject({ rx: 0.25, ry: 1, r2: 0, buttons: { circle: false, square: true, c: true } });
    expect(read().buttons.c).toBe(true);
    pads[0] = pad(0x2066, 0, [0.75, -0.5, 0.25, -1], [16, 30], 32);
    expect(read()).toMatchObject({ rx: 0.75, ry: 0.5, r2: 0, buttons: { circle: false, square: false, c: false } });
  });

  it('keeps the left and right player numbers stable through a filtered right-side upgrade', async () => {
    const { manager, hid } = setup(0x2066, [pad(0x2066, 0, [0, 0], []), pad(0x2067, 1, [0, 0], [])]);
    const order = () => manager.getConnectedControllers().map(s => [s.playerNumber, s.identity.joyCon?.side]);
    expect(order()).toEqual([[1, 'left'], [2, 'right']]);
    expect(await manager.connect({ brand: 'nintendo', productId: 0xffff })).toBe(false);
    expect(hid.requestDevice).not.toHaveBeenCalled();
    await manager.connect({ brand: 'nintendo', productId: 0x2066 });
    expect(hid.requestDevice).toHaveBeenCalledWith({ filters: [{ vendorId: 0x057e, productId: 0x2066 }] });
    expect(manager.getActiveSlotId()).toBe('hid-1');
    expect(order()).toEqual([[1, 'left'], [2, 'right']]);
    await manager.disconnect();
    expect(manager.getActiveSlotId()).toBe('gp-0');
    expect(order()).toEqual([[1, 'left'], [2, 'right']]);
  });

  it('recognizes the simple HID hat and Chromium horizontal mapping without guessing other layouts', () => {
    const { manager } = setup(0x2006, [
      pad(0x2006, 0, [0.2, -0.5, 0, 0, 0, 0, 0, 0, 0, -5 / 7], [6, 13, 14]),
      pad(0x2006, 1, [-0.5, -0.2], [2, 3, 4, 6, 16], 17, 'standard'),
      pad(0x2007, 2, [1, 0.25], [0, 5, 7, 8, 10], 17, 'standard'),
      pad(0x2067, 3, [1, 1], [1], 14),
    ]);
    for (const slot of ['gp-0', 'gp-1']) {
      expect(manager.getInputStateForSlot(slot)).toMatchObject({
        lx: 0.2, ly: -0.5, l2: 1, buttons: { up: true, right: true, sl: true, touchpadClick: true, sr: false },
      });
    }
    expect(manager.getInputStateForSlot('gp-2')).toMatchObject({
      rx: 0.25, ry: -1, r2: 1, buttons: { circle: true, sr: true, r1: true, r3: true, cross: false },
    });
    expect(manager.getInputStateForSlot('gp-3').mapping).toBe('nonstandard');
  });

  it.each([0x2067, 0x2066])('matches all native and unified WebHID buttons on PID %i', async pid => {
    vi.useFakeTimers();
    const { manager, send, usb, device } = setup(pid);
    const left = pid === 0x2067;
    const nativeId = left ? 7 : 8;
    const keys: [ButtonName, number, number][] = left ? [
      ['down', 0, 16], ['right', 1, 18], ['left', 2, 19], ['up', 3, 17], ['l1', 4, 22],
      ['l2Btn', 5, 23], ['create', 6, 8], ['l3', 7, 11], ['touchpadClick', 8, 13], ['sr', 14, 20], ['sl', 15, 21],
    ] : [
      ['cross', 0, 2], ['circle', 1, 3], ['square', 2, 0], ['triangle', 3, 1], ['r1', 4, 6],
      ['r2Btn', 5, 7], ['options', 6, 9], ['r3', 7, 10], ['ps', 8, 12], ['c', 12, 14], ['sr', 14, 4], ['sl', 15, 5],
    ];
    await manager.connect();
    expect(await manager.startSwitch2ProUsb()).toBe(false);
    expect(usb.requestDevice).not.toHaveBeenCalled();
    expect(device.sendReport).not.toHaveBeenCalled();
    const data = new DataView(new ArrayBuffer(64), 1);
    send(left ? 8 : 7, data);
    send(9, data);
    send(nativeId, new DataView(new ArrayBuffer(8)));
    expect(manager.getCapabilityMatrix().standard_input.availability).toBe('configuration_required');
    for (const id of [nativeId, 5]) {
      const offset = id === 5 ? (left ? 10 : 13) : 5;
      data.setUint8(offset, 1);
      data.setUint16(offset + 1, 0xfff8, true);
      data.setUint8(1, 28);
      data.setUint8(8, 0x38);
      if (id === 5) {
        data.setUint32(42, 1, true);
        data.setInt16(52, 4096, true);
      } else {
        data.setUint8(left ? 14 : 15, 30);
        data.setInt16(left ? 41 : 42, 4096, true);
      }
      for (const [key, native, unified] of keys) {
        if (id === 5) data.setUint32(4, 1 << unified, true);
        else data.setUint16(2, 1 << native, true);
        send(id, data);
        const state = manager.getInputState();
        expect(Object.keys(state.buttons).filter(k => state.buttons[k as ButtonName])).toEqual([key]);
        expect(state).toMatchObject(left ? { lx: 1 / 2047, ly: -1, rx: 0, ry: 0 } : { lx: 0, ly: 0, rx: 1 / 2047, ry: -1 });
        expect(state.accel.y).toBe(1);
        expect(state.battery.known).toBe(id !== 5);
      }
    }
    expect(manager.getCapabilityMatrix().hd_rumble.availability).toBe('ready');
    const motor = { highAmp: 0.3, highFreqHz: 300 };
    expect(await manager.playSwitchHdRumble(left ? { left: motor } : { right: motor })).toBe(true);
    const [id, bytes] = device.sendReport.mock.calls[0];
    expect(id).toBe(1);
    expect(bytes.length).toBe(63);
    expect(bytes.slice(16).every(v => v === 0)).toBe(true);
    vi.advanceTimersByTime(800);
    expect(Array.from(device.sendReport.mock.calls[1][1].slice(1, 6))).toEqual([0x87, 1, 0x20, 0x11, 0]);
    expect(manager.getInputState().buttons.sl).toBe(false);
    expect(manager.getCapabilityMatrix().gyro.availability).not.toBe('ready');
  });

  it.each([0x2006, 0x2007])('reads original Joy-Con rail buttons and upright motion on PID %i', async pid => {
    const { manager, send } = setup(pid);
    await manager.connect();
    const data = new DataView(new ArrayBuffer(64), 1);
    const left = pid === 0x2006;
    data.setUint8(left ? 4 : 2, 0x30);
    for (let i = 0; i < 3; i++) data.setInt16(16 + i * 12, left ? 4096 : -4096, true);
    send(0x30, data);
    expect(manager.getInputState()).toMatchObject({
      buttons: { sl: true, sr: true, c: false }, accel: { y: 1 },
      ...(left ? { rx: 0, ry: 0 } : { lx: 0, ly: 0 }),
    });
    await manager.disconnect();
  });
});
