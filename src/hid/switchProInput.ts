// First-generation Switch Pro and Joy-Con USB/Bluetooth reports.
import {
  GYRO_NORM_DEG_PER_SEC,
  SWITCH_PRO_GYRO_DEFAULT_LSB_PER_NORM,
  type ControllerIdentity,
  type DualSenseFirmwareInfo,
  type HidDeviceSession,
  type UnifiedInputState,
} from './index.js';
import { leftButtons, rightButtons } from './joyCon.js';
import { encodeSwitchHdRumbleSide } from './switchHdRumble.js';

export { encodeSwitchHdRumbleSide as encode };
const SWITCH_NEUTRAL_RUMBLE = encodeSwitchHdRumbleSide();
const SWITCH_PLAYER_LED_PATTERNS = [0x01, 0x03, 0x07, 0x0f];

// W3C standard button indices for the two sides of Chromium's L+R Gamepad.
function coveredSide(left: boolean) {
  const indices = left ? [4, 6, 8, 10, 12, 13, 14, 15, 17] : [0, 1, 2, 3, 5, 7, 9, 11, 16];
  const remaining: 'left' | 'right' = left ? 'right' : 'left';
  return {
    remaining,
    mask: indices.reduce((mask, i) => mask | (1 << i), 0),
    clear(out: UnifiedInputState) {
      if (left) out.lx = out.ly = out.l2 = 0;
      else out.rx = out.ry = out.r2 = 0;
      for (const name of left ? leftButtons : rightButtons) out.buttons[name] = false;
    },
  };
}
const coveredLeft = coveredSide(true);
const coveredRight = coveredSide(false);

export function matchJoyConPairs(
  entries: { pad: Pick<Gamepad, 'mapping' | 'index'>; baseId: Pick<ControllerIdentity, 'model' | 'productId'> }[],
  left: HidDeviceSession[] | undefined, right: HidDeviceSession[] | undefined, hidden: Set<number>,
) {
  const pairs = entries.filter(e => e.baseId.model === 'joycon' && e.baseId.productId === 0x200e);
  if (!pairs.length) return;
  // Count individual Gamepads first. Never pick an arbitrary pair among several.
  const available = (sessions?: HidDeviceSession[]) => {
    if (!sessions?.length) return 0;
    const pid = sessions[0].device.productId;
    const separate = entries.filter(e => e.baseId.model === 'joycon' && e.baseId.productId === pid).length;
    const live = sessions.filter(s => !s.lostPair || s.lostPair.lastReportAt !== s.lastReportAt);
    return Math.max(0, live.length - separate);
  };
  const leftCount = available(left), rightCount = available(right);
  if (leftCount >= pairs.length && rightCount >= pairs.length) {
    for (const { pad } of pairs) hidden.add(pad.index);
  } else if (pairs.length === 1 && pairs[0].pad.mapping === 'standard' && leftCount + rightCount === 1) {
    return { index: pairs[0].pad.index, covered: leftCount ? coveredLeft : coveredRight };
  }
}

export function reportLengths(device: HIDDevice) {
  let switchSubcmdLength = 48;
  let switchRumbleLength = 9;
  let switchUsb80Length = 0;

  for (const col of device.collections || []) {
    for (const rep of col.outputReports || []) {
      const byteLen = Math.ceil(
        (rep.items || []).reduce((acc, it) => acc + (it.reportSize || 0) * (it.reportCount || 0), 0) / 8
      );
      if (rep.reportId === 0x80) {
        switchUsb80Length = Math.max(1, byteLen);
      }
      if (rep.reportId === 0x01 && byteLen >= 10) {
        switchSubcmdLength = byteLen;
      }
      if (rep.reportId === 0x10 && byteLen >= 9) {
        switchRumbleLength = byteLen;
      }
    }
  }
  return { switchSubcmdLength, switchRumbleLength, switchUsb80Length };
}

export async function sendSwitchSubcommand(
  session: HidDeviceSession,
  subcmd: number,
  args: number[] = []
): Promise<void> {
  if (!session.device.opened) return;
  const len = Math.max(10 + args.length, session.switchSubcmdLength);
  const payload = new Uint8Array(len);
  payload[0] = session.switchPacketNum & 0x0f;
  session.switchPacketNum = (session.switchPacketNum + 1) & 0x0f;
  payload.set(SWITCH_NEUTRAL_RUMBLE, 1);
  payload.set(SWITCH_NEUTRAL_RUMBLE, 5);
  payload[9] = subcmd & 0xff;
  for (let i = 0; i < args.length; i++) {
    payload[10 + i] = args[i] & 0xff;
  }
  await session.device.sendReport(0x01, payload);
}

export async function sendRumble(session: HidDeviceSession, left?: Uint8Array, right?: Uint8Array): Promise<boolean> {
  const len = Math.max(9, session.switchRumbleLength);
  const payload = new Uint8Array(len);
  payload[0] = session.switchPacketNum & 0x0f;
  session.switchPacketNum = (session.switchPacketNum + 1) & 0x0f;
  const side = session.input.identity.joyCon?.side;
  payload.set(side !== 'right' && left ? left : SWITCH_NEUTRAL_RUMBLE, 1);
  payload.set(side !== 'left' && right ? right : SWITCH_NEUTRAL_RUMBLE, 5);
  await session.device.sendReport(0x10, payload);
  return true;
}

export function clearSwitchPendingAck(session: HidDeviceSession, result = false): void {
  const pending = session.switchPendingAck;
  if (!pending) return;
  session.switchPendingAck = null;
  clearTimeout(pending.timer);
  pending.resolve(result);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendSwitchUsbCmd(session: HidDeviceSession, cmd: number): Promise<void> {
  if (!session.device.opened) return;
  const payload = new Uint8Array(Math.max(1, session.switchUsb80Length));
  payload[0] = cmd & 0xff;
  await session.device.sendReport(0x80, payload);
}

export async function initSwitchSession(
  session: HidDeviceSession,
  playerIndex: number,
  connected: () => boolean
): Promise<void> {
  async function command(
    subcmd: number,
    args: number[] = [],
    retries = 2,
    expectedSpiAddr?: number
  ): Promise<boolean> {
    const timeoutMs = session.transport === 'bluetooth' ? 180 : 80;
    for (let attempt = 0; attempt < retries; attempt++) {
      if (!connected()) return false;
      clearSwitchPendingAck(session);
      const ackPromise = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          if (session.switchPendingAck?.resolve === resolve) {
            session.switchPendingAck = null;
          }
          resolve(false);
        }, timeoutMs);
        session.switchPendingAck = {
          subcmd,
          expectedSpiAddr,
          resolve,
          timer,
        };
      });
      try {
        await sendSwitchSubcommand(session, subcmd, args);
      } catch {
        clearSwitchPendingAck(session);
        return false;
      }
      if (await ackPromise) return true;
    }
    return false;
  }

  try {
    if (session.transport === 'usb') {
      await sendSwitchUsbCmd(session, 0x02).catch(() => {});
      await sleepMs(20);
      await sendSwitchUsbCmd(session, 0x04).catch(() => {});
      await sleepMs(20);
    }

    // Standard full 60Hz input mode (buttons + 12-bit sticks + 3x 6-axis IMU frames)
    await command(0x03, [0x30], 3);
    // Enable 6-axis IMU (gyroscope + accelerometer)
    await command(0x40, [0x01]);
    // Enable dual-band HD Rumble LRAs
    await command(0x48, [0x01]);
    // Set player indicator LEDs (P1..P4)
    await command(
      0x30,
      [SWITCH_PLAYER_LED_PATTERNS[playerIndex % SWITCH_PLAYER_LED_PATTERNS.length]]
    );
    // Read-only SPI user stick calibration (0x8010, 22 bytes) - takes priority when console-calibrated
    await command(0x10, [0x10, 0x80, 0x00, 0x00, 22], 2, 0x8010);
    // Read-only SPI factory stick calibration (0x603D, 18 bytes) - fallback for uncalibrated stick(s)
    const side = session.input.identity.joyCon?.side;
    if ((side !== 'right' && !session.switchUserCalLeft) || (side !== 'left' && !session.switchUserCalRight)) {
      await command(0x10, [0x3d, 0x60, 0x00, 0x00, 18], 3, 0x603d);
    }
    // Read-only SPI factory IMU calibration (0x6020, 24 bytes) for resting gyro zero-bias & scale
    await command(0x10, [0x20, 0x60, 0x00, 0x00, 24], 2, 0x6020);
    // Read-only device info (firmware major/minor version)
    await command(0x02, []);
  } catch {
    // Allow partial init if a third-party Pro-compatible pad rejects an optional subcommand
  }
}

export function readSwitchReply(session: HidDeviceSession, data: DataView): void {
  parseSwitchSpiCalibration(session, data);
  parseSwitchDeviceInfo(session, data);
  const pending = session.switchPendingAck;
  if (!pending || data.byteLength < 14 || !(data.getUint8(12) & 0x80) || data.getUint8(13) !== pending.subcmd) return;
  if (pending.expectedSpiAddr === undefined ||
      (data.byteLength >= 18 && data.getUint32(14, true) === pending.expectedSpiAddr)) {
    clearSwitchPendingAck(session, true);
  }
}

function parseSwitchDeviceInfo(session: HidDeviceSession, data: DataView): void {
  // WebHID report 0x21 (without reportId byte):
  // byte 12 = ACK (bit 7 set, e.g. 0x82), byte 13 = subcmd 0x02, byte 14 = fw major, byte 15 = fw minor
  if (data.byteLength < 17) return;
  if ((data.getUint8(12) & 0x80) === 0 || data.getUint8(13) !== 0x02) return;
  const major = data.getUint8(14);
  const minor = data.getUint8(15);
  if (major === 0 && minor === 0) return;
  const fw: DualSenseFirmwareInfo = {
    buildDate: '',
    buildTime: '',
    hwInfoHex: '',
    fwVersionHex: `v${major}.${minor}`,
  };
  session.firmwareInfo = fw;
  session.input.identity.firmwareInfo = fw;
}

function updateSwitchCalSource(session: HidDeviceSession): void {
  if (session.switchUserCalLeft || session.switchUserCalRight) {
    session.input.identity.calibrationSource = 'user_spi';
  } else if (session.switchFactoryCalApplied) {
    session.input.identity.calibrationSource = 'factory_spi';
  } else {
    session.input.identity.calibrationSource = 'default';
  }
}

function parseSwitchSpiCalibration(session: HidDeviceSession, data: DataView): void {
  // WebHID report 0x21 (without reportId byte):
  // byte 12 = ACK (bit 7 set), byte 13 = subcmd 0x10, bytes 14..17 = SPI addr LE, byte 18 = len, bytes 19.. = payload
  if (data.byteLength < 20) return;
  if ((data.getUint8(12) & 0x80) === 0 || data.getUint8(13) !== 0x10) return;
  const addr = data.getUint32(14, true);
  const spiLen = data.getUint8(18);
  if (spiLen > data.byteLength - 19) return;
  // Erased SPI reads as 0xff. Its signed -1 words are not IMU biases.
  if (new Uint8Array(data.buffer, data.byteOffset + 19, spiLen).every(v => v === 255)) return;

  const u12Pair = (o: number): [number, number] => {
    const b0 = data.getUint8(o);
    const b1 = data.getUint8(o + 1);
    const b2 = data.getUint8(o + 2);
    return [b0 | ((b1 & 0x0f) << 8), ((b1 >> 4) & 0x0f) | (b2 << 4)];
  };
  const validAxis = (center: number, minD: number, maxD: number) =>
    center >= 900 && center <= 3200 && minD >= 400 && minD <= 2400 && maxD >= 400 && maxD <= 2400;

  if (addr === 0x8010 && spiLen >= 22 && data.byteLength >= 41) {
    // User stick calibration at 0x8010: left magic 0xB2 0xA1 at [19..20] + 9B [21..29];
    // right magic 0xB2 0xA1 at [30..31] + 9B [32..40].
    if (data.getUint8(19) === 0xb2 && data.getUint8(20) === 0xa1) {
      const [lxMax, lyMax] = u12Pair(21);
      const [lxCtr, lyCtr] = u12Pair(24);
      const [lxMin, lyMin] = u12Pair(27);
      if (validAxis(lxCtr, lxMin, lxMax) && validAxis(lyCtr, lyMin, lyMax)) {
        session.switchCal.lx = { center: lxCtr, minDelta: lxMin, maxDelta: lxMax };
        session.switchCal.ly = { center: lyCtr, minDelta: lyMin, maxDelta: lyMax };
        session.switchUserCalLeft = true;
      }
    }
    if (data.getUint8(30) === 0xb2 && data.getUint8(31) === 0xa1) {
      const [rxCtr, ryCtr] = u12Pair(32);
      const [rxMin, ryMin] = u12Pair(35);
      const [rxMax, ryMax] = u12Pair(38);
      if (validAxis(rxCtr, rxMin, rxMax) && validAxis(ryCtr, ryMin, ryMax)) {
        session.switchCal.rx = { center: rxCtr, minDelta: rxMin, maxDelta: rxMax };
        session.switchCal.ry = { center: ryCtr, minDelta: ryMin, maxDelta: ryMax };
        session.switchUserCalRight = true;
      }
    }
    updateSwitchCalSource(session);
    return;
  }

  if (addr === 0x603d && spiLen >= 18 && data.byteLength >= 37) {
    // Factory stick calibration at 0x603D: only populate sticks not overridden by user SPI 0x8010
    const [lxMax, lyMax] = u12Pair(19);
    const [lxCtr, lyCtr] = u12Pair(22);
    const [lxMin, lyMin] = u12Pair(25);
    const [rxCtr, ryCtr] = u12Pair(28);
    const [rxMin, ryMin] = u12Pair(31);
    const [rxMax, ryMax] = u12Pair(34);

    if (!session.switchUserCalLeft && validAxis(lxCtr, lxMin, lxMax) && validAxis(lyCtr, lyMin, lyMax)) {
      session.switchCal.lx = { center: lxCtr, minDelta: lxMin, maxDelta: lxMax };
      session.switchCal.ly = { center: lyCtr, minDelta: lyMin, maxDelta: lyMax };
      session.switchFactoryCalApplied = true;
    }
    if (!session.switchUserCalRight && validAxis(rxCtr, rxMin, rxMax) && validAxis(ryCtr, ryMin, ryMax)) {
      session.switchCal.rx = { center: rxCtr, minDelta: rxMin, maxDelta: rxMax };
      session.switchCal.ry = { center: ryCtr, minDelta: ryMin, maxDelta: ryMax };
      session.switchFactoryCalApplied = true;
    }
    updateSwitchCalSource(session);
    return;
  }

  if (addr === 0x6020 && spiLen >= 18 && data.byteLength >= 37) {
    // Factory IMU calibration at 0x6020:
    // gyro raw offset (X, Y, Z) at 0x602C..0x6031 -> bytes 31..36
    // gyro sensitivity coeff (X, Y, Z at 936 deg/s) at 0x6032..0x6037 -> bytes 37..42
    const gxOff = data.getInt16(31, true);
    const gyOff = data.getInt16(33, true);
    const gzOff = data.getInt16(35, true);
    const validBias = (v: number) => Math.abs(v) <= 2048;
    const bx = validBias(gxOff) ? gxOff : 0;
    const by = validBias(gyOff) ? gyOff : 0;
    const bz = validBias(gzOff) ? gzOff : 0;
    session.gyroBias = { x: bx, y: by, z: bz };

    if (spiLen >= 24 && data.byteLength >= 43) {
      const defScale = 1 / SWITCH_PRO_GYRO_DEFAULT_LSB_PER_NORM;
      const axisScale = (coeff: number, bias: number): number => {
        const denom = coeff - bias;
        if (denom < 8000 || denom > 20000) return defScale;
        return 936 / denom / GYRO_NORM_DEG_PER_SEC;
      };
      session.gyroScale = {
        x: axisScale(data.getInt16(37, true), bx),
        y: axisScale(data.getInt16(39, true), by),
        z: axisScale(data.getInt16(41, true), bz),
      };
    }
  }
}

export function readSwitchProInput(session: HidDeviceSession, data: DataView, now: number): void {
  const input = session.input;
  const reportId = 0x30;
  // Battery (byte 1 in WebHID DataView): upper 3 bits = 0..4 bars, bit 4 (0x10) = charging
  const battByte = data.getUint8(1);
  const bars = Math.min(4, (battByte >> 5) & 0x07);
  input.battery.percent = bars * 25;
  input.battery.charging = Boolean(battByte & 0x10);
  input.battery.full = bars >= 4;
  input.battery.known = true;

  // Standard Switch Pro 24-bit buttons (bytes 2, 3, 4 in WebHID DataView)
  const side = input.identity.joyCon?.side;
  const bRight = side === 'left' ? 0 : data.getUint8(2);
  const bShared = data.getUint8(3) & (side === 'left' ? 0x29 : side === 'right' ? 0x16 : 0x3f);
  const bLeft = side === 'right' ? 0 : data.getUint8(4);
  const rail = side ? (bLeft | bRight) & 0x30 : 0;
  input.buttons.sr = Boolean(rail & 0x10);
  input.buttons.sl = Boolean(rail & 0x20);

  // Physical diamond mapping aligned with W3C Gamepad / ButtonMatrixWidget:
  // bottom = B -> cross, right = A -> circle, left = Y -> square, top = X -> triangle
  input.buttons.square = Boolean(bRight & 0x01); // Y
  input.buttons.triangle = Boolean(bRight & 0x02); // X
  input.buttons.cross = Boolean(bRight & 0x04); // B
  input.buttons.circle = Boolean(bRight & 0x08); // A
  input.buttons.r1 = Boolean(bRight & 0x40); // R
  input.buttons.r2Btn = Boolean(bRight & 0x80); // ZR

  input.buttons.create = Boolean(bShared & 0x01); // Minus
  input.buttons.options = Boolean(bShared & 0x02); // Plus
  input.buttons.r3 = Boolean(bShared & 0x04); // Right stick click
  input.buttons.l3 = Boolean(bShared & 0x08); // Left stick click
  input.buttons.ps = Boolean(bShared & 0x10); // Home
  input.buttons.touchpadClick = Boolean(bShared & 0x20); // Capture

  input.buttons.down = Boolean(bLeft & 0x01);
  input.buttons.up = Boolean(bLeft & 0x02);
  input.buttons.right = Boolean(bLeft & 0x04);
  input.buttons.left = Boolean(bLeft & 0x08);
  input.buttons.l1 = Boolean(bLeft & 0x40); // L
  input.buttons.l2Btn = Boolean(bLeft & 0x80); // ZL

  // Switch Pro shoulder triggers are digital microswitches (0 or 1)
  input.l2 = input.buttons.l2Btn ? 1 : 0;
  input.r2 = input.buttons.r2Btn ? 1 : 0;

  // Track fresh button edge press for multi-controller pill highlight
  const btnMask = rail | (bRight & 0xcf) | ((bShared & 0x3f) << 8) | ((bLeft & 0xcf) << 16);
  if ((btnMask & ~session.prevBtnMask) !== 0) {
    session.lastActivityAt = now;
  }
  session.prevBtnMask = btnMask;

  // 12-bit analog sticks with ZERO hidden software deadzone (calibrated against factory SPI bounds)
  const normAxis = (raw: number, cal: HidDeviceSession['switchCal']['lx']): number => {
    const diff = raw - cal.center;
    const denom = diff >= 0 ? cal.maxDelta : cal.minDelta;
    const v = denom > 0 ? diff / denom : 0;
    return Math.max(-1, Math.min(1, v));
  };

  const lxRaw = data.getUint8(5) | ((data.getUint8(6) & 0x0f) << 8);
  const lyRaw = ((data.getUint8(6) >> 4) & 0x0f) | (data.getUint8(7) << 4);
  const rxRaw = data.getUint8(8) | ((data.getUint8(9) & 0x0f) << 8);
  const ryRaw = ((data.getUint8(9) >> 4) & 0x0f) | (data.getUint8(10) << 4);

  input.lx = side === 'right' ? 0 : normAxis(lxRaw, session.switchCal.lx);
  input.ly = side === 'right' ? 0 : -normAxis(lyRaw, session.switchCal.ly); // Switch Y+ is Up; standard Gamepad Y+ is Down
  input.rx = side === 'left' ? 0 : normAxis(rxRaw, session.switchCal.rx);
  input.ry = side === 'left' ? 0 : -normAxis(ryRaw, session.switchCal.ry);

  // 6-axis IMU in report 0x30 (3 sequential 12-byte samples starting at byte 12 in WebHID DataView)
  if (reportId === 0x30 && data.byteLength >= 48) {
    let sumAx = 0;
    let sumAy = 0;
    let sumAz = 0;
    let sumGx = 0;
    let sumGy = 0;
    let sumGz = 0;
    for (let s = 0; s < 3; s++) {
      const base = 12 + s * 12;
      sumAx += data.getInt16(base + 0, true);
      sumAy += data.getInt16(base + 2, true);
      sumAz += data.getInt16(base + 4, true);
      sumGx += data.getInt16(base + 6, true);
      sumGy += data.getInt16(base + 8, true);
      sumGz += data.getInt16(base + 10, true);
    }
    // The original right Joy-Con's IMU is mounted with Y and Z reversed.
    const sign = side === 'right' ? -1 : 1;
    const avgAx = sumAx / 3;
    const avgAy = sign * sumAy / 3;
    const avgAz = sign * sumAz / 3;
    const avgGx = sumGx / 3 - session.gyroBias.x;
    const avgGy = sign * (sumGy / 3 - session.gyroBias.y);
    const avgGz = sign * (sumGz / 3 - session.gyroBias.z);

    const clampAcc = (v: number) => Math.max(-8, Math.min(8, v)) + 0;
    const clampGyro = (v: number) => Math.max(-4, Math.min(4, v)) + 0;
    // Normalized to Gamepadly's canonical frame (+X right, +Y up, +Z toward player, matching DualSense & SDL3).
    // Native Switch Pro 1 (057E:2009) hardware IMU is (+X forward, +Y left, +Z up), so both accel and gyro
    // share the exact proper right-handed basis change: (-Pro1.Y, +Pro1.Z, -Pro1.X), det = +1.
    // Accel is in g (±8g); gyro is normalized to GYRO_NORM_DEG_PER_SEC (1.0 = 500 °/s, full scale ±2000 °/s).
    input.accel.x = clampAcc(-avgAy / 4096);
    input.accel.y = clampAcc(avgAz / 4096);
    input.accel.z = clampAcc(-avgAx / 4096);
    input.gyro.x = clampGyro(-avgGy * session.gyroScale.y);
    input.gyro.y = clampGyro(avgGz * session.gyroScale.z);
    input.gyro.z = clampGyro(-avgGx * session.gyroScale.x);
  }
}
