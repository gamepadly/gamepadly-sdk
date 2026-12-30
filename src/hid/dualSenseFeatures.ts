import {
  GYRO_NORM_DEG_PER_SEC,
  crc32WithSeed,
  type DualSenseFirmwareInfo,
  type HidDeviceSession,
  type TouchFinger,
} from './index.js';

export function dualSenseTransport(device: HIDDevice) {
  let hasUsb02 = false;
  let hasBt31 = false;
  let usbPayloadLength = 47;
  let btPayloadLength = 77;
  for (const col of device.collections || []) {
    for (const rep of col.outputReports || []) {
      const byteLen = Math.ceil(
        (rep.items || []).reduce((acc, it) => acc + (it.reportSize || 0) * (it.reportCount || 0), 0) / 8
      );
      if (rep.reportId === 0x02) {
        hasUsb02 = true;
        if (byteLen >= 47) usbPayloadLength = byteLen;
      }
      if (rep.reportId === 0x31) {
        hasBt31 = true;
        if (byteLen >= 77) btPayloadLength = byteLen;
      }
    }
  }

  const transport: 'usb' | 'bluetooth' = hasUsb02 ? 'usb' : hasBt31 ? 'bluetooth' : 'usb';
  return { transport, usbPayloadLength, btPayloadLength };
}

interface DualSenseCalibration {
  gyroScale: { x: number; y: number; z: number };
  accelCal?: { bias: number; scale: number }[];
}

export async function readFirmwareInfoSafe(device: HIDDevice): Promise<DualSenseFirmwareInfo | undefined> {
  try {
    const view = await device.receiveFeatureReport(0x20);
    if (view.byteLength < 44) return undefined;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const offset = bytes[0] === 0x20 ? 1 : 0;
    const decodeAscii = (start: number, len: number) => {
      let s = '';
      for (let i = start; i < start + len && i < bytes.length; i++) {
        const ch = bytes[i];
        if (ch >= 0x20 && ch <= 0x7e) s += String.fromCharCode(ch);
      }
      return s.trim();
    };
    // Feature Report 0x20 payload layout (after report ID byte):
    // [0..10] build_date (11B), [11..18] build_time (8B), [19..20] fw_type, [21..22] sw_series,
    // [23..26] hardware_info (LE32), [27..30] main_fw_version (LE32)
    const buildDate = decodeAscii(offset + 0, 11);
    const buildTime = decodeAscii(offset + 11, 8);
    const dv = new DataView(view.buffer, view.byteOffset + offset, view.byteLength - offset);
    const hwInfo = dv.byteLength >= 27 ? dv.getUint32(23, true) : 0;
    const fwVersion = dv.byteLength >= 31 ? dv.getUint32(27, true) : 0;
    if (!buildDate && !hwInfo) return undefined;
    return {
      buildDate: buildDate || 'Unknown',
      buildTime: buildTime || '',
      hwInfoHex: `0x${hwInfo.toString(16).padStart(8, '0')}`,
      fwVersionHex: `0x${fwVersion.toString(16).padStart(8, '0')}`,
    };
  } catch {
    return undefined;
  }
}

/**
 * Reads DualSense factory IMU calibration (Feature Report 0x05) to calibrate per-axis gyro sensitivity
 * per Linux hid-playstation.c (bias stays 0; gyro_*_bias enters the sensitivity denominator).
 * Over Bluetooth, requesting report 0x05 also transitions the controller into full 0x31 input reports.
 */
export async function readDualSenseCalibration(device: HIDDevice): Promise<DualSenseCalibration> {
  const defScale = 1 / (GYRO_NORM_DEG_PER_SEC * 16);
  const fallback: DualSenseCalibration = { gyroScale: { x: defScale, y: defScale, z: defScale } };
  try {
    if (typeof device.receiveFeatureReport !== 'function') return fallback;
    const view = await device.receiveFeatureReport(0x05);
    // Full DualSense Feature Report 0x05 is 40 bytes of payload (41 bytes when report ID 0x05 is prepended).
    // Use report length rather than byte-value heuristics alone so gyro_pitch_bias === 5 never shifts offsets.
    if (view.byteLength < 40) return fallback;
    const offset = view.byteLength >= 41 && view.getUint8(0) === 0x05 ? 1 : 0;
    if (view.byteLength < offset + 22) return fallback;
    const dv = new DataView(view.buffer, view.byteOffset + offset, view.byteLength - offset);
    // Feature 0x05 contains three pairs of +1g/-1g reference readings after gyro data.
    const accelCal = [22, 26, 30].map((start) => {
      const plus = dv.getInt16(start, true), minus = dv.getInt16(start + 2, true);
      const span = plus - minus;
      if (span < 12000 || span > 20000 || plus <= 0 || minus >= 0 || Math.abs(plus + minus) > 4096) {
        return { bias: 0, scale: 1 / 8192 };
      }
      return { bias: (plus + minus) / 2, scale: 2 / span };
    });
    fallback.accelCal = accelCal;
    const pitchBias = dv.getInt16(0, true);
    const yawBias = dv.getInt16(2, true);
    const rollBias = dv.getInt16(4, true);
    const pitchPlus = dv.getInt16(6, true);
    const pitchMinus = dv.getInt16(8, true);
    const yawPlus = dv.getInt16(10, true);
    const yawMinus = dv.getInt16(12, true);
    const rollPlus = dv.getInt16(14, true);
    const rollMinus = dv.getInt16(16, true);
    const speedPlus = dv.getInt16(18, true);
    const speedMinus = dv.getInt16(20, true);
    const speed2x = speedPlus + speedMinus;
    if (speed2x <= 0 || speed2x > 10000) return fallback;
    const axisScale = (plus: number, minus: number, bias: number): number => {
      const denom = Math.abs(plus - bias) + Math.abs(minus - bias);
      if (denom <= 0) return defScale;
      const lsbPerDeg = denom / speed2x;
      // BMI055/BMI270 ±2000 deg/s is nominally 16 LSB/(deg/s); reject implausible calibration blocks
      if (lsbPerDeg < 10 || lsbPerDeg > 24) return defScale;
      return 1 / (lsbPerDeg * GYRO_NORM_DEG_PER_SEC);
    };
    return {
      gyroScale: {
        x: axisScale(pitchPlus, pitchMinus, pitchBias),
        y: axisScale(yawPlus, yawMinus, yawBias),
        z: axisScale(rollPlus, rollMinus, rollBias),
      },
      accelCal,
    };
  } catch {
    return fallback;
  }
}

/** Update a valid sample and return its timestamp. Ignore malformed or superseded reports. */
export function readDualSenseInput(session: HidDeviceSession, event: HIDInputReportEvent): number | undefined {
  const { reportId, data } = event;
  // Bluetooth simple mode has buttons before triggers and no sensor payload.
  const simple = reportId === 0x01 && session.transport === 'bluetooth' &&
    (data.byteLength === 9 || data.byteLength === 77);
  if (simple && session.lastInputId === 0x31) return;
  let offset = 0;
  if (reportId === 0x31 && data.byteLength >= 40) {
    offset = 1;
  } else if (!simple && (reportId !== 0x01 || data.byteLength < 27)) {
    return;
  }

  const input = session.input;

  if (session.lastInputId !== reportId) {
    session.lastInputId = reportId;
    session.reportTimes.length = 0;
    session.reportTimesHead = 0;
    input.observedReportHz = null;
  }
  const now = performance.now();

  // Raw 8-bit axis normalization with ZERO hidden deadzone: 0 -> -1, 128 -> 0, 255 -> +1
  const normRaw = (v: number) => {
    const n = v >= 128 ? (v - 128) / 127 : (v - 128) / 128;
    return Math.max(-1, Math.min(1, n));
  };

  input.lx = normRaw(data.getUint8(offset + 0));
  input.ly = normRaw(data.getUint8(offset + 1));
  input.rx = normRaw(data.getUint8(offset + 2));
  input.ry = normRaw(data.getUint8(offset + 3));
  input.l2 = data.getUint8(simple ? 7 : offset + 4) / 255;
  input.r2 = data.getUint8(simple ? 8 : offset + 5) / 255;

  const buttonOffset = simple ? 4 : offset + 7;
  const btn0 = data.getUint8(buttonOffset);
  const btn1 = data.getUint8(buttonOffset + 1);
  const btn2 = data.getUint8(buttonOffset + 2) & (simple ? 3 : 255);

  const dpad = btn0 & 0x0f;
  input.buttons.up = dpad === 0 || dpad === 1 || dpad === 7;
  input.buttons.right = dpad === 1 || dpad === 2 || dpad === 3;
  input.buttons.down = dpad === 3 || dpad === 4 || dpad === 5;
  input.buttons.left = dpad === 5 || dpad === 6 || dpad === 7;

  input.buttons.square = Boolean(btn0 & 0x10);
  input.buttons.cross = Boolean(btn0 & 0x20);
  input.buttons.circle = Boolean(btn0 & 0x40);
  input.buttons.triangle = Boolean(btn0 & 0x80);

  input.buttons.l1 = Boolean(btn1 & 0x01);
  input.buttons.r1 = Boolean(btn1 & 0x02);
  input.buttons.l2Btn = Boolean(btn1 & 0x04);
  input.buttons.r2Btn = Boolean(btn1 & 0x08);
  input.buttons.create = Boolean(btn1 & 0x10);
  input.buttons.options = Boolean(btn1 & 0x20);
  input.buttons.l3 = Boolean(btn1 & 0x40);
  input.buttons.r3 = Boolean(btn1 & 0x80);

  input.buttons.ps = Boolean(btn2 & 0x01);
  input.buttons.touchpadClick = Boolean(btn2 & 0x02);
  input.buttons.mute = Boolean(btn2 & 0x04);
  input.buttons.fnL = Boolean(btn2 & 0x10);
  input.buttons.fnR = Boolean(btn2 & 0x20);
  input.buttons.paddleL = Boolean(btn2 & 0x40);
  input.buttons.paddleR = Boolean(btn2 & 0x80);

  // Track fresh button edge press for multi-controller pill activity indicator
  const btnMask = ((btn0 & 0xf0) | (dpad < 8 ? 1 : 0)) | (btn1 << 8) | ((btn2 & 0xf7) << 16);
  if ((btnMask & ~session.prevBtnMask) !== 0) {
    session.lastActivityAt = now;
  }
  session.prevBtnMask = btnMask;

  if (simple) return now;

  // Gyroscope & Accelerometer (signed 16-bit LE, USB offsets 15..26).
  // Gyro normalized to GYRO_NORM_DEG_PER_SEC (1.0 = 500 °/s, full scale ±2000 °/s = ±4.0, matching Switch Pro).
  // Accel normalized to g (8192 LSB/g, ±4g hardware range without ±1g clipping).
  if (data.byteLength > offset + 26) {
    const clampGyro = (v: number) => Math.max(-4, Math.min(4, v)) + 0;
    const clampAcc = (v: number) => Math.max(-4, Math.min(4, v)) + 0;
    input.gyro.x = clampGyro((data.getInt16(offset + 15, true) - session.gyroBias.x) * session.gyroScale.x);
    input.gyro.y = clampGyro((data.getInt16(offset + 17, true) - session.gyroBias.y) * session.gyroScale.y);
    input.gyro.z = clampGyro((data.getInt16(offset + 19, true) - session.gyroBias.z) * session.gyroScale.z);
    const acceleration = (axis: number) => {
      const cal = session.accelCal?.[axis];
      const raw = data.getInt16(offset + 21 + 2 * axis, true);
      return clampAcc(cal ? (raw - cal.bias) * cal.scale : raw / 8192);
    };
    input.accel.x = acceleration(0);
    input.accel.y = acceleration(1);
    input.accel.z = acceleration(2);
  }

  // Touchpad finger 0 (offsets 32..35) & finger 1 (offsets 36..39)
  const parseFinger = (base: number, target: TouchFinger) => {
    if (data.byteLength <= base + 3) return;
    const contact = data.getUint8(base);
    const touching = (contact & 0x80) === 0;
    target.active = touching;
    if (touching) {
      const b0 = data.getUint8(base + 1);
      const b1 = data.getUint8(base + 2);
      const b2 = data.getUint8(base + 3);
      const tx = b0 | ((b1 & 0x0f) << 8);
      const ty = ((b1 & 0xf0) >> 4) | (b2 << 4);
      target.x = Math.max(0, Math.min(1, tx / 1919));
      target.y = Math.max(0, Math.min(1, ty / 1079));
    }
  };
  parseFinger(offset + 32, input.touch);
  parseFinger(offset + 36, input.touch2);

  // Battery telemetry (USB offset 52): state 0 = discharging, 1 = charging, 2 = full;
  // error codes (0xa/0xb/0xf) mark battery status unknown rather than reporting bogus percentages.
  if (data.byteLength > offset + 52) {
    const battByte = data.getUint8(offset + 52);
    const level = battByte & 0x0f; // 0..10
    const state = (battByte >> 4) & 0x0f;
    if (state <= 2) {
      input.battery.charging = state === 1;
      input.battery.full = state === 2;
      input.battery.percent =
        state === 2 ? 100 : Math.min(100, Math.round(((level + 0.5) / 10) * 100));
      input.battery.known = true;
    } else {
      input.battery.percent = 0;
      input.battery.charging = false;
      input.battery.full = false;
      input.battery.known = false;
    }
  }

  return now;
}

function buildCommonPayload(
  outState: HidDeviceSession['outState'],
  { includeAudioConfig = false, includeTriggers = false, includeLeds = false } = {}
): Uint8Array {
  const common = new Uint8Array(47);
  let flag0 = 0x00;
  let flag1 = 0x00;

  if (outState.legacyRumbleActive) {
    flag0 |= 0x01 | 0x02;
    common[2] = Math.max(0, Math.min(255, Math.round(outState.legacyRight)));
    common[3] = Math.max(0, Math.min(255, Math.round(outState.legacyLeft)));
  }

  if (includeTriggers) {
    flag0 |= 0x04 | 0x08;
    common.set(outState.rightTrigger.subarray(0, 11), 10);
    common.set(outState.leftTrigger.subarray(0, 11), 21);
  }

  if (includeAudioConfig) {
    flag0 |= 0x10 | 0x20 | 0x80;
    flag1 |= 0x02 | 0x80;
    common[4] = Math.max(0, Math.min(0x7f, outState.headphoneVolume));
    common[5] = Math.max(0, Math.min(0xff, outState.speakerVolume));
    common[6] = 0x00;
    common[7] =
      outState.audioRoute === 'speaker'
        ? 0x30
        : outState.audioRoute === 'both'
          ? 0x20
          : 0x00;
    common[9] = 0x00; // power_save_control = unmuted
    common[37] = outState.speakerPreamp & 0x07;
  }

  if (includeLeds) {
    flag1 |= 0x01 | 0x04 | 0x10;
    common[8] = outState.muteLed === 'on' ? 0x01 : outState.muteLed === 'pulse' ? 0x02 : 0x00;
    common[38] = 0x02;
    common[41] = 0x02;
    common[42] = 0x00;
    common[43] = outState.playerLeds & 0x1f;
    common[44] = outState.lightbar[0] & 0xff;
    common[45] = outState.lightbar[1] & 0xff;
    common[46] = outState.lightbar[2] & 0xff;
  }

  common[0] = flag0;
  common[1] = flag1;
  return common;
}

export async function sendDualSenseOutput(
  session: HidDeviceSession,
  opts: { includeAudioConfig?: boolean; includeTriggers?: boolean; includeLeds?: boolean }
): Promise<boolean> {
  if (session.kind !== 'dualsense' || !session.device.opened) return false;
  const common = buildCommonPayload(session.outState, opts);

  if (session.transport === 'bluetooth') {
    const payload = new Uint8Array(session.btPayloadLength);
    payload[0] = (session.btSeq & 0x0f) << 4;
    session.btSeq = (session.btSeq + 1) & 0x0f;
    payload[1] = 0x10;
    payload.set(common, 2);
    const crcOffset = payload.length - 4;
    const crc = crc32WithSeed(0xa2, 0x31, payload.subarray(0, crcOffset));
    new DataView(payload.buffer).setUint32(crcOffset, crc, true);
    await session.device.sendReport(0x31, payload);
    return true;
  }

  const payload = new Uint8Array(session.usbPayloadLength);
  payload.set(common, 0);
  await session.device.sendReport(0x02, payload);
  return true;
}
