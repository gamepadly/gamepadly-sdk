import { createControllerTelemetry } from '../diagnostics/index.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DUALSENSE_SPEAKER_PREAMP,
  DEFAULT_DUALSENSE_SPEAKER_VOLUME,
  DualSenseControllerManager,
  applyDeadzone,
  crc32WithSeed,
  encodeSwitchHdRumbleSide,
  encodeTriggerEffect,
  identifyGamepadFromId,
  GYRO_NORM_DEG_PER_SEC,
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
    expect([...encodeSwitchHdRumbleSide({ highFreqHz: 320, highAmp: NaN, lowFreqHz: 160, lowAmp: NaN })]).toEqual(
      NEUTRAL
    );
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
    ['DUALSHOCK 4 USB Wireless Adaptor (STANDARD GAMEPAD Vendor: 054c Product: 0ba0)', 'sony', 'dualshock4'],
    ['Sony Unknown Pad (STANDARD GAMEPAD Vendor: 054c Product: 9999)', 'sony', 'generic'],
    ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox', 'xbox_series'],
    ['Xbox One S Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)', 'xbox', 'xbox_one'],
    ['Xbox Wireless Controller (STANDARD GAMEPAD)', 'xbox', 'xbox_series'],
    ['045e-0b13-Xbox Wireless Controller', 'xbox', 'xbox_series'],
    ['054c-0ce6-DualSense Wireless Controller', 'sony', 'dualsense'],
    ['54c-ce6-Wireless Controller', 'sony', 'dualsense'],
    ['54c-df2-Wireless Controller', 'sony', 'dualsense_edge'],
    ['54c-9cc-Wireless Controller', 'sony', 'dualshock4'],
    ['54c-5c4-Wireless Controller', 'sony', 'dualshock4'],
    ['45e-2ea-Microsoft X-Box One S pad', 'xbox', 'xbox_one'],
    ['45e-b13-Xbox Wireless Controller', 'xbox', 'xbox_series'],
    ['45e-b05-Xbox Elite Wireless Controller', 'xbox', 'xbox_series'],
    ['45e-28e-Controller', 'xbox', 'xbox_360'],
    ['Microsoft X-Box One pad', 'xbox', 'xbox_one'],
    ['57e-2009-Pro Controller', 'nintendo', 'switch_pro'],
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

  it('parses DualSense Mute & DualSense Edge Fn/Back Paddle bits and writes player/mute LEDs', async () => {
    const usb = createMockDualSenseDevice('usb');
    usb.device.productId = 0x0df2;
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    usb.device.addEventListener = vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
      if (type === 'inputreport') inputCb = cb;
    });

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usb.device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();

    expect(inputCb).not.toBeNull();
    const raw = new Uint8Array(48);
    raw[0] = 128;
    raw[1] = 128;
    raw[2] = 128;
    raw[3] = 128;
    raw[7] = 0x08; // neutral D-pad
    raw[9] = 0x04 | 0x10 | 0x20 | 0x40 | 0x80; // mute + fnL + fnR + paddleL + paddleR
    inputCb!({ reportId: 0x01, data: new DataView(raw.buffer) });

    const snap = mgr.getInputState();
    expect(snap.identity.model).toBe('dualsense_edge');
    expect(snap.buttons.mute).toBe(true);
    expect(snap.buttons.fnL).toBe(true);
    expect(snap.buttons.fnR).toBe(true);
    expect(snap.buttons.paddleL).toBe(true);
    expect(snap.buttons.paddleR).toBe(true);

    expect(await mgr.setPlayerLeds(0x1f)).toBe(true);
    expect(usb.sent.at(-1)!.data[43]).toBe(0x1f);

    expect(await mgr.setMuteLed('pulse')).toBe(true);
    const mutePkt = usb.sent.at(-1)!.data;
    expect(mutePkt[1] & 0x01).toBe(0x01);
    expect(mutePkt[8]).toBe(0x02);

    // Battery byte at USB offset 52: state=2 (full) reports 100%
    const battRaw = new Uint8Array(63);
    battRaw[0] = 128;
    battRaw[1] = 128;
    battRaw[2] = 128;
    battRaw[3] = 128;
    battRaw[7] = 0x08;
    battRaw[52] = (2 << 4) | 8; // full state with level 8 -> clamped to 100%
    inputCb!({ reportId: 0x01, data: new DataView(battRaw.buffer) });
    expect(mgr.getInputState().battery).toEqual({
      percent: 100,
      charging: false,
      full: true,
      known: true,
    });
  });

  it('extracts Gamepad API productId when exposed and leaves XInput productId undefined', () => {
    const chromeXbox = identifyGamepadFromId('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)');
    expect(chromeXbox.vendorId).toBe(0x045e);
    expect(chromeXbox.productId).toBe(0x0b13);

    const xinput360 = identifyGamepadFromId('Xbox 360 Controller (XInput STANDARD GAMEPAD)');
    expect(xinput360.vendorId).toBe(0x045e);
    expect(xinput360.productId).toBeUndefined();

    const genericPad = identifyGamepadFromId('8BitDo Ultimate (Vendor: 2dc8 Product: 3106)');
    expect(genericPad.vendorId).toBe(0x2dc8);
    expect(genericPad.productId).toBe(0x3106);

    const firefoxDualSense = identifyGamepadFromId('54c-ce6-Wireless Controller');
    expect(firefoxDualSense.vendorId).toBe(0x054c);
    expect(firefoxDualSense.productId).toBe(0x0ce6);
    expect(firefoxDualSense.model).toBe('dualsense');
  });

  it('requests and parses Switch Pro firmware version from read-only subcommand 0x02', async () => {
    const sent: Array<{ reportId: number; data: Uint8Array }> = [];
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    const swDevice = {
      vendorId: 0x057e,
      productId: 0x2009,
      productName: 'Pro Controller',
      opened: false,
      collections: [
        {
          outputReports: [
            { reportId: 0x01, items: [{ reportSize: 8, reportCount: 48 }] },
            { reportId: 0x10, items: [{ reportSize: 8, reportCount: 9 }] },
            { reportId: 0x80, items: [{ reportSize: 8, reportCount: 1 }] },
          ],
          inputReports: [{ reportId: 0x30 }, { reportId: 0x21 }],
          featureReports: [],
        },
      ],
      open: vi.fn(async () => {
        swDevice.opened = true;
      }),
      close: vi.fn(async () => {
        swDevice.opened = false;
      }),
      sendReport: vi.fn(async (reportId: number, data: BufferSource) => {
        const bytes =
          data instanceof Uint8Array
            ? new Uint8Array(data)
            : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        sent.push({ reportId, data: bytes });
      }),
      addEventListener: vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
        if (type === 'inputreport') inputCb = cb;
      }),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [swDevice]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();

    expect(sent.some((p) => p.reportId === 0x01 && p.data[9] === 0x02)).toBe(true);
    expect(inputCb).not.toBeNull();

    const reply = new Uint8Array(48);
    reply[1] = (4 << 5); // 100% battery
    reply[12] = 0x82; // ACK
    reply[13] = 0x02; // subcmd 0x02
    reply[14] = 3; // major
    reply[15] = 48; // minor
    reply[16] = 3; // Pro Controller
    inputCb!({ reportId: 0x21, data: new DataView(reply.buffer) });

    expect(mgr.firmwareInfo?.fwVersionHex).toBe('v3.48');
    expect(mgr.getInputState().identity.firmwareInfo?.fwVersionHex).toBe('v3.48');

    // Verify Switch Pro 0x30 6-axis IMU maps (+X forward, +Y left, +Z up) into canonical
    // DualSense/SDL3 frame (+X right, +Y up, +Z toward player): (-Pro1.Y, +Pro1.Z, -Pro1.X).
    // Gyro uses LSM6DS3 70 mdps/LSB (13371 / 936 ≈ 14.2842 LSB/(°/s) -> ~7142.1 LSB per 500 °/s).
    const swLsbPer500 = 500 * (13371 / 936);
    const report30 = new Uint8Array(48);
    const dv = new DataView(report30.buffer);
    for (let s = 0; s < 3; s++) {
      const base = 12 + s * 12;
      dv.setInt16(base + 0, -2048, true); // Pro1 Ax = -0.5g (nose up -> canonical +az = +0.5)
      dv.setInt16(base + 2, 2048, true);  // Pro1 Ay = +0.5g (tilted right -> canonical -ax = -0.5)
      dv.setInt16(base + 4, 4096, true);  // Pro1 Az = +1.0g (up -> canonical +ay = +1.0)
      dv.setInt16(base + 6, Math.round(swLsbPer500 * 0.5), true);   // Pro1 Gx = +250°/s -> canonical -gz = -0.5
      dv.setInt16(base + 8, -Math.round(swLsbPer500 * 0.5), true);  // Pro1 Gy = -250°/s -> canonical +gx = +0.5
      dv.setInt16(base + 10, Math.round(swLsbPer500 * 0.25), true); // Pro1 Gz = +125°/s -> canonical +gy = +0.25
    }
    inputCb!({ reportId: 0x30, data: dv });
    const imuState = mgr.getInputState();
    expect(imuState.accel.x).toBeCloseTo(-0.5, 4);
    expect(imuState.accel.y).toBeCloseTo(1.0, 4);
    expect(imuState.accel.z).toBeCloseTo(0.5, 4);
    expect(imuState.gyro.x).toBeCloseTo(0.5, 3);
    expect(imuState.gyro.y).toBeCloseTo(0.25, 3);
    expect(imuState.gyro.z).toBeCloseTo(-0.5, 3);
  });

  it('uses balanced DualSense speaker volume & preamp defaults on setAudioConfig()', async () => {
    const { device, sent } = createMockDualSenseDevice('usb');
    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();
    sent.length = 0;

    await mgr.setAudioConfig({ audioRoute: 'speaker' });
    const audioPkt = sent.find((p) => p.reportId === 0x02);
    expect(audioPkt).toBeDefined();
    expect(audioPkt!.data[5]).toBe(DEFAULT_DUALSENSE_SPEAKER_VOLUME);
    expect(audioPkt!.data[37] & 0x07).toBe(DEFAULT_DUALSENSE_SPEAKER_PREAMP);
    expect(DEFAULT_DUALSENSE_SPEAKER_VOLUME).toBe(0x58);
    expect(DEFAULT_DUALSENSE_SPEAKER_PREAMP).toBe(5);
  });

  it('halts DualSense legacy rumble with flag0 0x03 on emergencyReset, stopGamepadRumble, and overlapping pulses', async () => {
    vi.useFakeTimers();
    try {
      const { device, sent } = createMockDualSenseDevice('usb');
      vi.stubGlobal('navigator', {
        hid: {
          getDevices: vi.fn(async () => [device]),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      });

      const mgr = new DualSenseControllerManager();
      await mgr.reconnectAuthorized();
      sent.length = 0;

      // Overlapping pulse resolves the superseded promise instead of hanging
      const first = mgr.pulseLegacyRumble(200, 180, 400);
      await Promise.resolve();
      const second = mgr.pulseLegacyRumble(120, 90, 400);
      expect(await first).toBe(false);

      // emergencyReset() cancels the timer, settles the pending promise, and sends flag0 |= 0x03 with 0,0 motors
      sent.length = 0;
      mgr.emergencyReset();
      expect(await second).toBe(false);
      const resetPkt = sent.at(-1)!;
      expect(resetPkt.reportId).toBe(0x02);
      expect(resetPkt.data[0] & 0x03).toBe(0x03);
      expect(resetPkt.data[2]).toBe(0);
      expect(resetPkt.data[3]).toBe(0);
      expect(resetPkt.data[10]).toBe(0x05);
      expect(resetPkt.data[44]).toBe(23);

      // Advancing past original duration emits no stray timer reports
      const afterResetCount = sent.length;
      await vi.advanceTimersByTimeAsync(500);
      expect(sent.length).toBe(afterResetCount);

      // stopGamepadRumble() also stops active DualSense legacy rumble mid-pulse
      const third = mgr.pulseLegacyRumble(180, 160, 400);
      await Promise.resolve();
      sent.length = 0;
      mgr.stopGamepadRumble();
      expect(await third).toBe(false);
      await Promise.resolve();
      expect(sent.some((p) => (p.data[0] & 0x03) === 0x03 && p.data[2] === 0 && p.data[3] === 0)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('coalesces concurrent attachDevice calls for the same physical WebHID device', async () => {
    const { device } = createMockDualSenseDevice('usb');
    let finishOpen!: () => void;
    device.open = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishOpen = () => {
            device.opened = true;
            resolve();
          };
        })
    );

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    const p1 = mgr.reconnectAuthorized();
    const p2 = mgr.reconnectAuthorized();
    await Promise.resolve();
    finishOpen();
    expect(await Promise.all([p1, p2])).toEqual([true, true]);

    expect(mgr.hidDeviceCount).toBe(1);
    expect(device.open).toHaveBeenCalledTimes(1);
    expect(device.addEventListener).toHaveBeenCalledTimes(1);
  });

  it('disconnect() without slotId falls back to an open WebHID session when a Gamepad API slot is active', async () => {
    const { device } = createMockDualSenseDevice('usb');
    const xboxPad = {
      index: 0,
      id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
    };

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      getGamepads: () => [xboxPad],
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();
    expect(mgr.setActiveSlot('gp-0')).toBe(true);
    expect(mgr.hidDeviceCount).toBe(1);

    await mgr.disconnect();
    expect(mgr.hidDeviceCount).toBe(0);
    expect(device.close).toHaveBeenCalledTimes(1);
  });

  it('parses DualSense Feature 0x20 at offsets 23/27, calibrates gyro via Feature 0x05, keeps accel unclipped, and filters battery error states', async () => {
    const usb = createMockDualSenseDevice('usb');
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    usb.device.addEventListener = vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
      if (type === 'inputreport') inputCb = cb;
    });

    // Feature 0x20 layout after report ID (64B total USB report): [0..10] date, [11..18] time, [19..20] fw_type, [21..22] sw_series, [23..26] hw_info, [27..30] fw_ver
    const feat20 = new Uint8Array(64);
    feat20[0] = 0x20;
    const enc = new TextEncoder();
    feat20.set(enc.encode('Jul 04 2025'), 1);
    feat20.set(enc.encode('12:34:56'), 12);
    const dv20 = new DataView(feat20.buffer);
    dv20.setUint32(1 + 23, 0x03110011, true);
    dv20.setUint32(1 + 27, 0x00040520, true);

    // Feature 0x05 layout (41B with report ID 0x05, per Linux hid-playstation.c):
    // [0..5] bias (enters sensitivity denominator only, bias stays 0), [6..17] +/-, [18..21] speed +/-
    // Include gyro_pitch_bias = 5 to verify both 41B (with ID) and 40B (without ID) avoid byte-shift collision.
    const feat05 = new Uint8Array(41);
    feat05[0] = 0x05;
    const dv05 = new DataView(feat05.buffer);
    dv05.setInt16(1 + 22, 8100, true); // ±1g reference, 100 counts of bias
    dv05.setInt16(1 + 24, -7900, true);
    dv05.setInt16(1 + 0, 5, true);      // pitch bias = 5
    dv05.setInt16(1 + 2, -10, true);    // yaw bias = -10
    dv05.setInt16(1 + 4, 15, true);     // roll bias = 15
    dv05.setInt16(1 + 6, 8645, true);   // pitch plus -> |8645-5|+|−8635-5| = 17280 (16 LSB/deg/s)
    dv05.setInt16(1 + 8, -8635, true);  // pitch minus
    dv05.setInt16(1 + 10, 9170, true);  // yaw plus -> |9170-(-10)|+|-9190-(-10)| = 18360 (17 LSB/deg/s)
    dv05.setInt16(1 + 12, -9190, true); // yaw minus
    dv05.setInt16(1 + 14, 8655, true);  // roll plus -> 17280 (16 LSB/deg/s)
    dv05.setInt16(1 + 16, -8625, true); // roll minus
    dv05.setInt16(1 + 18, 540, true);   // speed plus (540 deg/s)
    dv05.setInt16(1 + 20, 540, true);   // speed minus (540 deg/s) -> speed2x = 1080

    usb.device.receiveFeatureReport = vi.fn(async (id: number) => {
      if (id === 0x20) return new DataView(feat20.buffer);
      if (id === 0x05) return new DataView(feat05.buffer);
      throw new Error('unexpected feature report');
    });

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usb.device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();

    expect(mgr.firmwareInfo?.buildDate).toBe('Jul 04 2025');
    expect(mgr.firmwareInfo?.buildTime).toBe('12:34:56');
    expect(mgr.firmwareInfo?.hwInfoHex).toBe('0x03110011');
    expect(mgr.firmwareInfo?.fwVersionHex).toBe('0x00040520');
    expect(GYRO_NORM_DEG_PER_SEC).toBe(500);

    // First send valid 80% battery, then an error code 0x0a -> percent must reset to 0 and known to false
    const raw = new Uint8Array(63);
    raw[0] = 128;
    raw[1] = 128;
    raw[2] = 128;
    raw[3] = 128;
    raw[7] = 0x08;
    const dv = new DataView(raw.buffer);
    raw[52] = (0 << 4) | 7; // discharging 75%
    inputCb!({ reportId: 0x01, data: dv });
    expect(mgr.getInputState().battery.known).toBe(true);
    expect(mgr.getInputState().battery.percent).toBe(75);

    // Gyro: raw 0 stays 0 (no phantom -bias offset), raw 8500 on yaw (17 LSB/deg/s) -> +1.0 (500 deg/s)
    dv.setInt16(15, 0, true);
    dv.setInt16(17, 8500, true);
    dv.setInt16(19, 8000, true); // 16 LSB/deg/s -> +1.0 (500 deg/s)
    dv.setInt16(21, 4100, true);
    dv.setInt16(23, 16384, true); // accelY = +2.0g (must NOT clip to 1.0)
    dv.setInt16(25, -12288, true); // accelZ = -1.5g
    raw[52] = (0x0a << 4) | 7; // battery voltage/temp error state -> known: false, percent: 0

    const rawEvents: Array<{ slotId: string; now: number; buttons: Record<string, boolean> }> = [];
    const unsub = mgr.onRawInput((ev) => rawEvents.push({ slotId: ev.slotId, now: ev.now, buttons: { ...ev.buttons } }));
    const rawRefs: Array<Readonly<Record<string, boolean>>> = [];
    const unsubRef = mgr.onRawInput((ev) => rawRefs.push(ev.buttons));
    raw[8] = 0x02; // R1 pressed
    inputCb!({ reportId: 0x01, data: dv });
    raw[8] = 0x00; // R1 released -> prior rawRefs[0].r1 must stay true (shallow copy, not mutated in place)
    inputCb!({ reportId: 0x01, data: dv });
    unsub();
    unsubRef();

    const snap = mgr.getInputState();
    expect(snap.gyro.x).toBe(0);
    expect(snap.gyro.y).toBeCloseTo(1.0, 4);
    expect(snap.gyro.z).toBeCloseTo(1.0, 4);
    expect(snap.accel.x).toBeCloseTo(0.5, 5);
    expect(snap.accel.y).toBeCloseTo(2.0, 5);
    expect(snap.accel.z).toBeCloseTo(-1.5, 5);
    expect(snap.battery).toEqual({ percent: 0, charging: false, full: false, known: false });
    expect(rawEvents).toHaveLength(2);
    expect(rawEvents[0].buttons.r1).toBe(true);
    expect(rawRefs[0].r1).toBe(true);

    // Also verify a 40-byte Feature 0x05 (ID stripped) starting with gyro_pitch_bias === 5 (0x05 0x00) does NOT shift offsets
    const usbNoId = createMockDualSenseDevice('usb');
    let inputCb2: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    usbNoId.device.addEventListener = vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
      if (type === 'inputreport') inputCb2 = cb;
    });
    const feat05NoId = feat05.slice(1); // 40 bytes, byte[0] === 0x05 (low byte of pitchBias=5)
    usbNoId.device.receiveFeatureReport = vi.fn(async (id: number) => {
      if (id === 0x05) return new DataView(feat05NoId.buffer);
      throw new Error('unexpected');
    });
    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usbNoId.device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    const mgr2 = new DualSenseControllerManager();
    await mgr2.reconnectAuthorized();
    inputCb2!({ reportId: 0x01, data: dv });
    expect(mgr2.getInputState().gyro.y).toBeCloseTo(1.0, 4);
    expect(mgr2.getInputState().gyro.z).toBeCloseTo(1.0, 4);
  });

  it('separates Bluetooth simple and enhanced layouts and ignores late simple frames', async () => {
    const { device } = createMockDualSenseDevice('bluetooth');
    let report!: (e: { reportId: number; data: DataView }) => void;
    device.addEventListener = vi.fn((type: string, cb: typeof report) => {
      if (type === 'inputreport') report = cb;
    });
    vi.stubGlobal('navigator', { hid: { getDevices: async () => [device], addEventListener: vi.fn() } });
    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();
    const simple = { reportId: 1, data: new DataView(Uint8Array.of(0, 128, 255, 128, 0x28, 0, 0xfc, 128, 255).buffer) };
    report(simple);
    expect(mgr.getInputState()).toMatchObject({
      lx: -1, ly: 0, rx: 1, ry: 0, l2: 128 / 255, r2: 1, buttons: { cross: true, mute: false },
    });
    const enhanced = new Uint8Array(77);
    enhanced.fill(128, 1, 5);
    enhanced[8] = 8;
    report({ reportId: 0x31, data: new DataView(enhanced.buffer) });
    report(simple);
    expect(mgr.getInputState()).toMatchObject({ lx: 0, r2: 0, buttons: { cross: false } });
  });

  it('computes time-windowed observedReportHz, resets cleanly across gaps, and nulls stale rate after 600ms', async () => {
    const usb = createMockDualSenseDevice('usb');
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    usb.device.addEventListener = vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
      if (type === 'inputreport') inputCb = cb;
    });

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usb.device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    let fakeNow = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);
    try {
      const mgr = new DualSenseControllerManager();
      await mgr.reconnectAuthorized();

      const raw = new Uint8Array(48);
      raw[0] = 128;
      raw[1] = 128;
      raw[2] = 128;
      raw[3] = 128;
      raw[7] = 0x08;
      const dv = new DataView(raw.buffer);

      // Feed 21 packets spaced 4ms apart (250 Hz over 80ms)
      for (let i = 0; i <= 20; i++) {
        fakeNow = 1000 + i * 4;
        inputCb!({ reportId: 0x01, data: dv });
      }
      expect(mgr.getInputState().observedReportHz).toBe(250);

      // Silence for 700ms (> 600ms stale threshold) -> observedReportHz resets to null
      fakeNow += 700;
      expect(mgr.getInputState().observedReportHz).toBeNull();
      expect(mgr.getConnectedControllers()[0].observedReportHz).toBeNull();

      // Resuming after a >250ms gap starts a fresh window without dragging down the rate
      for (let i = 0; i <= 10; i++) {
        fakeNow += 8; // 125 Hz over 80ms
        inputCb!({ reportId: 0x01, data: dv });
      }
      expect(mgr.getInputState().observedReportHz).toBe(125);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('prefers Switch Pro user SPI 0x8010 over factory 0x603D per stick, applies 0x6020 IMU bias, and resolves via 0x21 ACK', async () => {
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    const packStick = (
      xMaxAbove: number,
      yMaxAbove: number,
      xCenter: number,
      yCenter: number,
      xMinBelow: number,
      yMinBelow: number
    ) => [
      xMaxAbove & 0xff,
      ((yMaxAbove & 0x0f) << 4) | ((xMaxAbove >> 8) & 0x0f),
      (yMaxAbove >> 4) & 0xff,
      xCenter & 0xff,
      ((yCenter & 0x0f) << 4) | ((xCenter >> 8) & 0x0f),
      (yCenter >> 4) & 0xff,
      xMinBelow & 0xff,
      ((yMinBelow & 0x0f) << 4) | ((xMinBelow >> 8) & 0x0f),
      (yMinBelow >> 4) & 0xff,
    ];
    const packRightStick = (
      xCenter: number,
      yCenter: number,
      xMinBelow: number,
      yMinBelow: number,
      xMaxAbove: number,
      yMaxAbove: number
    ) => [
      xCenter & 0xff,
      ((yCenter & 0x0f) << 4) | ((xCenter >> 8) & 0x0f),
      (yCenter >> 4) & 0xff,
      xMinBelow & 0xff,
      ((yMinBelow & 0x0f) << 4) | ((xMinBelow >> 8) & 0x0f),
      (yMinBelow >> 4) & 0xff,
      xMaxAbove & 0xff,
      ((yMaxAbove & 0x0f) << 4) | ((xMaxAbove >> 8) & 0x0f),
      (yMaxAbove >> 4) & 0xff,
    ];

    const swDevice = {
      vendorId: 0x057e,
      productId: 0x2009,
      productName: 'Pro Controller',
      opened: false,
      collections: [
        {
          outputReports: [
            { reportId: 0x01, items: [{ reportSize: 8, reportCount: 48 }] },
            { reportId: 0x10, items: [{ reportSize: 8, reportCount: 9 }] },
            { reportId: 0x80, items: [{ reportSize: 8, reportCount: 1 }] },
          ],
          inputReports: [{ reportId: 0x30 }, { reportId: 0x21 }],
          featureReports: [],
        },
      ],
      open: vi.fn(async () => {
        swDevice.opened = true;
      }),
      close: vi.fn(async () => {
        swDevice.opened = false;
      }),
      sendReport: vi.fn(async (reportId: number, data: BufferSource) => {
        if (reportId !== 0x01 || !inputCb) return;
        const bytes = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        const subcmd = bytes[9];
        const reply = new Uint8Array(48);
        reply[12] = 0x80;
        reply[13] = subcmd;
        if (subcmd === 0x02) {
          reply[14] = 3;
          reply[15] = 48;
        } else if (subcmd === 0x10) {
          const addr = bytes[10] | (bytes[11] << 8);
          const len = bytes[14];
          reply[12] = 0x90;
          reply[14] = bytes[10];
          reply[15] = bytes[11];
          reply[16] = bytes[12];
          reply[17] = bytes[13];
          reply[18] = len;
          if (addr === 0x8010) {
            // Valid user calibration on LEFT stick only (center 2200, range 1000); right magic is 0xFF
            reply[19] = 0xb2;
            reply[20] = 0xa1;
            reply.set(packStick(1000, 1000, 2200, 2000, 1000, 1000), 21);
            reply.fill(0xff, 30, 41);
          } else if (addr === 0x603d) {
            // Factory calibration: left center 2048, right center 1900 (range 1000)
            reply.set(packStick(1000, 1000, 2048, 2048, 1000, 1000), 19);
            reply.set(packRightStick(1900, 2048, 1000, 1000, 1000, 1000), 28);
          } else if (addr === 0x6020) {
            // Factory IMU gyro offset at bytes 31..36 (SPI 0x602C..0x6031) & scale coeff at bytes 37..42 (SPI 0x6032..0x6037)
            const rdv = new DataView(reply.buffer);
            rdv.setInt16(31, 40, true);
            rdv.setInt16(33, -60, true);
            rdv.setInt16(35, 80, true);
            rdv.setInt16(37, 14040, true); // denom = 14000 -> 936/14000 deg/s/LSB -> 500 deg/s = 7478.63 LSB
            rdv.setInt16(39, 13311, true); // denom = 13371 -> default 7142.1 LSB
            rdv.setInt16(41, 13451, true); // denom = 13371 -> default 7142.1 LSB
          }
        }
        queueMicrotask(() => inputCb?.({ reportId: 0x21, data: new DataView(reply.buffer) }));
      }),
      addEventListener: vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
        if (type === 'inputreport') inputCb = cb;
      }),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [swDevice]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();

    // Feed a bogus NACK (byte12 = 0x00) for 0x6020 -> must NOT overwrite calibrated gyroBias
    const nackReply = new Uint8Array(48);
    nackReply[12] = 0x00; // NACK!
    nackReply[13] = 0x10;
    nackReply[14] = 0x20;
    nackReply[15] = 0x60;
    nackReply[18] = 24;
    new DataView(nackReply.buffer).setInt16(31, 999, true);
    inputCb!({ reportId: 0x21, data: new DataView(nackReply.buffer) });

    // Feed 0x30 report with left stick at user center (2200, 2000), right stick at factory center (1900, 2048),
    // Pro1 Gx = 40 + 7479 -> canonical gyro.z = -1.0 (-500 deg/s using factory 0x6020 scale!),
    // Pro1 Gy/Gz at bias -> canonical gyro.x/y = 0, and Az = +8192 (+2.0g unclipped)
    const report30 = new Uint8Array(48);
    // Left stick raw at bytes 5..7
    report30[5] = 2200 & 0xff;
    report30[6] = ((2000 & 0x0f) << 4) | ((2200 >> 8) & 0x0f);
    report30[7] = (2000 >> 4) & 0xff;
    // Right stick raw at bytes 8..10
    report30[8] = 1900 & 0xff;
    report30[9] = ((2048 & 0x0f) << 4) | ((1900 >> 8) & 0x0f);
    report30[10] = (2048 >> 4) & 0xff;
    const dv30 = new DataView(report30.buffer);
    for (let s = 0; s < 3; s++) {
      const base = 12 + s * 12;
      dv30.setInt16(base + 4, 8192, true); // +2.0g Az -> canonical +ay = +2.0
      dv30.setInt16(base + 6, 40 + 7479, true); // Pro1 Gx -> canonical -gz = -1.0
      dv30.setInt16(base + 8, -60, true);
      dv30.setInt16(base + 10, 80, true);
    }
    inputCb!({ reportId: 0x30, data: dv30 });

    const snap = mgr.getInputState();
    expect(snap.identity.calibrationSource).toBe('user_spi');
    expect(snap.lx).toBeCloseTo(0, 5);
    expect(snap.ly).toBeCloseTo(0, 5);
    expect(snap.rx).toBeCloseTo(0, 5);
    expect(snap.ry).toBeCloseTo(0, 5);
    expect(snap.gyro.x).toBe(0);
    expect(snap.gyro.y).toBe(0);
    expect(snap.gyro.z).toBeCloseTo(-1.0, 3);
    expect(snap.accel.y).toBeCloseTo(2.0, 5);
  });

  it('does not abort in-flight Switch Pro SPI init ACKs when resetTriggers() or stopGamepadRumble() fires concurrently', async () => {
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    const packStick = (x: number, y: number) => [
      1000 & 0xff,
      ((1000 & 0x0f) << 4) | ((1000 >> 8) & 0x0f),
      (1000 >> 4) & 0xff,
      x & 0xff,
      ((y & 0x0f) << 4) | ((x >> 8) & 0x0f),
      (y >> 4) & 0xff,
      1000 & 0xff,
      ((1000 & 0x0f) << 4) | ((1000 >> 8) & 0x0f),
      (1000 >> 4) & 0xff,
    ];
    let mgr!: DualSenseControllerManager;
    const swDevice = {
      vendorId: 0x057e,
      productId: 0x2009,
      productName: 'Pro Controller',
      opened: false,
      collections: [
        {
          outputReports: [
            { reportId: 0x01, items: [{ reportSize: 8, reportCount: 48 }] },
            { reportId: 0x10, items: [{ reportSize: 8, reportCount: 9 }] },
            { reportId: 0x80, items: [{ reportSize: 8, reportCount: 1 }] },
          ],
          inputReports: [{ reportId: 0x30 }, { reportId: 0x21 }],
          featureReports: [],
        },
      ],
      open: vi.fn(async () => {
        swDevice.opened = true;
      }),
      close: vi.fn(async () => {
        swDevice.opened = false;
      }),
      sendReport: vi.fn(async (reportId: number, data: BufferSource) => {
        if (reportId !== 0x01 || !inputCb) return;
        const bytes = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        const subcmd = bytes[9];
        const reply = new Uint8Array(48);
        reply[12] = 0x80;
        reply[13] = subcmd;
        let delay = 0;
        if (subcmd === 0x10) {
          const addr = bytes[10] | (bytes[11] << 8);
          reply[12] = 0x90;
          reply.set(bytes.subarray(10, 15), 14);
          if (addr === 0x8010) {
            reply.fill(0xff, 19, 41);
          } else if (addr === 0x603d) {
            // Simulate concurrent resetTriggers() / stopGamepadRumble() while 0x603D SPI ACK is in flight
            reply.set(packStick(2100, 2000), 19);
            reply.set([2000 & 0xff, ((2000 & 0x0f) << 4) | ((2000 >> 8) & 0x0f), (2000 >> 4) & 0xff, ...packStick(2000, 2000).slice(0, 6)], 28);
            delay = 25;
            setTimeout(() => {
              void mgr.resetTriggers();
              mgr.stopGamepadRumble();
            }, 5);
          }
        }
        setTimeout(() => inputCb?.({ reportId: 0x21, data: new DataView(reply.buffer) }), delay);
      }),
      addEventListener: vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
        if (type === 'inputreport') inputCb = cb;
      }),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [swDevice]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    mgr = new DualSenseControllerManager();
    await mgr.reconnectAuthorized();
    expect(mgr.getInputState().identity.calibrationSource).toBe('factory_spi');
  });

  async function dualSenseFeed() {
    const { device } = createMockDualSenseDevice('usb');
    const pads = [0, 1].map(index => ({
      index, id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
    }));
    vi.stubGlobal('navigator', {
      hid: { getDevices: async () => [device], addEventListener: vi.fn(), removeEventListener: vi.fn() },
      getGamepads: () => pads,
    });
    const mgr = new DualSenseControllerManager();
    const telemetry = createControllerTelemetry({ source: mgr });
    await mgr.reconnectAuthorized();
    const send = device.addEventListener.mock.calls.find(([type]) => type === 'inputreport')![1];
    function report(cross = false) {
      const bytes = new Uint8Array(48);
      bytes.fill(128, 0, 4);
      bytes[7] = cross ? 0x28 : 0x08;
      send({ reportId: 1, data: new DataView(bytes.buffer) });
    }
    return { pads, telemetry, report, mgr };
  }

  it('preserves the other live pad when Gamepad and HID edges arrive a frame apart', async () => {
    const { pads, telemetry, report } = await dualSenseFeed();
    pads[0].buttons[0] = pads[1].buttons[1] = { pressed: true, value: 1 };
    report(true);
    const before = telemetry.update(100).slots.map(s => s.sessionId);
    const other = telemetry.getDiagnostics('gp-1');
    expect(other.tested.has('circle')).toBe(true);
    pads[0].buttons[0] = pads[1].buttons[1] = { pressed: false, value: 0 };
    report();
    telemetry.update(120);
    pads[0].buttons[0] = { pressed: true, value: 1 };
    const early = telemetry.update(140).slots;
    report(true);
    expect(telemetry.update(160).slots.map(s => s.sessionId)).toEqual(before);
    expect(early.map(s => s.sessionId)).toEqual(before);
    expect(telemetry.getDiagnostics('gp-1')).toBe(other);
    expect(other.tested.has('circle')).toBe(true);
    telemetry.dispose();
  });

  it.each([true, false])('protects the surviving pad before the HID disconnect (event first: %s)', async eventFirst => {
    const { pads, telemetry, report, mgr } = await dualSenseFeed();
    pads[0].buttons[0] = { pressed: true, value: 1 };
    report();
    // The first HID report is behind the Gamepad snapshot. Idle GP1 is not a match.
    expect(telemetry.update(10).slots.map(s => s.id)).toContain('gp-1');
    report(true);
    const before = telemetry.update(20).slots;
    expect(before.map(s => s.id)).toEqual(['hid-1', 'gp-1']);
    pads[0].connected = false;
    // The surviving pad presses the same button as the last (stale) HID report.
    pads[1].buttons[0] = { pressed: true, value: 1 };
    if (eventFirst) mgr.invalidateGamepad(0);
    expect(telemetry.update(30).slots.map(s => s.sessionId)).toEqual(before.map(s => s.sessionId));
    report(true);
    expect(telemetry.update(35).slots.map(s => s.sessionId)).toEqual(before.map(s => s.sessionId));
    expect(telemetry.getDiagnostics('gp-1').tested.has('cross')).toBe(true);
    await mgr.disconnect('hid-1');
    expect(telemetry.update(40).slots.map(s => s.sessionId)).toEqual([before[1].sessionId]);
    telemetry.dispose();
  });

  it('requires fresh decoded reports for HID drift, including after silence and suspension', async () => {
    const { telemetry, report } = await dualSenseFeed();
    const clock = vi.spyOn(performance, 'now');
    try {
      function feed(from: number, duration: number, emit: boolean) {
        for (let ms = from; ms < from + duration; ms += 16) {
          clock.mockReturnValue(ms);
          if (emit) report();
          telemetry.update(ms);
        }
        return telemetry.getDiagnostics('hid-1').drift.getSnapshot().left.verdict;
      }
      expect(feed(0, 1400, false)).toBe('waiting');
      expect(feed(1400, 1400, true)).toBe('normal');
      expect(feed(2800, 1400, false)).toBe('waiting');
      expect(feed(4200, 16, true)).toBe('waiting');
      expect(feed(4216, 1400, true)).toBe('normal');
      telemetry.setSuspended?.(true);
      telemetry.setSuspended?.(false);
      expect(feed(5616, 1400, false)).toBe('waiting');
    } finally {
      clock.mockRestore();
      telemetry.dispose();
    }
  });

  it('filters WebHID requestDevice by brand and keeps dual same-model partial-WebHID pairing sticky across press and release', async () => {
    const usb = createMockDualSenseDevice('usb');
    let inputCb: ((evt: { reportId: number; data: DataView }) => void) | null = null;
    usb.device.addEventListener = vi.fn((type: string, cb: (evt: { reportId: number; data: DataView }) => void) => {
      if (type === 'inputreport') inputCb = cb;
    });

    const requestDevice = vi.fn(async () => []);
    let gp1Lx = 0.9;
    let gp1Cross = true;
    const makeGp = (index: number, lx: number, cross: boolean) => ({
      index,
      id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      connected: true,
      mapping: 'standard',
      axes: [lx, 0, 0, 0],
      buttons: Array.from({ length: 18 }, (_, i) => ({
        pressed: i === 0 ? cross : false,
        touched: false,
        value: i === 0 && cross ? 1 : 0,
      })),
    });

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [usb.device]),
        requestDevice,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      getGamepads: () => [makeGp(0, 0, false), makeGp(1, gp1Lx, gp1Cross)],
    });

    const mgr = new DualSenseControllerManager();
    await mgr.connect({ brand: 'sony' });
    expect((requestDevice.mock.calls[0]?.[0] as { filters: Array<{ vendorId: number }> }).filters.every((f) => f.vendorId === 0x054c)).toBe(true);
    await mgr.connect({ brand: 'nintendo' });
    expect((requestDevice.mock.calls[1]?.[0] as { filters: Array<{ vendorId: number }> }).filters.every((f) => f.vendorId === 0x057e)).toBe(true);

    const telemetry = createControllerTelemetry({ source: mgr });
    const beforeHid = telemetry.update(0).slots;
    expect(telemetry.getDiagnostics('gp-1').tested.has('cross')).toBe(true);
    // Attach 1 WebHID DualSense whose physical state matches gp-1 (lx=+0.9, cross=true)
    await mgr.reconnectAuthorized();
    expect(telemetry.update(1).slots.map(s => s.id)).toContain('gp-0');
    const raw = new Uint8Array(48);
    raw[0] = 242; // lx ~ +0.9
    raw[1] = 128;
    raw[2] = 128;
    raw[3] = 128;
    raw[7] = 0x28; // neutral dpad (0x08) + cross (0x20)
    inputCb!({ reportId: 0x01, data: new DataView(raw.buffer) });

    // gp-1 is suppressed as the duplicate of hid-1, while resting gp-0 remains visible!
    expect(mgr.getConnectedControllers().map((s) => s.id)).toEqual(['hid-1', 'gp-0']);

    telemetry.update(10);
    expect(telemetry.getDiagnostics('hid-1').tested.has('cross')).toBe(true);
    // Release stick & button on both hid-1 and gp-1 (now both pads sit at exact 0 rest):
    // sticky binding MUST preserve ['hid-1', 'gp-0'] without flickering back to ['hid-1', 'gp-1']!
    gp1Lx = 0;
    gp1Cross = false;
    raw[0] = 128;
    raw[7] = 0x08;
    inputCb!({ reportId: 0x01, data: new DataView(raw.buffer) });
    expect(mgr.getConnectedControllers().map((s) => s.id)).toEqual(['hid-1', 'gp-0']);
    await mgr.disconnect('hid-1');
    const afterHid = telemetry.update(20).slots;
    expect(afterHid[0].sessionId).toBe(beforeHid[0].sessionId);
    expect(afterHid[1].sessionId).not.toBe(beforeHid[1].sessionId);
    expect(telemetry.getDiagnostics('gp-1').tested.size).toBe(0);
    expect(telemetry.getDiagnostics('hid-1').tested.size).toBe(0);
    telemetry.dispose();
  });

  it('upgrades Chromium WGI wired Xbox pads reporting Xbox 360 id + trigger-rumble and checks playEffect result status', async () => {
    const playEffect = vi.fn(async (type: string) =>
      type === 'trigger-rumble' ? 'not-supported' : 'complete'
    );
    const makeXboxPad = (index: number, effects: string[]) => ({
      index,
      id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: {
        effects,
        playEffect,
      },
    });

    vi.stubGlobal('navigator', {
      getGamepads: () => [
        makeXboxPad(0, ['trigger-rumble', 'dual-rumble']),
        makeXboxPad(1, ['dual-rumble']),
      ],
    });

    const mgr = new DualSenseControllerManager();
    const slots = mgr.getConnectedControllers();
    expect(slots).toHaveLength(2);

    // Wired Xbox One / Series X|S via WGI exposes trigger-rumble -> promoted from xbox_360
    expect(slots[0].identity.model).toBe('xbox_series');
    expect(slots[0].identity.displayName).toBe('Xbox Controller');
    expect(slots[0].identity.rawId).toBe('Xbox 360 Controller (XInput STANDARD GAMEPAD)');
    expect(mgr.getInputState('gp-0').identity.model).toBe('xbox_series');
    expect(mgr.getInputState('gp-0').identity.displayName).toBe('Xbox Controller');

    // Genuine / virtual Xbox 360 without trigger-rumble stays xbox_360
    expect(slots[1].identity.model).toBe('xbox_360');
    expect(slots[1].identity.displayName).toBe('Xbox 360 Controller');
    expect(mgr.getInputState('gp-1').identity.model).toBe('xbox_360');

    // If browser resolves 'not-supported' for trigger-rumble, fall through to dual-rumble
    const ok = await mgr.playTriggerRumble(0.9, 0, 300, 0, 0, 'gp-0');
    expect(ok).toBe(true);
    expect(playEffect).toHaveBeenCalledTimes(2);
    expect(playEffect.mock.calls[0]?.[0]).toBe('trigger-rumble');
    expect(playEffect.mock.calls[1]?.[0]).toBe('dual-rumble');

    // If dual-rumble itself resolves 'not-supported', playDualRumble returns false
    playEffect.mockResolvedValueOnce('not-supported');
    expect(await mgr.playDualRumble(0.5, 0.5, 200, 'gp-1')).toBe(false);
  });

  it('[SDK-5] guards Switch Pro HD Rumble & sequences against async generation races and NaN/Infinity durations', async () => {
    vi.useFakeTimers();
    try {
      const NEUTRAL_BOTH = [0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40];
      const sent: Array<{ reportId: number; data: Uint8Array }> = [];
      let pendingSend: (() => void) | null = null;
      let holdNextRumble = false;

      const swDevice = {
        vendorId: 0x057e,
        productId: 0x2009,
        productName: 'Pro Controller',
        opened: false,
        collections: [
          {
            outputReports: [
              { reportId: 0x01, items: [{ reportSize: 8, reportCount: 48 }] },
              { reportId: 0x10, items: [{ reportSize: 8, reportCount: 9 }] },
            ],
            inputReports: [{ reportId: 0x30 }, { reportId: 0x21 }],
            featureReports: [],
          },
        ],
        open: vi.fn(async () => {
          swDevice.opened = true;
        }),
        close: vi.fn(async () => {
          swDevice.opened = false;
        }),
        sendReport: vi.fn((reportId: number, data: BufferSource) => {
          const view = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data);
          sent.push({ reportId, data: view.slice() });
          if (reportId === 0x10 && holdNextRumble) {
            holdNextRumble = false;
            return new Promise<void>((resolve) => {
              pendingSend = resolve;
            });
          }
          return Promise.resolve();
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };

      vi.stubGlobal('navigator', {
        hid: {
          getDevices: vi.fn(async () => [swDevice]),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      });

      const mgr = new DualSenseControllerManager();
      const reconnect = mgr.reconnectAuthorized();
      await vi.runAllTimersAsync();
      await reconnect;
      sent.length = 0;

      // 1. In-flight playSwitchHdRumble interrupted by emergencyReset() must NOT schedule a late stop timer
      holdNextRumble = true;
      const stalePlay = mgr.playSwitchHdRumble({
        left: { highFreqHz: 320, highAmp: 0.6, lowFreqHz: 160, lowAmp: 0.6 },
        durationMs: 200,
      });
      await Promise.resolve();
      mgr.emergencyReset(); // sends neutral stop immediately & increments switchRumbleSeq
      const afterReset = sent.length;
      pendingSend!();
      expect(await stalePlay).toBe(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(sent.length).toBe(afterReset);

      // 2. In-flight playSwitchHdRumbleSequence interrupted during delayMs=0 await must NOT schedule later steps
      sent.length = 0;
      holdNextRumble = true;
      const staleSeq = mgr.playSwitchHdRumbleSequence([
        { delayMs: 0, durationMs: 80, left: { highFreqHz: 320, highAmp: 0.5, lowFreqHz: 160, lowAmp: 0.5 } },
        { delayMs: 100, durationMs: 80, right: { highFreqHz: 320, highAmp: 0.7, lowFreqHz: 160, lowAmp: 0.7 } },
      ]);
      await Promise.resolve();
      mgr.stopSwitchHdRumble();
      const afterStop = sent.length;
      pendingSend!();
      expect(await staleSeq).toBe(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(sent.length).toBe(afterStop);

      // 3. NaN / Infinity durations and delays still end with the neutral mute packet [00 01 40 40]
      sent.length = 0;
      const okNan = await mgr.playSwitchHdRumbleSequence([
        {
          delayMs: Number.NaN,
          durationMs: Number.NaN,
          left: { highFreqHz: 320, highAmp: 0.5, lowFreqHz: 160, lowAmp: 0.5 },
        },
        {
          delayMs: 120,
          durationMs: Number.POSITIVE_INFINITY,
          right: { highFreqHz: 320, highAmp: 1.0, lowFreqHz: 160, lowAmp: 1.0 },
        },
      ]);
      expect(okNan).toBe(true);
      await vi.advanceTimersByTimeAsync(2000);
      const rumblePackets = sent.filter((p) => p.reportId === 0x10);
      expect(rumblePackets.length).toBeGreaterThanOrEqual(3);
      expect([...rumblePackets.at(-1)!.data.slice(1, 9)]).toEqual(NEUTRAL_BOTH);
    } finally {
      vi.useRealTimers();
    }
  });
});
