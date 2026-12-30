import { afterEach, describe, expect, it, vi } from 'vitest';
import { DualSenseControllerManager, identifyGamepadFromId, type ButtonName } from '../hid/index.js';
import { getButtonLabel } from '../input/buttons.js';

const id = 'Switch 2 Pro Controller (Vendor: 057e Product: 2069)';
const buttons: [ButtonName, number, number][] = [
  ['square', 0, 2], ['triangle', 1, 3], ['cross', 2, 0], ['circle', 3, 1],
  ['r1', 6, 4], ['r2Btn', 7, 5], ['create', 8, 14], ['options', 9, 6],
  ['r3', 10, 7], ['l3', 11, 15], ['ps', 12, 16], ['touchpadClick', 13, 17],
  ['c', 14, 20], ['down', 16, 8], ['up', 17, 11], ['right', 18, 9], ['left', 19, 10],
  ['l1', 22, 12], ['l2Btn', 23, 13], ['paddleR', 24, 18], ['paddleL', 25, 19],
];

function packet(report: number, mask = 0) {
  // Exercise a nonzero byteOffset, as in an inputreport DataView.
  const data = new DataView(new ArrayBuffer(64), 1);
  data.setUint32(report === 5 ? 4 : 2, mask, true);
  const offset = report === 5 ? 10 : 5;
  for (const [i, value] of [0, 8, 128, 0, 8, 128].entries()) data.setUint8(offset + i, value);
  if (report === 9) data.setUint8(11, 0x38);
  return data;
}

function setup() {
  const pads: unknown[] = [];
  const device = Object.assign(new EventTarget(), {
    vendorId: 0x057e, productId: 0x2069, productName: 'Switch 2 Pro Controller', opened: false,
    collections: [{ outputReports: [{ reportId: 2, items: [{ reportSize: 8, reportCount: 63 }] }] }],
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    sendReport: vi.fn(async (_id: number, _data: Uint8Array) => {}),
    forget: vi.fn(async () => {}),
  });
  const send = (reportId: number, data = packet(reportId)) =>
    device.dispatchEvent(Object.assign(new Event('inputreport'), { reportId, data }));
  const hid = Object.assign(new EventTarget(), {
    requestDevice: vi.fn(async (_options: unknown) => [device]),
    getDevices: async () => [device],
  });
  let request = new Uint8Array(0);
  const usbDevice = {
    vendorId: 0x057e, productId: 0x2069,
    configuration: { interfaces: [
      { interfaceNumber: 0, alternate: { interfaceClass: 3, endpoints: [] } },
      { interfaceNumber: 1, alternate: { interfaceClass: 255, endpoints: [
        { type: 'bulk', direction: 'out', endpointNumber: 2 }, { type: 'bulk', direction: 'in', endpointNumber: 2 },
      ] } },
    ] },
    open: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    forget: vi.fn(async () => {}),
    claimInterface: vi.fn(async (_iface: number) => {}),
    transferOut: vi.fn(async (_ep: number, bytes: Uint8Array) => {
      request = new Uint8Array(bytes);
      if (bytes[0] === 3 && bytes[3] === 13) send(5);
      return { status: 'ok', bytesWritten: bytes.length };
    }),
    transferIn: vi.fn(async (_ep: number) => ({
      status: 'ok', data: new DataView(Uint8Array.from([request[0], 1, 0, request[3], 0, 0xf8, 0, 0]).buffer),
    })),
  };
  const usb = { requestDevice: vi.fn(async (_options: unknown) => usbDevice) };
  vi.stubGlobal('navigator', { hid, usb, getGamepads: () => pads });
  return { manager: new DualSenseControllerManager(), pads, hid, device, send, usb, usbDevice };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Switch 2 Pro USB', () => {
  it('keeps Switch Pro, Joy-Con and non-Nintendo lookalikes separate', () => {
    expect(identifyGamepadFromId(id).model).toBe('switch2_pro');
    expect(identifyGamepadFromId('57e-2069-Pro Controller').model).toBe('switch2_pro');
    expect(identifyGamepadFromId('Switch 2 Joy-Con (Vendor: 057e Product: 2067)').model).toBe('joycon');
    expect(identifyGamepadFromId('Switch 2 Pro (Vendor: 2dc8 Product: 2069)').model).toBe('generic');
    expect(getButtonLabel('paddleL', 'nintendo')).toBe('GL');
    expect(getButtonLabel('paddleR', 'nintendo')).toBe('GR');
    expect(getButtonLabel('c', 'nintendo')).toBe('C');
  });

  it('never starts USB or sends first-generation commands on attach, reconnect or disconnect', async () => {
    const { manager, device, hid, usb } = setup();
    await manager.connect({ brand: 'nintendo' });
    expect(hid.requestDevice.mock.calls[0][0]).toEqual({ filters: [
      { vendorId: 0x057e, productId: 0x2009 }, { vendorId: 0x057e, productId: 0x2069 },
      { vendorId: 0x057e, productId: 0x2006 }, { vendorId: 0x057e, productId: 0x2007 },
      { vendorId: 0x057e, productId: 0x2067 }, { vendorId: 0x057e, productId: 0x2066 },
    ] });
    await manager.reconnectAuthorized();
    expect(manager.hidDeviceCount).toBe(1);
    expect(manager.getInputState().identity).toMatchObject({ model: 'switch2_pro', transport: 'usb' });
    expect(manager.getCapabilityMatrix().standard_input.availability).toBe('configuration_required');
    expect(await manager.setPlayerLeds(1)).toBe(false);
    expect(await manager.playSwitchHdRumble({})).toBe(false);
    await manager.disconnect();
    expect(usb.requestDevice).not.toHaveBeenCalled();
    expect(device.sendReport).not.toHaveBeenCalled();
  });

  it.each([5, 9])('decodes every button independently and keeps raw 12-bit stick movement in report %i', async report => {
    const { manager, send } = setup();
    await manager.connect();
    const raw = vi.fn();
    manager.onRawInput(raw);
    send(0x21);
    send(0x30);
    send(report, new DataView(new ArrayBuffer(10)));
    send(report, packet(report, report === 5 ? 0x20 : 0xe00000));
    expect(raw).not.toHaveBeenCalled();
    for (const [name, bit5, bit9] of buttons) {
      send(report, packet(report, 1 << (report === 5 ? bit5 : bit9)));
      const snap = manager.getInputState();
      expect(Object.keys(snap.buttons).filter(k => snap.buttons[k as ButtonName])).toEqual([name]);
      expect(snap.l2).toBe(Number(name === 'l2Btn'));
      expect(snap.r2).toBe(Number(name === 'r2Btn'));
    }
    expect(raw).toHaveBeenCalledTimes(21);
    const data = packet(report);
    const offset = report === 5 ? 10 : 5;
    // +1 LSB, full up, full left, full down.
    for (const [i, v] of [1, 0xf8, 0xff, 0, 0, 0].entries()) data.setUint8(offset + i, v);
    send(report, data);
    expect(manager.getInputState()).toMatchObject({ lx: 1 / 2047, ly: -1, rx: -1, ry: 1 });
    expect(raw.mock.calls.at(-1)![0]).toMatchObject({ reportId: report, buttons: { paddleL: false, c: false } });
  });

  it('does not mix battery, motion or rate across report formats', async () => {
    vi.useFakeTimers();
    const { manager, send } = setup();
    await manager.connect();
    const pro = packet(9);
    pro.setUint8(1, (6 << 2) | 2);
    pro.setUint8(14, 30);
    pro.setInt16(41, 4096, true);
    for (let n = 0; n < 150; n++) {
      vi.advanceTimersByTime(4);
      send(9, pro);
    }
    expect(manager.getInputState()).toMatchObject({
      battery: { known: true, percent: 67, charging: true }, observedReportHz: 250, accel: { y: 1 },
    });
    const unified = packet(5);
    unified.setUint32(42, 1234, true);
    unified.setInt16(52, 4096, true);
    unified.setInt16(54, 8192, true);
    send(5, unified);
    expect(manager.getInputState()).toMatchObject({
      battery: { known: false }, observedReportHz: null, accel: { y: 1 }, gyro: { x: 1 },
    });
    expect(manager.getCapabilityMatrix().gyro.availability).toBe('ready');
    send(5, packet(5, 1 << 14));
    expect(manager.getInputState().buttons.c).toBe(true);
    expect(manager.getInputState().gyro.x).toBe(0);
    expect(manager.getCapabilityMatrix().gyro.availability).not.toBe('ready');
    vi.advanceTimersByTime(800);
    expect(manager.getCapabilityMatrix().standard_input.availability).toBe('configuration_required');
    expect(manager.getInputState().buttons.c).toBe(false);
    expect(manager.getInputState().connected).toBe(true);
    send(9);
    expect(manager.getCapabilityMatrix().standard_input.availability).toBe('ready');
  });

  it('recovers pitch from 0x09 sensor samples across the 12-bit time wrap', async () => {
    const { manager, send } = setup();
    await manager.connect();
    const data = packet(9);
    data.setUint8(14, 30);
    data.setUint8(19, 3);
    data.setUint32(20, 0x01000000 << 1, true);
    data.setUint32(24, 0x01000000, true);
    data.setUint32(27, 0x80000001, true);
    data.setUint16(15, 4094, true);
    send(9, data);
    const angle = 100 * Math.PI / 180 * 4 / 800;
    const z = Math.round((1 + Math.tan(angle / 2)) * 0x1ffffff / 2);
    data.setUint32(27, (z << 7) | 1, true);
    data.setUint16(15, 2, true);
    send(9, data);
    expect(manager.getInputState().gyro.x).toBeCloseTo(0.2, 4);
    expect(manager.getInputState().gyro.y).toBeCloseTo(0, 4);
    expect(manager.getInputState().gyro.z).toBeCloseTo(0, 4);
  });

  it('maps raw browser input only for the known layout and deduplicates it against WebHID', async () => {
    const { manager, pads } = setup();
    const pad = {
      id, connected: true, index: 0, mapping: '', axes: [0, 1, 0, -0.4, 0, -1],
      buttons: Array.from({ length: 21 }, (_, i) => ({ pressed: i === 13 || i >= 19, value: Number(i === 13 || i >= 19) })),
    };
    pads.push(pad);
    manager.getConnectedControllers();
    expect(manager.getInputState()).toMatchObject({
      mapping: 'custom', buttons: { c: true, paddleL: true, paddleR: false }, l2: 1, ly: -1, rx: -0.4, ry: 1,
    });
    pad.mapping = 'standard';
    expect(manager.getInputState()).toMatchObject({ mapping: 'standard', buttons: { paddleL: false, c: false } });
    pad.mapping = '';
    await manager.connect();
    expect(manager.getConnectedControllers().map(s => s.source)).toEqual(['webhid']);
    await manager.disconnect();
    expect(manager.getConnectedControllers().map(s => s.source)).toEqual(['gamepad']);
  });

  it('uses only the vendor interface on explicit USB start and releases it after streaming', async () => {
    const { manager, usb, usbDevice } = setup();
    await manager.connect();
    expect(await manager.startSwitch2ProUsb()).toBe(true);
    expect(usb.requestDevice).toHaveBeenCalledWith({ filters: [{ vendorId: 0x057e, productId: 0x2069 }] });
    expect(usbDevice.claimInterface).toHaveBeenCalledWith(1);
    const commands = usbDevice.transferOut.mock.calls.map(([ep, bytes]) => [ep, bytes[0], bytes[3]]);
    expect(commands).toEqual([[2,7,1], [2,12,2], [2,17,1], [2,10,8], [2,12,4], [2,1,12], [2,1,1], [2,3,10], [2,3,13], [2,12,4]]);
    expect(usbDevice.close).toHaveBeenCalledOnce();
    expect(manager.getCapabilityMatrix().standard_input.availability).toBe('ready');
    await manager.startSwitch2ProUsb();
    expect(usb.requestDevice).toHaveBeenCalledOnce();
    await manager.disconnect(undefined, { forget: true });
    expect(usbDevice.forget).toHaveBeenCalledOnce();
  });

  it('aborts on rejected USB setup, releases the interface and allows retry', async () => {
    const { manager, usbDevice } = setup();
    await manager.connect();
    usbDevice.transferIn.mockResolvedValueOnce({ status: 'stall', data: new DataView(new ArrayBuffer(0)) });
    await expect(manager.startSwitch2ProUsb()).rejects.toThrow();
    expect(usbDevice.transferOut).toHaveBeenCalledOnce();
    expect(usbDevice.close).toHaveBeenCalledOnce();
    expect(await manager.startSwitch2ProUsb()).toBe(true);
  });

  it('closes stalled transfers and never configures a different device', async () => {
    vi.useFakeTimers();
    const { manager, usbDevice } = setup();
    await manager.connect();
    usbDevice.productId = 0x2009;
    expect(await manager.startSwitch2ProUsb()).toBe(false);
    expect(usbDevice.open).not.toHaveBeenCalled();
    usbDevice.productId = 0x2069;
    usbDevice.transferIn.mockImplementationOnce(() => new Promise(() => {}));
    const timeout = expect(manager.startSwitch2ProUsb()).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(3100);
    await timeout;
    expect(usbDevice.close).toHaveBeenCalledOnce();
    expect(usbDevice.transferOut).toHaveBeenCalledOnce();
  });

  it('drops late input and pending USB setup after hot unplug', async () => {
    const { manager, hid, device, usbDevice, send } = setup();
    await manager.connect();
    const started = manager.startSwitch2ProUsb();
    hid.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    expect(await started).toBe(false);
    expect(usbDevice.open).not.toHaveBeenCalled();
    send(5);
    expect(manager.hidDeviceCount).toBe(0);
    expect(manager.getInputState().connected).toBe(false);
  });

  it('caps the drive and returns both 0x02 motor blocks to neutral on stop and exit', async () => {
    vi.useFakeTimers();
    const { manager, device, send } = setup();
    await manager.connect();
    send(5);
    const left = { highFreqHz: 320, lowFreqHz: 160, highAmp: 5, lowAmp: 5 };
    expect(await manager.playSwitchHdRumble({ left, durationMs: 60 })).toBe(true);
    const [report, bytes] = device.sendReport.mock.calls[0];
    expect(report).toBe(2);
    expect(bytes.length).toBe(63);
    const magnitude = (b: Uint8Array, at: number) =>
      ((b[at+2] >> 2) | ((b[at+3] & 15) << 6)) + ((b[at+4] >> 6) | (b[at+5] << 2));
    expect(magnitude(bytes, 0)).toBeGreaterThan(0);
    expect(magnitude(bytes, 0)).toBeLessThanOrEqual(0.85 * 1023);
    expect(magnitude(bytes, 16)).toBe(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(magnitude(device.sendReport.mock.calls.at(-1)![1], 0)).toBe(0);
    await manager.playSwitchHdRumble({ right: left });
    manager.emergencyReset();
    const neutral = device.sendReport.mock.calls.at(-1)![1];
    for (const at of [0, 16]) expect([...neutral.slice(at + 1, at + 6)]).toEqual([0x87, 1, 0x20, 0x11, 0]);
    expect(device.sendReport.mock.calls.every(([id]) => id === 2)).toBe(true);
  });
});
