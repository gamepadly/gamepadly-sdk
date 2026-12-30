import type { HidDeviceSession, SwitchHdRumbleSide, UnifiedInputState } from './index.js';
import { leftButtons, nativeBits, rightButtons, unifiedRight } from './joyCon.js';
import { proButtons } from './switch2Layout.js';
import { forgetReconnectedUsb, startSwitch2Usb } from './switch2Usb.js';

const unifiedLeft = [16, 18, 19, 17, 22, 23, 8, 11, 13, 20, 21];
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

// 0x07/08/09 encode orientation relative to the largest quaternion component. Use
// sensor time (800 samples/s), never browser callback intervals, for velocity.
function readOrientation(data: DataView, offset: number, prev: Switch2Motion, out: UnifiedInputState): void {
  const sample = data.getUint16(offset, true) & 0xfff;
  const largest = (data.getUint8(offset + 4) + 1) & 3;
  const q = [0, 0, 0, 0];
  q[largest] = 1;
  for (let i = 0; i < 3; i++) {
    const bit = 9 + i * 31;
    const raw = (data.getUint32(offset + 4 + (bit >> 3), true) >>> (bit & 7)) & 0x1ffffff;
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
  const side = out.identity.joyCon?.side;
  const nativeId = side === 'left' ? 7 : side === 'right' ? 8 : 9;
  if (unified ? data.byteLength < 60 : id !== nativeId || data.byteLength < (side ? 9 : 12)) return null;
  const bits = unified ? data.getUint32(4, true) : data.getUint32(2, true) & 0xffffff;
  if (!side && (unified ? bits & 0xec300020 : bits & 0xe00000)) return null;
  const keys = !side ? proButtons : side === 'left' ? leftButtons : rightButtons;
  const positions = unified
    ? !side ? unifiedBits : side === 'left' ? unifiedLeft : unifiedRight
    : side ? nativeBits : undefined;
  let mask = 0;
  for (let i = 0; i < keys.length; i++) {
    const pressed = Boolean(bits & (1 << (positions?.[i] ?? i)));
    out.buttons[keys[i]] = pressed;
    if (pressed) mask |= 1 << i;
  }
  out.l2 = Number(out.buttons.l2Btn);
  out.r2 = Number(out.buttons.r2Btn);
  const offset = unified ? 10 : 5;
  if (side !== 'right') {
    out.lx = axis(data.getUint16(offset, true) & 0xfff);
    out.ly = -axis(data.getUint16(offset + 1, true) >> 4);
  }
  if (side !== 'left') {
    const r = !unified && side === 'right' ? offset : offset + 3;
    out.rx = axis(data.getUint16(r, true) & 0xfff);
    out.ry = -axis(data.getUint16(r + 1, true) >> 4);
  }

  // Unified input has millivolts, not a reliable state-of-charge percentage.
  const power = data.getUint8(1);
  const level = (power >> 2) & 15;
  out.battery.known = !unified && level <= 9;
  out.battery.percent = out.battery.known ? Math.round(level * 100 / 9) : 0;
  out.battery.full = out.battery.known && level === 9;
  out.battery.charging = !unified && Boolean(power & 2);

  out.gyro.x = out.gyro.y = out.gyro.z = 0;
  // Right Joy-Con 2 reserves an extra byte for NFC status before the motion block.
  const start = id === 8 ? 16 : 15;
  motion.valid = unified ? data.getUint32(42, true) !== 0 : data.byteLength >= start + 30 && data.getUint8(start - 1) === 30;
  if (!motion.valid || unified) motion.sample = -1;
  if (!motion.valid) {
    out.accel.x = out.accel.y = out.accel.z = 0;
    return mask;
  }
  // Native X right, Y forward, Z up. The SDK uses X right, Y up, Z toward the player.
  const accel = unified ? 48 : start + 18;
  const stride = unified ? 2 : 4;
  out.accel.x = data.getInt16(accel, true) / 4096;
  out.accel.y = data.getInt16(accel + 2 * stride, true) / 4096;
  out.accel.z = -data.getInt16(accel + stride, true) / 4096;
  if (unified) {
    out.gyro.x = data.getInt16(54, true) / 8192;
    out.gyro.y = data.getInt16(58, true) / 8192;
    out.gyro.z = -data.getInt16(56, true) / 8192;
  } else {
    readOrientation(data, start, motion, out);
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

/** Loaded when the user connects a Switch 2 Pro or Joy-Con 2 HID device. */
export class Switch2ProSession {
  private readonly motion: Switch2Motion = { sample: -1, q: [], valid: false };
  private outputLength = 0;
  private sequence = 0;
  private rumbling = false;
  private starting = false;
  rumble = false;
  private forgetSelectedUsb?: () => Promise<void>;
  readonly encode = encodeSwitch2Side;

  constructor(private readonly device: HIDDevice, private readonly side?: 'left' | 'right') {
    for (const col of device.collections ?? []) {
      const report = col.outputReports?.find(rep => rep.reportId === (side ? 1 : 2));
      if (!report) continue;
      const bits = report.items?.reduce((sum, it) => sum + (it.reportSize ?? 0) * (it.reportCount ?? 0), 0);
      if (bits === (side ? 16 : 32) * 8 || bits === 63 * 8) this.outputLength = bits / 8;
    }
  }

  get hasMotion(): boolean { return this.motion.valid; }

  get waitingReason(): string {
    return this.side ? 'Waiting for Joy-Con 2 input.' : 'Select the same Switch 2 Pro with startSwitch2ProUsb() to start USB input.';
  }

  read(session: HidDeviceSession, event: HIDInputReportEvent, now: number, staleMs: number): boolean {
    const { reportId: id, data } = event;
    const changed = id !== session.lastInputId || now - session.lastReportAt > staleMs;
    if (changed) this.motion.sample = -1;
    const mask = readSwitch2Report(id, data, session.input, this.motion);
    if (mask === null) return false;
    this.rumble = this.outputLength > 0 && (id === 5 || Boolean(data.getUint8(this.side ? 8 : 11) & 8));
    if (changed) {
      session.reportTimes.length = session.reportTimesHead = 0;
      session.input.observedReportHz = null;
    }
    if (mask & ~session.prevBtnMask) session.lastActivityAt = now;
    session.prevBtnMask = mask;
    return true;
  }

  resetInput(input: UnifiedInputState): void {
    this.motion.sample = -1;
    this.motion.valid = this.rumble = false;
    input.lx = input.ly = input.rx = input.ry = input.l2 = input.r2 = 0;
    input.gyro.x = input.gyro.y = input.gyro.z = 0;
    input.accel.x = input.accel.y = input.accel.z = 0;
    input.battery.known = false;
    for (const name of this.side === 'left' ? leftButtons : this.side ? rightButtons : proButtons) input.buttons[name] = false;
  }

  async start(connected: () => boolean, streaming: () => boolean): Promise<boolean> {
    if (this.starting || !connected()) return false;
    if (streaming()) return true;
    this.starting = true;
    try {
      if (!await startSwitch2Usb(connected, forget => { this.forgetSelectedUsb = forget; })) return false;
      // The user may have selected a different controller in the second picker.
      for (let i = 0; i < 20 && connected() && !streaming(); i++) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      return connected() && streaming();
    } finally {
      this.starting = false;
    }
  }

  async forgetUsb(): Promise<void> {
    if (this.side) return;
    if (this.forgetSelectedUsb) return this.forgetSelectedUsb();
    await forgetReconnectedUsb(this.device);
  }

  async sendRumble(left?: Uint8Array, right?: Uint8Array): Promise<boolean> {
    const stop = !left && !right;
    if (!this.outputLength || (stop ? !this.rumbling : !this.rumble)) return false;
    const payload = new Uint8Array(this.outputLength);
    const sequence = this.sequence++;
    payload[0] = 0x50 | (sequence & 15);
    payload.set((this.side === 'right' ? right : left) ?? encodeSwitch2Side(), 1);
    if (!this.side) {
      payload[16] = payload[0];
      payload.set(right ?? encodeSwitch2Side(), 17);
    }
    // Keep a pending stop eligible for emergency reset until the write succeeds.
    // A delayed completion must never clear or interrupt a newer effect.
    if (!stop) this.rumbling = true;
    const report = this.side ? 0x01 : 0x02;
    try {
      await this.device.sendReport(report, payload);
    } catch (error) {
      if (!stop || this.sequence !== sequence + 1 || !this.device.opened) throw error;
      await this.device.sendReport(report, payload);
    }
    if (stop && this.sequence === sequence + 1) this.rumbling = false;
    return true;
  }
}
