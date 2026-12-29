import { GYRO_NORM_DEG_PER_SEC, type DualSenseFirmwareInfo } from './index.js';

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
