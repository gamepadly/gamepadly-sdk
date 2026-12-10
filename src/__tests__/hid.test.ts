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
    // Simulate tilting right (+Pro1.Ay, +Pro1.Gx) + pitching nose up (-Pro1.Ax, -Pro1.Gy) + yaw CCW (+Pro1.Gz)
    const report30 = new Uint8Array(48);
    const dv = new DataView(report30.buffer);
    for (let s = 0; s < 3; s++) {
      const base = 12 + s * 12;
      dv.setInt16(base + 0, -2048, true); // Pro1 Ax = -0.5g (nose up -> canonical +az = +0.5)
      dv.setInt16(base + 2, 2048, true);  // Pro1 Ay = +0.5g (tilted right -> canonical -ax = -0.5)
      dv.setInt16(base + 4, 4096, true);  // Pro1 Az = +1.0g (up -> canonical +ay = +1.0)
      dv.setInt16(base + 6, 4096, true);  // Pro1 Gx = +0.5 (tilt right -> canonical -gz = -0.5)
      dv.setInt16(base + 8, -4096, true); // Pro1 Gy = -0.5 (nose up -> canonical +gx = +0.5)
      dv.setInt16(base + 10, 2048, true); // Pro1 Gz = +0.25 (yaw CCW -> canonical +gy = +0.25)
    }
    inputCb!({ reportId: 0x30, data: dv });
    const imuState = mgr.getInputState();
    expect(imuState.accel.x).toBeCloseTo(-0.5, 4);
    expect(imuState.accel.y).toBeCloseTo(1.0, 4);
    expect(imuState.accel.z).toBeCloseTo(0.5, 4);
    expect(imuState.gyro.x).toBeCloseTo(0.5, 4);
    expect(imuState.gyro.y).toBeCloseTo(0.25, 4);
    expect(imuState.gyro.z).toBeCloseTo(-0.5, 4);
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
});
