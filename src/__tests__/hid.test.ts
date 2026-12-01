import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DualSenseControllerManager,
  applyDeadzone,
  crc32WithSeed,
  encodeSwitchHdRumbleSide,
  encodeTriggerEffect,
  identifyGamepadFromId,
} from '../hid/index.js';

function referenceCrc32(bytes: number[]): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

describe('crc32WithSeed (DualSense Bluetooth 0x31 output report)', () => {
  it('produces the standard CRC-32 check value for "123456789"', () => {
    const rest = new TextEncoder().encode('3456789');
    expect(crc32WithSeed(0x31, 0x32, rest)).toBe(0xcbf43926);
  });

  it('equals CRC-32 over [0xA2, 0x31, ...payload]', () => {
    const payload = new Uint8Array(74);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 37 + 11) & 0xff;
    expect(crc32WithSeed(0xa2, 0x31, payload)).toBe(referenceCrc32([0xa2, 0x31, ...payload]));
    expect(crc32WithSeed(0xa2, 0x31, new Uint8Array())).toBe(referenceCrc32([0xa2, 0x31]));
  });
});

describe('encodeSwitchHdRumbleSide (Switch Pro HD Rumble)', () => {
  const NEUTRAL = [0x00, 0x01, 0x40, 0x40];

  it('returns the neutral off packet for missing or silent sides', () => {
    expect([...encodeSwitchHdRumbleSide()]).toEqual(NEUTRAL);
    expect([...encodeSwitchHdRumbleSide({ highFreqHz: 320, highAmp: 0, lowFreqHz: 160, lowAmp: 0.005 })]).toEqual(
      NEUTRAL
    );
  });

  it('returns a fresh copy so callers cannot corrupt the shared neutral packet', () => {
    const a = encodeSwitchHdRumbleSide();
    a[0] = 0xff;
    expect([...encodeSwitchHdRumbleSide()]).toEqual(NEUTRAL);
  });

  it('clamps amplitude at 0.85 to protect the LRAs', () => {
    const at = (amp: number) =>
      [...encodeSwitchHdRumbleSide({ highFreqHz: 320, highAmp: amp, lowFreqHz: 160, lowAmp: amp })];
    expect(at(1.0)).toEqual(at(0.85));
    expect(at(5)).toEqual(at(0.85));
    expect(at(0.5)).not.toEqual(at(0.85));
  });

  it('clamps frequencies to the supported band and ignores NaN', () => {
    const base = { highAmp: 0.5, lowAmp: 0.5 };
    expect([...encodeSwitchHdRumbleSide({ ...base, highFreqHz: 99999, lowFreqHz: 99999 })]).toEqual([
      ...encodeSwitchHdRumbleSide({ ...base, highFreqHz: 1252.6, lowFreqHz: 626.3 }),
    ]);
    expect([...encodeSwitchHdRumbleSide({ ...base, highFreqHz: NaN, lowFreqHz: NaN })]).toEqual([
      ...encodeSwitchHdRumbleSide({ ...base, highFreqHz: 320, lowFreqHz: 160 }),
    ]);
  });
});

describe('encodeTriggerEffect (DualSense adaptive triggers)', () => {
  const packForces = (forces: number[]) =>
    forces.reduce((acc, f, i) => (f > 0 ? acc + (f - 1) * 2 ** (3 * i) : acc), 0);

  it('encodes off as mode 0x05 with zeroed parameters', () => {
    expect([...encodeTriggerEffect({ type: 'off' })]).toEqual([0x05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('encodes feedback (0x21) with per-zone strength and clamps strength to 1..8', () => {
    const out = encodeTriggerEffect({ type: 'feedback', startZone: 3, strength: 99 });
    const active = 0b1111111000;
    const forceZones = packForces([0, 0, 0, 8, 8, 8, 8, 8, 8, 8]);
    expect(out[0]).toBe(0x21);
    expect(out[1] | (out[2] << 8)).toBe(active);
    expect(out[3] + out[4] * 2 ** 8 + out[5] * 2 ** 16 + out[6] * 2 ** 24).toBe(forceZones);
  });

  it('encodes weapon (0x25) start/end zones and strength', () => {
    const out = encodeTriggerEffect({ type: 'weapon', startZone: 2, endZone: 5, strength: 8 });
    expect([...out.slice(0, 4)]).toEqual([0x25, (1 << 2) | (1 << 5), 0, 7]);
  });

  it('encodes vibration (0x26) and clamps frequency to 255 Hz', () => {
    const out = encodeTriggerEffect({ type: 'vibration', startZone: 0, amplitude: 4, frequencyHz: 300 });
    expect(out[0]).toBe(0x26);
    expect(out[1] | (out[2] << 8)).toBe(0x3ff);
    expect(out[9]).toBe(255);
  });
});

describe('applyDeadzone', () => {
  it('zeroes values inside the threshold and rescales the rest to full range', () => {
    expect(applyDeadzone(0.05)).toBe(0);
    expect(applyDeadzone(-0.06)).toBe(0);
    expect(applyDeadzone(1)).toBe(1);
    expect(applyDeadzone(-1)).toBe(-1);
    expect(applyDeadzone(0.53, 0.06)).toBeCloseTo(0.5, 5);
  });
});

describe('identifyGamepadFromId', () => {
  it.each([
    ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'sony', 'dualsense'],
    ['DualSense Edge Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0df2)', 'sony', 'dualsense_edge'],
    ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)', 'sony', 'dualshock4'],
    ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox', 'xbox_series'],
    ['Xbox Wireless Controller (STANDARD GAMEPAD)', 'xbox', 'xbox_series'],
    ['045e-0b13-Xbox Wireless Controller', 'xbox', 'xbox_series'],
    ['054c-0ce6-DualSense Wireless Controller', 'sony', 'dualsense'],
    ['Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'xbox', 'xbox_360'],
    ['Pro Controller (STANDARD GAMEPAD Vendor: 2dc8 Product: 6006)', 'generic', 'generic'],
    ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'nintendo', 'switch_pro'],
    ['USB Gamepad (Vendor: 0079 Product: 0006)', 'generic', 'generic'],
    ['', 'none', 'none'],
  ])('%s -> %s/%s', (id, brand, model) => {
    const identity = identifyGamepadFromId(id);
    expect(identity.brand).toBe(brand);
    expect(identity.model).toBe(model);
  });
});

describe('DualSenseControllerManager multi-slot & resetTriggers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function createMockDualSenseDevice(transport: 'usb' | 'bluetooth') {
    const sent: Array<{ reportId: number; data: Uint8Array }> = [];
    const outputReportId = transport === 'usb' ? 0x02 : 0x31;
    const outputBytes = transport === 'usb' ? 47 : 77;
    const device = {
      opened: false,
      vendorId: 0x054c,
      productId: 0x0ce6,
      productName: `DualSense (${transport})`,
      collections: [
        {
          outputReports: [
            {
              reportId: outputReportId,
              items: [{ reportSize: 8, reportCount: outputBytes }],
            },
          ],
        },
      ],
      open: vi.fn(async () => {
        device.opened = true;
      }),
      close: vi.fn(async () => {
        device.opened = false;
      }),
      receiveFeatureReport: vi.fn(async () => {
        throw new Error('unsupported in mock');
      }),
      sendReport: vi.fn(async (reportId: number, data: BufferSource) => {
        const view = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        sent.push({ reportId, data: view.slice() });
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    return { device, sent };
  }

  it('targets triggers independently per slotId and clears all sessions on resetTriggers()', async () => {
    const usb = createMockDualSenseDevice('usb');
    const bt = createMockDualSenseDevice('bluetooth');

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usb.device, bt.device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();

    const slots = mgr.getConnectedControllers();
    expect(slots).toHaveLength(2);

    // Target P1 (USB) and P2 (BT) explicitly by slotId without switching active slot
    await mgr.setTriggers(
      { type: 'weapon', startZone: 2, endZone: 5, strength: 8 },
      { type: 'weapon', startZone: 2, endZone: 5, strength: 8 },
      slots[0].id
    );
    await mgr.setTriggers(
      { type: 'slope', startZone: 1, endZone: 9, startStrength: 1, endStrength: 8 },
      { type: 'slope', startZone: 1, endZone: 9, startStrength: 1, endStrength: 8 },
      slots[1].id
    );

    expect(usb.sent.at(-1)!.data[10]).toBe(0x25);
    expect(bt.sent.at(-1)!.data[2 + 10]).toBe(0x21);

    const ok = await mgr.resetTriggers();
    expect(ok).toBe(true);
    expect(usb.sent.at(-1)!.data[10]).toBe(0x05);
    expect(bt.sent.at(-1)!.data[2 + 10]).toBe(0x05);
  });

  it('rolls back cached outState trigger bytes when a subsequent setTriggers write rejects', async () => {
    const usb = createMockDualSenseDevice('usb');
    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usb.device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();

    expect(
      await mgr.setTriggers({ type: 'weapon', startZone: 2, endZone: 5, strength: 8 }, undefined)
    ).toBe(true);

    usb.device.sendReport.mockRejectedValueOnce(new Error('HID write rejected'));
    await expect(
      mgr.setTriggers(undefined, { type: 'slope', startZone: 1, endZone: 9, startStrength: 1, endStrength: 8 })
    ).rejects.toThrow('HID write rejected');

    expect(await mgr.setTriggers({ type: 'off' }, undefined)).toBe(true);
    const latest = usb.sent.at(-1)!;
    expect(latest.data[21]).toBe(0x05);
    expect(latest.data[10]).toBe(0x05);
  });
});
