import type { SwitchHdRumbleSide, UnifiedInputState } from './index.js';
import { proButtons } from './switch2Layout.js';
import { startSwitch2Usb } from './switch2Usb.js';

const unifiedBits = [2, 3, 0, 1, 6, 7, 9, 10, 16, 18, 19, 17, 22, 23, 8, 11, 12, 13, 24, 25, 14];

function axis(value: number): number {
  // Desktop already normalizes the physical sticks to the full 12-bit range.
  return (value - 2048) / (value < 2048 ? 2048 : 2047);
}

interface Switch2Motion {
  sample: number;
  q: number[];
  valid: boolean;
}

// 0x09 encodes orientation relative to the largest quaternion component. Use
// sensor time (800 samples/s), never browser callback intervals, for velocity.
function readOrientation(data: DataView, prev: Switch2Motion, out: UnifiedInputState): void {
  const sample = data.getUint16(15, true) & 0xfff;
  const largest = (data.getUint8(19) + 1) & 3;
  const q = [0, 0, 0, 0];
  q[largest] = 1;
  for (let i = 0; i < 3; i++) {
    const bit = 9 + i * 31;
    const raw = (data.getUint32(19 + (bit >> 3), true) >>> (bit & 7)) & 0x1ffffff;
    q[(largest + i + 1) & 3] = 2 * raw / 0x1ffffff - 1;
  }
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  for (let i = 0; i < 4; i++) q[i] /= norm;
  const dt = (sample - prev.sample) & 0xfff;
  if (prev.sample >= 0 && dt > 0 && dt <= 80) {
    // Relative rotation q * conjugate(previous), taking the shortest arc.
    const [w, x, y, z] = q;
    const [a, b, c, d] = prev.q;
    const scale = (w*a + x*b + y*c + z*d < 0 ? -1 : 1) * 2 * 800 * 180 / (Math.PI * 500 * dt);
    const clamp = (v: number) => Math.max(-4, Math.min(4, v * scale));
    out.gyro.x = clamp(z*a - w*d - x*c + y*b);
    out.gyro.y = clamp(w*b - x*a + y*d - z*c);
    out.gyro.z = clamp(y*a - w*c + x*d - z*b);
  }
  prev.sample = sample;
  prev.q = q;
}

/** WebHID data excludes the report ID. Return the pressed mask, or null for non-input packets. */
export function readSwitch2Report(id: number, data: DataView, out: UnifiedInputState, motion: Switch2Motion): number | null {
  const unified = id === 0x05;
  if (unified ? data.byteLength < 60 : id !== 0x09 || data.byteLength < 12) return null;
  const bits = unified ? data.getUint32(4, true) : data.getUint32(2, true) & 0xffffff;
  if (unified ? bits & 0xec300020 : bits & 0xe00000) return null;
  let mask = 0;
  for (let i = 0; i < proButtons.length; i++) {
    const pressed = Boolean(bits & (1 << (unified ? unifiedBits[i] : i)));
    out.buttons[proButtons[i]] = pressed;
    if (pressed) mask |= 1 << i;
  }
  out.l2 = Number(out.buttons.l2Btn);
  out.r2 = Number(out.buttons.r2Btn);
  const offset = unified ? 10 : 5;
  out.lx = axis(data.getUint16(offset, true) & 0xfff);
  out.ly = -axis(data.getUint16(offset + 1, true) >> 4);
  out.rx = axis(data.getUint16(offset + 3, true) & 0xfff);
  out.ry = -axis(data.getUint16(offset + 4, true) >> 4);

  // Unified input has millivolts, not a reliable state-of-charge percentage.
  const power = data.getUint8(1);
  const level = (power >> 2) & 15;
  out.battery.known = !unified && level <= 9;
  out.battery.percent = out.battery.known ? Math.round(level * 100 / 9) : 0;
  out.battery.full = out.battery.known && level === 9;
  out.battery.charging = !unified && Boolean(power & 2);

  out.gyro.x = out.gyro.y = out.gyro.z = 0;
  motion.valid = unified ? data.getUint32(42, true) !== 0 : data.byteLength >= 45 && data.getUint8(14) === 30;
  if (!motion.valid || unified) motion.sample = -1;
  if (!motion.valid) {
    out.accel.x = out.accel.y = out.accel.z = 0;
    return mask;
  }
  // Native X right, Y forward, Z up. The SDK uses X right, Y up, Z toward the player.
  const accel = unified ? 48 : 33;
  const stride = unified ? 2 : 4;
  out.accel.x = data.getInt16(accel, true) / 4096;
  out.accel.y = data.getInt16(accel + 2 * stride, true) / 4096;
  out.accel.z = -data.getInt16(accel + stride, true) / 4096;
  if (unified) {
    out.gyro.x = data.getInt16(54, true) / 8192;
    out.gyro.y = data.getInt16(58, true) / 8192;
    out.gyro.z = -data.getInt16(56, true) / 8192;
  } else {
    readOrientation(data, motion, out);
  }
  return mask;
}

// One 40-bit subframe per motor. Limit the combined drive as well as each band.
export function encodeSwitch2Side(side?: SwitchHdRumbleSide): Uint8Array {
  const amp = (v = 0) => Number.isFinite(v) ? Math.min(0.85, Math.max(0, v)) : 0;
  const low = amp(side?.lowAmp), high = amp(side?.highAmp);
  if (low + high === 0) return new Uint8Array([0x87, 0x01, 0x20, 0x11, 0]);
  const pitch = (v: number, base: number) => {
    const hz = Math.max(base / 4, Math.min(base * 4, Number.isFinite(v) ? v : base));
    return Math.round(333 + 96 * Math.log2(hz / 110));
  };
  const scale = 1023 * Math.min(1, 0.85 / (low + high));
  const frame = pitch(side?.lowFreqHz ?? 160, 160) + Math.floor(low * scale) * 2 ** 10 +
    pitch(side?.highFreqHz ?? 320, 320) * 2 ** 20 + Math.floor(high * scale) * 2 ** 30;
  return new Uint8Array([frame, frame >>> 8, frame >>> 16, frame >>> 24, Math.floor(frame / 2 ** 32)]);
}

/** Loaded when the user connects a 057e:2069 HID device. */
export class Switch2ProSession {
  private readonly motion: Switch2Motion = { sample: -1, q: [], valid: false };
  private outputLength = 0;
  private sequence = 0;
  private rumbling = false;
  private starting = false;
  rumble = false;
  forgetUsb?: () => Promise<void>;
  readonly encode = encodeSwitch2Side;

  constructor(private readonly device: HIDDevice) {
    for (const col of device.collections ?? []) {
      const report = col.outputReports?.find(rep => rep.reportId === 2);
      if (!report) continue;
      const bits = report.items?.reduce((sum, it) => sum + (it.reportSize ?? 0) * (it.reportCount ?? 0), 0);
      if (bits === 32 * 8 || bits === 63 * 8) this.outputLength = bits / 8;
    }
  }

  get hasMotion(): boolean { return this.motion.valid; }

  read(id: number, data: DataView, out: UnifiedInputState, changed: boolean): number | null {
    if (changed && id === 0x09) this.motion.sample = -1;
    const mask = readSwitch2Report(id, data, out, this.motion);
    if (mask !== null) this.rumble = this.outputLength > 0 && (id === 5 || Boolean(data.getUint8(11) & 8));
    return mask;
  }

  resetInput(input: UnifiedInputState): void {
    this.motion.sample = -1;
    this.motion.valid = this.rumble = false;
    input.lx = input.ly = input.rx = input.ry = input.l2 = input.r2 = 0;
    input.gyro.x = input.gyro.y = input.gyro.z = 0;
    input.accel.x = input.accel.y = input.accel.z = 0;
    input.battery.known = false;
    for (const name of proButtons) input.buttons[name] = false;
  }

  async start(connected: () => boolean, streaming: () => boolean): Promise<boolean> {
    if (this.starting || !connected()) return false;
    if (streaming()) return true;
    this.starting = true;
    try {
      if (!await startSwitch2Usb(connected, forget => { this.forgetUsb = forget; })) return false;
      // The user may have selected a different controller in the second picker.
      for (let i = 0; i < 20 && connected() && !streaming(); i++) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      return connected() && streaming();
    } finally {
      this.starting = false;
    }
  }

  async sendRumble(left?: Uint8Array, right?: Uint8Array): Promise<boolean> {
    const stop = !left && !right;
    if (!this.outputLength || (stop ? !this.rumbling : !this.rumble)) return false;
    const payload = new Uint8Array(this.outputLength);
    payload[0] = payload[16] = 0x50 | (this.sequence++ & 15);
    payload.set(left ?? encodeSwitch2Side(), 1);
    payload.set(right ?? encodeSwitch2Side(), 17);
    this.rumbling = !stop;
    await this.device.sendReport(0x02, payload);
    return true;
  }
}
