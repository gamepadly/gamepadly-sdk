/**
 * @gamepadly/sdk — Cross-Brand Controller Protocol & Capability Layer
 *
 * Key guarantees:
 * - ZERO hidden deadzone on raw analog axes (micro-drift is never masked in diagnostics)
 * - Complete 18-button standard mapping (including L3/R3/Create/Options/Home/Touchpad)
 * - Multi-controller slot addressing (P1–P4) across WebHID + Gamepad API
 * - Native Xbox Series Impulse Triggers (`trigger-rumble` in Chrome/Edge 126+, zero install)
 * - Sony DualSense (0x054C:0x0CE6) & DualSense Edge (0x054C:0x0DF2) via WebHID (USB 0x02 & BT 0x31 CRC32)
 *   - Official 10-zone Adaptive Triggers (works over BOTH USB & Bluetooth, zero companion needed!)
 *   - 6-axis Gyro/Accel, dual-finger Touchpad, Battery, RGB Lightbar, read-only firmware metadata
 *   - Speaker amplifier unlock for optional 4ch USB audio workflows
 * - Nintendo Switch Pro (0x057E:0x2009) via WebHID: dual-band LRA HD Rumble, 6-axis Gyro/Accel, read-only SPI calibration
 * - SSR-safe (never crashes when `window` / `navigator` are unavailable during static prerendering)
 */

export type TransportType = 'usb' | 'bluetooth' | 'unknown' | 'disconnected';
export type AudioRouteMode = 'speaker' | 'headphone' | 'both';
export type MuteLedMode = 'off' | 'on' | 'pulse';
export type ControllerBrand = 'sony' | 'xbox' | 'nintendo' | 'generic' | 'none';
export type ControllerModel =
  | 'dualsense'
  | 'dualsense_edge'
  | 'dualshock4'
  | 'xbox_series'
  | 'xbox_one'
  | 'xbox_360'
  | 'switch_pro'
  | 'switch2_pro'
  | 'joycon'
  | 'generic'
  | 'none';

export type CapabilityId =
  | 'standard_input'
  | 'analog_triggers'
  | 'dual_motor_rumble'
  | 'impulse_triggers'
  | 'hd_rumble'
  | 'adaptive_triggers'
  | 'audio_haptics'
  | 'controller_speaker'
  | 'gyro'
  | 'accelerometer'
  | 'touchpad'
  | 'lightbar'
  | 'battery';

export type CapabilityAvailability =
  | 'ready'
  | 'permission_required'
  | 'bridge_required'
  | 'configuration_required'
  | 'unsupported'
  | 'unknown'
  | 'disconnected'
  | 'busy';

export interface CapabilityStatus {
  inherent: boolean;
  availability: CapabilityAvailability;
  reason?: string;
}

export interface DualSenseFirmwareInfo {
  buildDate: string;
  buildTime: string;
  hwInfoHex: string;
  fwVersionHex: string;
}

export type CalibrationSource = 'user_spi' | 'factory_spi' | 'default';

export interface ControllerIdentity {
  brand: ControllerBrand;
  model: ControllerModel;
  displayName: string;
  rawId: string;
  vendorId?: number;
  productId?: number;
  transport: TransportType;
  source: 'webhid' | 'gamepad' | 'keyboard_mouse' | 'none';
  firmwareInfo?: DualSenseFirmwareInfo;
  /** How analog stick bounds were calibrated on WebHID controllers (Switch Pro SPI). */
  calibrationSource?: CalibrationSource;
}

export type ButtonName =
  | 'cross'
  | 'circle'
  | 'square'
  | 'triangle'
  | 'l1'
  | 'r1'
  | 'l2Btn'
  | 'r2Btn'
  | 'l3'
  | 'r3'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'create'
  | 'options'
  | 'ps'
  | 'touchpadClick'
  | 'mute'
  | 'fnL'
  | 'fnR'
  | 'paddleL'
  | 'paddleR';

export type TriggerEffectSpec =
  | { type: 'off' }
  | { type: 'feedback'; startZone: number; strength: number }
  | { type: 'slope'; startZone: number; endZone: number; startStrength: number; endStrength: number }
  | { type: 'weapon'; startZone: number; endZone: number; strength: number }
  | { type: 'vibration'; startZone: number; amplitude: number; frequencyHz: number };

export interface BatteryStatus {
  percent: number;
  charging: boolean;
  full: boolean;
  known: boolean;
}

export interface TouchFinger {
  active: boolean;
  x: number; // 0..1
  y: number; // 0..1
}

/**
 * How the active input snapshot's buttons and axes were mapped.
 * - `standard`: browser reports the W3C "standard" Gamepad layout (indices are reliable)
 * - `nonstandard`: browser reports `mapping === ''`; indices are read as if standard and may be misnamed
 * - `custom`: a `GamepadMappingRule` matched this pad and remapped it
 * - `hid`: decoded directly from WebHID reports (always correct)
 * - `none`: keyboard/mouse fallback or disconnected
 */
export type InputMapping = 'standard' | 'nonstandard' | 'custom' | 'hid' | 'none';

/** Raw axis source for a remapped stick axis. */
export type GamepadAxisSource = number | { index: number; invert?: boolean };

/** Raw source for a remapped analog trigger (0..1). */
export type GamepadTriggerSource =
  | { button: number }
  /** `range: 'signed'` (default) treats -1 as released and 1 as fully pressed; `'unsigned'` reads 0..1. */
  | { axis: number; range?: 'signed' | 'unsigned' };

/**
 * Custom Gamepad API layout for controllers the browser exposes with a non-standard mapping
 * (common in Firefox and Safari, and for some third-party pads). Unlisted buttons/axes keep their
 * W3C standard index. Pass rules via `createGamepadly({ gamepadMappings })` or
 * `manager.setGamepadMappings()`.
 */
export interface GamepadMappingRule {
  /** Return true when this rule applies, e.g. `(pad) => pad.mapping === '' && pad.id.includes('054c')`. */
  match: (pad: { id: string; mapping: string; index: number }) => boolean;
  /** SDK button name → raw `pad.buttons[]` index. */
  buttons?: Partial<Record<ButtonName, number>>;
  /** Stick axis → raw `pad.axes[]` index (optionally inverted). */
  axes?: Partial<Record<'lx' | 'ly' | 'rx' | 'ry', GamepadAxisSource>>;
  /** Analog trigger → raw button or axis. */
  triggers?: Partial<Record<'l2' | 'r2', GamepadTriggerSource>>;
}

export interface VirtualInputSnapshot {
  /** True while the virtual controller is mounted and active. */
  active: boolean;
  /** Left analog stick X/Y in `-1..1` (right / down positive). */
  lx: number;
  ly: number;
  /** Right analog stick X/Y in `-1..1`. */
  rx: number;
  ry: number;
  /** Analog left / right trigger pull depth in `0..1`. */
  l2: number;
  r2: number;
  /** Pressed digital buttons (SDK position-based button names). */
  buttons: Partial<Record<ButtonName, boolean>>;
  /** Optional button-legend brand for prompt matching (defaults to `'nintendo'`). */
  brand?: ControllerBrand;
}

export interface VirtualInputSource {
  getSnapshot(): Readonly<VirtualInputSnapshot>;
  /** Optional side-effect-free read used by capability polling so fast-tap latches are not consumed. */
  peekSnapshot?(): Readonly<VirtualInputSnapshot>;
  /** Optional listener invoked when virtual `active` state or legend `brand` changes. */
  subscribe?(listener: () => void): () => void;
}

/** Internal symbol attached by `installVirtualGamepadShim()` so core HID reads physical gamepads without consuming virtual fast-tap latches. */
const BASE_GAMEPADS_SYMBOL = Symbol.for('gamepadly.getBaseGamepads');

/** Prefix used by `@gamepadly/sdk/handheld`'s optional `navigator.getGamepads()` shim so core HID never double-counts it as physical hardware. */
export const VIRTUAL_GAMEPAD_ID_PREFIX = 'Gamepadly Virtual Handheld';

export const VIRTUAL_PAD_IDENTITY: ControllerIdentity = {
  brand: 'nintendo',
  model: 'generic',
  displayName: 'Virtual Handheld',
  rawId: 'gamepadly-virtual-handheld',
  transport: 'unknown',
  source: 'gamepad',
};

function clampUnitAxis(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

function clampUnitTrigger(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

/**
 * Fuses an optional `VirtualInputSnapshot` onto a `UnifiedInputState` without mutating `base`.
 * - Inactive or absent virtual snapshots return `base` unchanged.
 * - Connected physical controllers keep their hardware identity/sensors while blending active virtual inputs.
 * - When no physical controller is connected, exposes a standard `'gamepad'` snapshot so every game
 *   reading `UnifiedInputState` or `ActionTracker` works with zero game-code changes.
 */
export function mergeVirtualInputState(
  base: UnifiedInputState,
  virtual: Readonly<VirtualInputSnapshot> | null | undefined
): UnifiedInputState {
  if (!virtual || !virtual.active) {
    return base;
  }
  const vLx = clampUnitAxis(virtual.lx);
  const vLy = clampUnitAxis(virtual.ly);
  const vRx = clampUnitAxis(virtual.rx);
  const vRy = clampUnitAxis(virtual.ry);
  const vL2 = clampUnitTrigger(virtual.l2);
  const vR2 = clampUnitTrigger(virtual.r2);

  const hasPhysical = base.connected && base.source !== 'keyboard_mouse';
  const out: UnifiedInputState = hasPhysical
    ? {
        ...base,
        buttons: { ...base.buttons },
      }
    : (() => {
        const empty = createEmptyInput();
        empty.connected = true;
        empty.source = 'gamepad';
        empty.mapping = 'standard';
        empty.deviceName = VIRTUAL_PAD_IDENTITY.displayName;
        empty.isDualSense = false;
        empty.identity =
          virtual.brand && virtual.brand !== VIRTUAL_PAD_IDENTITY.brand
            ? { ...VIRTUAL_PAD_IDENTITY, brand: virtual.brand }
            : VIRTUAL_PAD_IDENTITY;
        return empty;
      })();

  if (hasPhysical) {
    if (Math.hypot(vLx, vLy) > Math.hypot(base.lx, base.ly)) {
      out.lx = vLx;
      out.ly = vLy;
    }
    if (Math.hypot(vRx, vRy) > Math.hypot(base.rx, base.ry)) {
      out.rx = vRx;
      out.ry = vRy;
    }
    out.l2 = Math.max(clampUnitTrigger(base.l2), vL2);
    out.r2 = Math.max(clampUnitTrigger(base.r2), vR2);
  } else {
    out.lx = vLx;
    out.ly = vLy;
    out.rx = vRx;
    out.ry = vRy;
    out.l2 = vL2;
    out.r2 = vR2;
  }

  if (virtual.buttons) {
    for (const key of Object.keys(virtual.buttons) as ButtonName[]) {
      if (virtual.buttons[key] && Object.prototype.hasOwnProperty.call(out.buttons, key)) {
        out.buttons[key] = true;
      }
    }
  }

  out.buttons.l2Btn = Boolean(out.buttons.l2Btn || out.l2 > 0.5);
  out.buttons.r2Btn = Boolean(out.buttons.r2Btn || out.r2 > 0.5);
  return out;
}

export interface DualSenseControllerManagerOptions {
  /** Custom layouts for Gamepad API controllers; the first matching rule wins. */
  gamepadMappings?: GamepadMappingRule[];
}

export interface UnifiedInputState {
  /** Unmapped browser buttons, in the original index order. */
  rawButtons?: readonly boolean[];
  gamepadButtonCount?: number;
  sessionId?: string;
  connected: boolean;
  source: 'webhid' | 'gamepad' | 'keyboard_mouse' | 'none';
  /** How buttons/axes were mapped for this snapshot (see `InputMapping`). */
  mapping: InputMapping;
  deviceName: string;
  isDualSense: boolean;
  identity: ControllerIdentity;
  /** Raw un-deadzoned axes (-1..1). Use applyDeadzone() in games if smoothing is desired. */
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number; // 0..1
  r2: number; // 0..1
  buttons: Record<ButtonName, boolean>;
  touch: TouchFinger;
  touch2: TouchFinger;
  gyro: {
    /** Pitch angular velocity normalized to `GYRO_NORM_DEG_PER_SEC` (1.0 ≈ 500 °/s, full scale ≈ ±4.0). */
    x: number;
    /** Yaw angular velocity normalized to `GYRO_NORM_DEG_PER_SEC`. */
    y: number;
    /** Roll angular velocity normalized to `GYRO_NORM_DEG_PER_SEC`. */
    z: number;
  };
  accel: {
    /** Linear acceleration in g (+X right). */
    x: number;
    /** Linear acceleration in g (+Y up; +1.0 when resting flat). */
    y: number;
    /** Linear acceleration in g (+Z toward player). */
    z: number;
  };
  battery: BatteryStatus;
  /** Browser-observed WebHID inputreport frequency (Hz). Null when not streaming WebHID. */
  observedReportHz: number | null;
}

interface ExtendedHapticActuator {
  effects?: readonly string[];
  playEffect?: (
    type: string,
    params: {
      startDelay?: number;
      duration: number;
      weakMagnitude?: number;
      strongMagnitude?: number;
      leftTrigger?: number;
      rightTrigger?: number;
    }
  ) => Promise<string | void>;
  reset?: () => Promise<string | void>;
}

type ExtendedGamepad = Omit<Gamepad, 'vibrationActuator'> & {
  vibrationActuator?: ExtendedHapticActuator | null;
};

export interface SwitchHdRumbleSide {
  /** High-band frequency in Hz (81.75 - 1252.6 Hz, default 320 Hz) */
  highFreqHz: number;
  /** High-band amplitude (0.0 - 1.0, safely clamped at 0.85 to protect LRAs) */
  highAmp: number;
  /** Low-band frequency in Hz (40.88 - 626.3 Hz, default 160 Hz) */
  lowFreqHz: number;
  /** Low-band amplitude (0.0 - 1.0, safely clamped at 0.85 to protect LRAs) */
  lowAmp: number;
}

export interface SwitchHdRumbleSpec {
  left?: SwitchHdRumbleSide;
  right?: SwitchHdRumbleSide;
  /** Auto-stop duration in ms (default 220, clamped 30..2500) */
  durationMs?: number;
}

/** W3C "standard" Gamepad button indices for each SDK button name. */
const STANDARD_GAMEPAD_BUTTON_INDEX: ReadonlyArray<readonly [ButtonName, number]> = [
  ['cross', 0], ['circle', 1], ['square', 2], ['triangle', 3],
  ['l1', 4], ['r1', 5], ['l2Btn', 6], ['r2Btn', 7],
  ['create', 8], ['options', 9], ['l3', 10], ['r3', 11],
  ['up', 12], ['down', 13], ['left', 14], ['right', 15],
  ['ps', 16], ['touchpadClick', 17],
];

const SONY_VENDOR_ID = 0x054c;
const DUALSENSE_PIDS = [0x0ce6, 0x0df2];
const NINTENDO_VENDOR_ID = 0x057e;
const SWITCH_PRO_PIDS = [0x2009];
const SWITCH_NEUTRAL_RUMBLE = new Uint8Array([0x00, 0x01, 0x40, 0x40]);

/** Physical angular velocity (°/s) corresponding to normalized `gyro.{x,y,z} === 1.0`. */
export const GYRO_NORM_DEG_PER_SEC = 500;
/** Nominal Switch Pro LSM6DS3 sensitivity (70 mdps/LSB ≈ 14.2842 LSB/(°/s) -> ~7142.1 LSB per 500 °/s). */
const SWITCH_PRO_GYRO_DEFAULT_LSB_PER_NORM = GYRO_NORM_DEG_PER_SEC * (13371 / 936);
const IMU_REPORT_STALE_MS = 600;
const REPORT_RATE_WINDOW_MS = 500;
const REPORT_RATE_GAP_RESET_MS = 250;
const REPORT_RATE_MIN_SPAN_MS = 45;
const REPORT_RATE_MIN_SAMPLES = 6;
const REPORT_RATE_MAX_SAMPLES = 640;

function encodeSwitchAmpStep(rawAmp: number): number {
  if (!Number.isFinite(rawAmp) || rawAmp <= 0.01) return 0;
  // Cap at 0.85 to avoid overdriving the Linear Resonant Actuators (LRAs)
  const amp = Math.min(0.85, Math.max(0, rawAmp));
  if (amp >= 0.23) {
    return Math.min(100, Math.round(Math.log2(amp * 8.7) * 32.0));
  }
  if (amp >= 0.12) {
    return Math.round(Math.log2(amp * 17.0) * 16.0);
  }
  return Math.max(1, Math.round((amp / 0.12) * 16.0));
}

/**
 * Encodes one side (Left or Right LRA) of Nintendo Switch Pro HD Rumble into the 4-byte HID payload.
 * Returns neutral off `[0x00, 0x01, 0x40, 0x40]` when both band amplitudes are silent.
 */
export function encodeSwitchHdRumbleSide(side?: SwitchHdRumbleSide): Uint8Array {
  if (!side) {
    return SWITCH_NEUTRAL_RUMBLE.slice();
  }
  const hiAmp = Number.isFinite(side.highAmp) ? side.highAmp : 0;
  const loAmp = Number.isFinite(side.lowAmp) ? side.lowAmp : 0;
  if (hiAmp <= 0.01 && loAmp <= 0.01) {
    return SWITCH_NEUTRAL_RUMBLE.slice();
  }

  const hfHz = Math.max(81.75, Math.min(1252.6, Number.isFinite(side.highFreqHz) ? side.highFreqHz : 320));
  const lfHz = Math.max(40.88, Math.min(626.3, Number.isFinite(side.lowFreqHz) ? side.lowFreqHz : 160));

  const encodedHf = Math.round(Math.log2(hfHz / 10.0) * 32.0);
  const encodedLf = Math.round(Math.log2(lfHz / 10.0) * 32.0);

  const hf = Math.max(0, Math.min(0x01fc, (encodedHf - 0x60) * 4));
  const lf = Math.max(0x01, Math.min(0x7f, encodedLf - 0x40));

  const hfStep = encodeSwitchAmpStep(hiAmp);
  const lfStep = encodeSwitchAmpStep(loAmp);

  const hfAmpByte = Math.min(0xc8, hfStep * 2);
  const lfAmpParity = (lfStep & 1) !== 0 ? 0x80 : 0x00;
  const lfAmpLo = Math.min(0x72, (lfStep >> 1) + 0x40);

  return new Uint8Array([
    hf & 0xff,
    (hfAmpByte + ((hf >> 8) & 0x01)) & 0xff,
    (lf | lfAmpParity) & 0xff,
    lfAmpLo & 0xff,
  ]);
}

export function applyDeadzone(value: number, threshold = 0.06): number {
  const abs = Math.abs(value);
  if (abs <= threshold) return 0;
  const scaled = (abs - threshold) / (1 - threshold);
  return Math.sign(value) * Math.max(0, Math.min(1, scaled));
}

/** Parses the USB vendor id from Chrome (`Vendor: 054c Product: 0ce6`) or Firefox (`54c-ce6-Name` / `054c-0ce6-Name`) ids. */
function parseGamepadVendorId(lower: string): string | undefined {
  return (lower.match(/vendor:\s*([0-9a-f]{1,4})(?![0-9a-f])/) ?? lower.match(/^([0-9a-f]{1,4})-[0-9a-f]{1,4}-/))?.[1]?.padStart(4, '0');
}

/** Parses the USB product id from Chrome (`Vendor: 054c Product: 0ce6`) or Firefox (`54c-ce6-Name` / `054c-0ce6-Name`) ids. */
function parseGamepadProductId(lower: string): string | undefined {
  return (lower.match(/product:\s*([0-9a-f]{1,4})(?![0-9a-f])/) ?? lower.match(/^[0-9a-f]{1,4}-([0-9a-f]{1,4})-/))?.[1]?.padStart(4, '0');
}

type KnownBrand = 'sony' | 'xbox' | 'nintendo';

/**
 * Brand detection prefers the USB vendor id. Name heuristics are only a fallback because names
 * overlap: e.g. the Xbox Series controller reports itself as "Xbox Wireless Controller", which
 * must not match Sony's generic "Wireless Controller".
 */
function detectGamepadBrand(lower: string): KnownBrand | undefined {
  const vendor = parseGamepadVendorId(lower);
  if (vendor === '054c') return 'sony';
  if (vendor === '045e') return 'xbox';
  if (vendor === '057e') return 'nintendo';
  if (vendor) return undefined; // another vendor: generic controller (third-party pads often reuse names)

  if (/x-?box|xinput|microsoft/.test(lower)) return 'xbox';
  if (/dualsense|dualshock|wireless controller/.test(lower)) return 'sony';
  if (/nintendo|pro controller|joy-con|switch/.test(lower)) return 'nintendo';
  return undefined;
}

export function identifyGamepadFromId(rawId: string): Omit<ControllerIdentity, 'source' | 'transport'> {
  const lower = (rawId || '').toLowerCase();
  const parsedVidHex = parseGamepadVendorId(lower);
  const parsedPidHex = parseGamepadProductId(lower);
  const parsedVid = parsedVidHex ? Number.parseInt(parsedVidHex, 16) : undefined;
  const parsedPid = parsedPidHex ? Number.parseInt(parsedPidHex, 16) : undefined;
  const pidMatches = (...hexIds: string[]) => Boolean(parsedPidHex && hexIds.includes(parsedPidHex));
  const brand = detectGamepadBrand(lower);
  if (brand === 'sony') {
    if (pidMatches('0df2') || /0df2|edge/.test(lower)) {
      return { brand: 'sony', model: 'dualsense_edge', displayName: 'DualSense Edge', rawId, vendorId: 0x054c, productId: parsedPid ?? 0x0df2 };
    }
    if (pidMatches('0ce6') || /0ce6|dualsense/.test(lower)) {
      return { brand: 'sony', model: 'dualsense', displayName: 'PlayStation DualSense', rawId, vendorId: 0x054c, productId: parsedPid ?? 0x0ce6 };
    }
    if (pidMatches('05c4', '09cc', '0ba0') || /05c4|09cc|0ba0|dualshock/.test(lower)) {
      return { brand: 'sony', model: 'dualshock4', displayName: 'DualShock 4', rawId, vendorId: 0x054c, productId: parsedPid };
    }
    // Unknown Sony PID or ambiguous "Wireless Controller" without VID/PID: do not assume DualSense
    return { brand: 'sony', model: 'generic', displayName: 'PlayStation Controller', rawId, vendorId: 0x054c, productId: parsedPid };
  }
  if (brand === 'xbox') {
    if (pidMatches('0b12', '0b13', '0b00', '0b05', '0b20', '0b21', '0b22') || /0b12|0b13|0b20|0b21|0b22|series/.test(lower)) {
      return { brand: 'xbox', model: 'xbox_series', displayName: 'Xbox Wireless Controller', rawId, vendorId: 0x045e, productId: parsedPid };
    }
    if (pidMatches('02d1', '02dd', '02e3', '02ea', '02fd', '02e0') || /02d1|02dd|02e3|02ea|02fd|x-?box one/.test(lower)) {
      return { brand: 'xbox', model: 'xbox_one', displayName: 'Xbox One Controller', rawId, vendorId: 0x045e, productId: parsedPid };
    }
    if (pidMatches('028e', '028f', '0291', '0719') || /028e|360/.test(lower)) {
      return { brand: 'xbox', model: 'xbox_360', displayName: 'Xbox 360 Controller', rawId, vendorId: 0x045e, productId: parsedPid };
    }
    return { brand: 'xbox', model: 'xbox_series', displayName: 'Xbox Controller', rawId, vendorId: 0x045e, productId: parsedPid };
  }
  if (brand === 'nintendo') {
    if (pidMatches('2069') || /2069|pro 2|switch 2/.test(lower)) {
      return { brand: 'nintendo', model: 'switch2_pro', displayName: 'Nintendo Switch 2 Pro Controller', rawId, vendorId: 0x057e, productId: parsedPid ?? 0x2069 };
    }
    if (pidMatches('2006', '2007') || /joy-con|2006|2007/.test(lower)) {
      return { brand: 'nintendo', model: 'joycon', displayName: 'Nintendo Joy-Con', rawId, vendorId: 0x057e, productId: parsedPid };
    }
    return { brand: 'nintendo', model: 'switch_pro', displayName: 'Nintendo Switch Pro Controller', rawId, vendorId: 0x057e, productId: parsedPid ?? 0x2009 };
  }
  if (rawId) {
    return {
      brand: 'generic',
      model: 'generic',
      displayName: rawId.split('(')[0].trim() || rawId,
      rawId,
      vendorId: parsedVid,
      productId: parsedPid,
    };
  }
  return { brand: 'none', model: 'none', displayName: 'No Controller Detected', rawId: '' };
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (zlib polynomial) over `[seedByte, reportId, ...bytes]`, as appended to DualSense Bluetooth output reports. */
export function crc32WithSeed(seedByte: number, reportId: number, bytes: Uint8Array): number {
  let crc = 0xffffffff;
  crc = CRC32_TABLE[(crc ^ seedByte) & 0xff] ^ (crc >>> 8);
  crc = CRC32_TABLE[(crc ^ reportId) & 0xff] ^ (crc >>> 8);
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function encodeTriggerEffect(spec: TriggerEffectSpec): Uint8Array {
  const out = new Uint8Array(11);
  if (spec.type === 'off') {
    out[0] = 0x05;
    return out;
  }

  if (spec.type === 'feedback' || spec.type === 'slope') {
    out[0] = 0x21;
    const forces = new Array<number>(10).fill(0);
    if (spec.type === 'feedback') {
      const s = Math.max(0, Math.min(9, Math.round(spec.startZone)));
      const f = Math.max(1, Math.min(8, Math.round(spec.strength)));
      for (let i = s; i < 10; i++) forces[i] = f;
    } else {
      const s = Math.max(0, Math.min(8, Math.round(spec.startZone)));
      const e = Math.max(s + 1, Math.min(9, Math.round(spec.endZone)));
      for (let i = s; i <= e; i++) {
        const t = (i - s) / (e - s);
        forces[i] = Math.max(
          1,
          Math.min(8, Math.round(spec.startStrength + t * (spec.endStrength - spec.startStrength)))
        );
      }
    }

    let activeZones = 0;
    let forceZones = 0;
    for (let i = 0; i < 10; i++) {
      const f = forces[i];
      if (f > 0) {
        activeZones |= 1 << i;
        forceZones |= ((f - 1) & 0x07) << (3 * i);
      }
    }
    out[1] = activeZones & 0xff;
    out[2] = (activeZones >> 8) & 0xff;
    out[3] = forceZones & 0xff;
    out[4] = (forceZones >> 8) & 0xff;
    out[5] = (forceZones >> 16) & 0xff;
    out[6] = (forceZones >> 24) & 0xff;
    return out;
  }

  if (spec.type === 'weapon') {
    const s = Math.max(2, Math.min(7, Math.round(spec.startZone)));
    const e = Math.max(s + 1, Math.min(8, Math.round(spec.endZone)));
    const f = Math.max(1, Math.min(8, Math.round(spec.strength)));
    const startEnd = (1 << s) | (1 << e);
    out[0] = 0x25;
    out[1] = startEnd & 0xff;
    out[2] = (startEnd >> 8) & 0xff;
    out[3] = (f - 1) & 0x07;
    return out;
  }

  // vibration (0x26)
  const s = Math.max(0, Math.min(9, Math.round(spec.startZone)));
  const a = Math.max(1, Math.min(8, Math.round(spec.amplitude)));
  const freq = Math.max(1, Math.min(255, Math.round(spec.frequencyHz)));
  let activeZones = 0;
  let ampZones = 0;
  for (let i = s; i < 10; i++) {
    activeZones |= 1 << i;
    ampZones |= ((a - 1) & 0x07) << (3 * i);
  }
  out[0] = 0x26;
  out[1] = activeZones & 0xff;
  out[2] = (activeZones >> 8) & 0xff;
  out[3] = ampZones & 0xff;
  out[4] = (ampZones >> 8) & 0xff;
  out[5] = (ampZones >> 16) & 0xff;
  out[6] = (ampZones >> 24) & 0xff;
  out[9] = freq;
  return out;
}

export function createEmptyInput(): UnifiedInputState {
  return {
    connected: false,
    source: 'none',
    mapping: 'none',
    deviceName: '',
    isDualSense: false,
    identity: {
      brand: 'none',
      model: 'none',
      displayName: 'No Controller Detected',
      rawId: '',
      transport: 'disconnected',
      source: 'none',
    },
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    l2: 0,
    r2: 0,
    buttons: {
      cross: false,
      circle: false,
      square: false,
      triangle: false,
      l1: false,
      r1: false,
      l2Btn: false,
      r2Btn: false,
      l3: false,
      r3: false,
      up: false,
      down: false,
      left: false,
      right: false,
      create: false,
      options: false,
      ps: false,
      touchpadClick: false,
      mute: false,
      fnL: false,
      fnR: false,
      paddleL: false,
      paddleR: false,
    },
    touch: { active: false, x: 0.5, y: 0.5 },
    touch2: { active: false, x: 0.5, y: 0.5 },
    gyro: { x: 0, y: 0, z: 0 },
    accel: { x: 0, y: 0, z: 0 },
    battery: { percent: 0, charging: false, full: false, known: false },
    observedReportHz: null,
  };
}

export interface ControllerSlotInfo {
  /** Ephemeral connection identity. Slot ids and device names can both be reused. */
  sessionId?: string;
  /** Stable slot identifier: `hid-1`, `hid-2`, `gp-0`, `gp-1`, ... */
  id: string;
  /** 1-based player index in the current deduplicated controller list (P1, P2, ...) */
  playerNumber: number;
  source: 'webhid' | 'gamepad';
  identity: ControllerIdentity;
  battery: BatteryStatus;
  observedReportHz: number | null;
  /** Timestamp (`performance.now()`) of most recent button press on this slot */
  lastActivityAt: number;
}

export interface HIDStatusEvent {
  type: 'connected' | 'disconnected' | 'slots_changed';
  slotId?: string;
  deviceName?: string;
  productId?: number;
  transport?: TransportType;
  firmwareInfo?: DualSenseFirmwareInfo;
}

export interface HidRawSampleEvent {
  reportId?: number;
  slotId: string;
  now: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
  buttons: Readonly<Record<ButtonName, boolean>>;
}

export interface ConnectWebHidOptions {
  /** Restrict the browser WebHID picker to a specific brand (`'sony'` or `'nintendo'`). */
  brand?: 'sony' | 'nintendo';
}

interface HidOutState {
  speakerVolume: number;
  headphoneVolume: number;
  audioRoute: AudioRouteMode;
  speakerPreamp: number;
  lightbar: [number, number, number];
  playerLeds: number;
  muteLed: MuteLedMode;
  leftTrigger: Uint8Array;
  rightTrigger: Uint8Array;
  legacyRumbleActive: boolean;
  legacyLeft: number;
  legacyRight: number;
}

interface SwitchStickAxisCal {
  center: number;
  minDelta: number;
  maxDelta: number;
}

interface SwitchStickCal {
  lx: SwitchStickAxisCal;
  ly: SwitchStickAxisCal;
  rx: SwitchStickAxisCal;
  ry: SwitchStickAxisCal;
}

function createDefaultSwitchCal(): SwitchStickCal {
  const def = (): SwitchStickAxisCal => ({ center: 2048, minDelta: 1500, maxDelta: 1500 });
  return { lx: def(), ly: def(), rx: def(), ry: def() };
}

interface SwitchPendingAck {
  subcmd: number;
  expectedSpiAddr?: number;
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface HidDeviceSession {
  id: string;
  kind: 'dualsense' | 'switch_pro';
  device: HIDDevice;
  transport: TransportType;
  firmwareInfo?: DualSenseFirmwareInfo;
  usbPayloadLength: number;
  btPayloadLength: number;
  btSeq: number;
  gyroBias: { x: number; y: number; z: number };
  gyroScale: { x: number; y: number; z: number };
  accelCal?: { bias: number; scale: number }[];
  matchedGamepadIndex: number | null;
  lostPair?: { peers: Set<string>; lastReportAt: number };
  // Switch Pro specific report lengths & calibration
  switchSubcmdLength: number;
  switchRumbleLength: number;
  switchUsb80Length: number;
  switchPacketNum: number;
  switchCal: SwitchStickCal;
  switchUserCalLeft: boolean;
  switchUserCalRight: boolean;
  switchFactoryCalApplied: boolean;
  switchPendingAck: SwitchPendingAck | null;
  switchRumbleTimer: ReturnType<typeof setTimeout> | null;
  switchSeqTimers: Array<ReturnType<typeof setTimeout>>;
  switchRumbleSeq: number;
  reportTimes: number[];
  reportTimesHead: number;
  lastReportAt: number;
  lastInputId?: number;
  input: UnifiedInputState;
  outState: HidOutState;
  legacyTimer: ReturnType<typeof setTimeout> | null;
  legacyResolve: ((ok: boolean) => void) | null;
  legacySeq: number;
  lastActivityAt: number;
  prevBtnMask: number;
  boundInputReport: (e: HIDInputReportEvent) => void;
}

const PS5_PLAYER_LED_PATTERNS = [0x04, 0x0a, 0x15, 0x1b];
const SWITCH_PLAYER_LED_PATTERNS = [0x01, 0x03, 0x07, 0x0f];

/** Balanced DualSense built-in speaker volume (inside official 0x3D..0x64 audible span). */
export const DEFAULT_DUALSENSE_SPEAKER_VOLUME = 0x58;
/** Balanced DualSense built-in speaker hardware preamp (0..7; 5 stays crisp without harsh clipping). */
export const DEFAULT_DUALSENSE_SPEAKER_PREAMP = 5;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createDefaultOutState(playerIndex = 0): HidOutState {
  return {
    speakerVolume: DEFAULT_DUALSENSE_SPEAKER_VOLUME,
    headphoneVolume: 0x64,
    audioRoute: 'speaker',
    speakerPreamp: DEFAULT_DUALSENSE_SPEAKER_PREAMP,
    lightbar: [23, 23, 23],
    playerLeds: PS5_PLAYER_LED_PATTERNS[playerIndex % PS5_PLAYER_LED_PATTERNS.length],
    muteLed: 'off',
    leftTrigger: encodeTriggerEffect({ type: 'off' }),
    rightTrigger: encodeTriggerEffect({ type: 'off' }),
    legacyRumbleActive: false,
    legacyLeft: 0,
    legacyRight: 0,
  };
}

export class DualSenseControllerManager {
  private gamepadMappings: GamepadMappingRule[];

  constructor(options: DualSenseControllerManagerOptions = {}) {
    this.gamepadMappings = [...(options.gamepadMappings ?? [])];
  }

  /** Replace the custom Gamepad API layouts (first matching rule wins). */
  public setGamepadMappings(rules: GamepadMappingRule[]): void {
    this.gamepadMappings = [...rules];
  }

  private hidSessions = new Map<string, HidDeviceSession>();
  private attachingDevices = new Map<HIDDevice, Promise<string>>();
  private nextHidSeq = 1;
  private nextGamepadSeq = 1;
  private gamepadSessions = new Map<number, { id: string; signature: string; hidden?: boolean }>();

  /** Invalidate even when disconnect and reconnect happen between adjacent polls. */
  public invalidateGamepad(index: number): void {
    this.gamepadSessions.delete(index);
    this.gamepadPrevBtnMask.delete(index);
    this.gamepadLastActivity.delete(index);
    this.gamepadInputs.delete(index);
    for (const session of this.hidSessions.values()) {
      if (session.matchedGamepadIndex === index) {
        session.matchedGamepadIndex = null;
        // Surviving connections were distinct devices while the pair was live.
        // Even identical buttons on an in-flight report cannot identify them as this HID.
        session.lostPair = {
          peers: new Set(Array.from(this.gamepadSessions.values(), peer => peer.id)),
          lastReportAt: session.lastReportAt,
        };
      }
    }
  }

  private gamepadSession(pad: ExtendedGamepad): string {
    const signature = [pad.id, pad.mapping, pad.buttons.length, pad.axes.length].join('|');
    const previous = this.gamepadSessions.get(pad.index);
    if (previous?.signature === signature) return previous.id;
    if (previous) this.invalidateGamepad(pad.index);
    const id = 'gp-' + pad.index + '#' + this.nextGamepadSeq++;
    this.gamepadSessions.set(pad.index, { id, signature });
    return id;
  }

  /** Check the connection before consuming a faster poll between registry refreshes. */
  public matchesGamepadSession(pad: Gamepad, id: string): boolean {
    const current = this.gamepadSessions.get(pad.index);
    return current?.id === id && !current.hidden &&
      current.signature === [pad.id, pad.mapping, pad.buttons.length, pad.axes.length].join('|');
  }
  private activeSlotId: string | null = null;
  private hidDisconnectAttached = false;
  private hidConnectAttached = false;
  private listeners = new Set<(evt: HIDStatusEvent) => void>();
  private rawInputListeners = new Set<(evt: HidRawSampleEvent) => void>();

  // Per-gamepad input snapshots & activity tracking (supports P1-P4 simultaneous polling)
  private gamepadInputs = new Map<number, UnifiedInputState>();
  private gamepadLastActivity = new Map<number, number>();
  private gamepadPrevBtnMask = new Map<number, number>();

  // Fallback buffer for single-slot Gamepad API & Keyboard/Mouse snapshots
  private fallbackInput: UnifiedInputState = createEmptyInput();
  private keysDown = new Set<string>();
  private kbmAttached = false;
  private virtualInputSource: VirtualInputSource | null = null;
  private virtualInputUnsub: (() => void) | null = null;

  /**
   * Attaches (or clears) a virtual controller input source (e.g. `@gamepadly/sdk/handheld`).
   * Virtual sources never pollute `getConnectedControllers()` so physical-controller detection and
   * auto-fold logic stay strictly truthful. Returns a detach function.
   */
  public setVirtualInputSource(source: VirtualInputSource | null): () => void {
    const changed = this.virtualInputSource !== source;
    if (this.virtualInputUnsub) {
      try {
        this.virtualInputUnsub();
      } catch {
        // ignore
      }
      this.virtualInputUnsub = null;
    }
    this.virtualInputSource = source;
    if (source && typeof source.subscribe === 'function') {
      this.virtualInputUnsub = source.subscribe(() => {
        if (this.virtualInputSource === source) {
          this.emit({ type: 'slots_changed' });
        }
      });
    }
    if (changed) {
      this.emit({ type: 'slots_changed' });
    }
    return () => {
      if (this.virtualInputSource === source) {
        if (this.virtualInputUnsub) {
          try {
            this.virtualInputUnsub();
          } catch {
            // ignore
          }
          this.virtualInputUnsub = null;
        }
        this.virtualInputSource = null;
        this.emit({ type: 'slots_changed' });
      }
    };
  }

  public getVirtualInputSource(): VirtualInputSource | null {
    return this.virtualInputSource;
  }

  private readVirtualSnapshot(consumeLatch: boolean): Readonly<VirtualInputSnapshot> | null {
    const src = this.virtualInputSource;
    if (!src) return null;
    if (!consumeLatch && typeof src.peekSnapshot === 'function') {
      return src.peekSnapshot();
    }
    return src.getSnapshot();
  }

  private boundConnect = (e: HIDConnectionEvent) => {
    void this.handleConnect(e);
  };
  private boundDisconnect = (e: HIDConnectionEvent) => this.handleDisconnect(e);
  private boundKeyDown = (e: KeyboardEvent) => {
    this.keysDown.add(e.code);
  };
  private boundKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
  };
  private boundWindowBlur = () => {
    this.keysDown.clear();
  };

  /** Active slot's WebHID device (null if active slot is a Gamepad API controller or disconnected). */
  public get device(): HIDDevice | null {
    return this.getActiveHidSession()?.device ?? null;
  }

  /** WebHID device behind a slot (default: active slot), or null for Gamepad API / unknown slots. */
  public getHidDevice(slotId?: string): HIDDevice | null {
    return this.getHidSessionForSlot(slotId)?.device ?? null;
  }

  /** Active slot's WebHID transport (or 'disconnected' when active slot is not WebHID). */
  public get transport(): TransportType {
    return this.getActiveHidSession()?.transport ?? 'disconnected';
  }

  /** Active slot's read-only DualSense firmware metadata, if available. */
  public get firmwareInfo(): DualSenseFirmwareInfo | undefined {
    return this.getActiveHidSession()?.firmwareInfo;
  }

  /** Count of currently open WebHID sessions (multi-DualSense support). */
  public get hidDeviceCount(): number {
    return this.hidSessions.size;
  }

  public static isWebHIDSupported(): boolean {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  public static isGamepadSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
  }

  private isSupportedHidDevice(device: HIDDevice): boolean {
    return (
      (device.vendorId === SONY_VENDOR_ID && DUALSENSE_PIDS.includes(device.productId)) ||
      (device.vendorId === NINTENDO_VENDOR_ID && SWITCH_PRO_PIDS.includes(device.productId))
    );
  }

  /**
   * Listens for previously authorized DualSense / Switch Pro devices re-connecting over USB or Bluetooth
   * while the page is open, automatically re-attaching WebHID with zero browser prompts.
   */
  public attachHidHotplug(): void {
    if (this.hidConnectAttached || !DualSenseControllerManager.isWebHIDSupported()) return;
    navigator.hid.addEventListener('connect', this.boundConnect);
    this.hidConnectAttached = true;
  }

  public detachHidHotplug(): void {
    if (!this.hidConnectAttached || !DualSenseControllerManager.isWebHIDSupported()) return;
    navigator.hid.removeEventListener('connect', this.boundConnect);
    this.hidConnectAttached = false;
  }

  private async handleConnect(e: HIDConnectionEvent): Promise<void> {
    if (!this.isSupportedHidDevice(e.device)) return;
    try {
      await this.attachDevice(e.device);
    } catch {
      // Ignore transient open errors while OS finishes enumerating the device
    }
  }

  public attachKeyboardFallback(): void {
    if (this.kbmAttached || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundWindowBlur);
    this.kbmAttached = true;
  }

  public detachKeyboardFallback(): void {
    if (!this.kbmAttached || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundWindowBlur);
    this.keysDown.clear();
    this.kbmAttached = false;
  }

  public onStatusChange(fn: (evt: HIDStatusEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Subscribes to decoded WebHID input reports with browser callback timestamps. Ideal for micro-switch bounce and 360° circularity capture without
   * 60 Hz requestAnimationFrame sub-sampling loss.
   */
  public onRawInput(fn: (evt: HidRawSampleEvent) => void): () => void {
    this.rawInputListeners.add(fn);
    return () => this.rawInputListeners.delete(fn);
  }

  private emitRawInput(session: HidDeviceSession, now: number, reportId: number): void {
    if (this.rawInputListeners.size === 0) return;
    const inp = session.input;
    const evt: HidRawSampleEvent = {
      slotId: session.id,
      reportId,
      now,
      lx: inp.lx,
      ly: inp.ly,
      rx: inp.rx,
      ry: inp.ry,
      l2: inp.l2,
      r2: inp.r2,
      buttons: { ...inp.buttons },
    };
    for (const fn of this.rawInputListeners) {
      try {
        fn(evt);
      } catch (err) {
        console.error('[@gamepadly/sdk] raw input listener error:', err);
      }
    }
  }

  private recordReportTimestamp(session: HidDeviceSession, now: number): void {
    if (session.lastReportAt > 0 && now - session.lastReportAt > REPORT_RATE_GAP_RESET_MS) {
      // Reset window after sleep/tab-background gaps so burst catch-ups or idle pauses do not skew Hz
      session.reportTimes.length = 0;
      session.input.observedReportHz = null;
      session.reportTimesHead = 0;
    }
    session.lastReportAt = now;
    session.reportTimes.push(now);

    while (
      session.reportTimesHead < session.reportTimes.length &&
      now - session.reportTimes[session.reportTimesHead] > REPORT_RATE_WINDOW_MS
    ) {
      session.reportTimesHead++;
    }
    if (session.reportTimes.length - session.reportTimesHead > REPORT_RATE_MAX_SAMPLES) {
      session.reportTimesHead = session.reportTimes.length - REPORT_RATE_MAX_SAMPLES;
    }
    if (session.reportTimesHead >= 64) {
      session.reportTimes = session.reportTimes.slice(session.reportTimesHead);
      session.reportTimesHead = 0;
    }

    const count = session.reportTimes.length - session.reportTimesHead;
    if (count >= REPORT_RATE_MIN_SAMPLES) {
      const spanMs = now - session.reportTimes[session.reportTimesHead];
      if (spanMs >= REPORT_RATE_MIN_SPAN_MS) {
        const hz = Math.round(((count - 1) * 1000) / spanMs);
        if (hz > 0 && hz <= 2000) {
          session.input.observedReportHz = hz;
        }
      }
    }
  }

  private refreshReportRateFreshness(session: HidDeviceSession, now = performance.now()): void {
    if (session.lastReportAt > 0 && now - session.lastReportAt > IMU_REPORT_STALE_MS) {
      session.input.observedReportHz = null;
    }
  }

  private emit(evt: HIDStatusEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(evt);
      } catch (err) {
        console.error('[@gamepadly/sdk] listener error:', err);
      }
    }
  }

  private isVirtualGamepad(pad: Gamepad | null | undefined): boolean {
    return Boolean(pad && typeof pad.id === 'string' && pad.id.startsWith(VIRTUAL_GAMEPAD_ID_PREFIX));
  }

  private readRawGamepadList(): readonly (Gamepad | null)[] {
    if (!DualSenseControllerManager.isGamepadSupported()) return [];
    const getter = navigator.getGamepads as unknown as Record<symbol, (() => (Gamepad | null)[]) | undefined>;
    if (typeof getter[BASE_GAMEPADS_SYMBOL] === 'function') {
      return getter[BASE_GAMEPADS_SYMBOL]!() ?? [];
    }
    return navigator.getGamepads() ?? [];
  }

  private getAllRawGamepads(): ExtendedGamepad[] {
    if (!DualSenseControllerManager.isGamepadSupported()) return [];
    const pads = this.readRawGamepadList();
    const out: ExtendedGamepad[] = [];
    for (const p of pads) {
      if (p && p.connected && !this.isVirtualGamepad(p)) {
        out.push(p as ExtendedGamepad);
      }
    }
    return out;
  }

  private pollGamepadActivity(pad: ExtendedGamepad): number {
    let mask = 0;
    const len = Math.min(20, pad.buttons.length);
    for (let i = 0; i < len; i++) {
      if (pad.buttons[i]?.pressed) mask |= 1 << i;
    }
    const prev = this.gamepadPrevBtnMask.get(pad.index) ?? 0;
    this.gamepadPrevBtnMask.set(pad.index, mask);
    if ((mask & ~prev) !== 0) {
      const now = performance.now();
      this.gamepadLastActivity.set(pad.index, now);
      return now;
    }
    return this.gamepadLastActivity.get(pad.index) ?? 0;
  }

  private computeHidGamepadDistance(session: HidDeviceSession, pad: ExtendedGamepad): number {
    const h = session.input;
    const ax0 = Number.isFinite(pad.axes[0]) ? pad.axes[0] : 0;
    const ax1 = Number.isFinite(pad.axes[1]) ? pad.axes[1] : 0;
    const ax2 = Number.isFinite(pad.axes[2]) ? pad.axes[2] : 0;
    const ax3 = Number.isFinite(pad.axes[3]) ? pad.axes[3] : 0;
    let dist =
      Math.hypot(h.lx - ax0, h.ly - ax1) +
      Math.hypot(h.rx - ax2, h.ry - ax3) +
      Math.abs(h.l2 - (pad.buttons[6]?.value ?? 0)) +
      Math.abs(h.r2 - (pad.buttons[7]?.value ?? 0));
    for (const [name, index] of STANDARD_GAMEPAD_BUTTON_INDEX) {
      const gpPressed = Boolean(pad.buttons[index]?.pressed);
      if (h.buttons[name] !== gpPressed) dist += 2.0;
    }
    return dist;
  }

  private identifyGamepad(pad: ExtendedGamepad): Omit<ControllerIdentity, 'source' | 'transport'> {
    const base = identifyGamepadFromId(pad.id || '');
    // Chromium's Windows WGI backend emits "Xbox 360 Controller (XInput STANDARD GAMEPAD)" for
    // wired Xbox One / Series X|S controllers while still exposing 'trigger-rumble'. Real Xbox 360
    // hardware has no impulse trigger motors, so 'trigger-rumble' proves a modern Xbox controller.
    if (
      base.model === 'xbox_360' &&
      Array.isArray(pad.vibrationActuator?.effects) &&
      pad.vibrationActuator.effects.includes('trigger-rumble')
    ) {
      return {
        ...base,
        model: 'xbox_series',
        displayName: 'Xbox Controller',
      };
    }
    return base;
  }

  /**
   * Returns all connected controllers across WebHID and Gamepad API, automatically
   * deduplicating DualSense and Switch Pro controllers that appear in both APIs simultaneously.
   */
  public getConnectedControllers(): ControllerSlotInfo[] {
    const now = performance.now();
    const slots: ControllerSlotInfo[] = [];
    const hidByModel = new Map<ControllerModel, HidDeviceSession[]>();

    for (const session of this.hidSessions.values()) {
      if (!session.device.opened) continue;
      this.refreshReportRateFreshness(session, now);
      const model = session.input.identity.model;
      let list = hidByModel.get(model);
      if (!list) {
        list = [];
        hidByModel.set(model, list);
      }
      list.push(session);

      slots.push({
        id: session.id,
        sessionId: session.id,
        playerNumber: slots.length + 1,
        source: 'webhid',
        identity: { ...session.input.identity },
        battery: { ...session.input.battery },
        observedReportHz: session.input.observedReportHz,
        lastActivityAt: session.lastActivityAt,
      });
    }

    const rawPads = this.getAllRawGamepads();
    const activePadIndices = new Set<number>();
    const padEntries = rawPads.map((pad) => {
      activePadIndices.add(pad.index);
      this.gamepadSession(pad);
      return { pad, baseId: this.identifyGamepad(pad) };
    });

    for (const index of this.gamepadSessions.keys()) {
      if (!activePadIndices.has(index)) this.invalidateGamepad(index);
    }

    // Match each open WebHID session to the closest same-model Gamepad API entry so partial WebHID
    // authorization across two identical controllers hides the authorized pad instead of the wrong one.
    // Once a session establishes a clear distance margin, keep its Gamepad index binding sticky so
    // releasing buttons back to rest never flickers slot IDs or resets activeSlotId.
    const suppressedPadIndices = new Set<number>();
    const STICKY_MARGIN = 0.35;
    for (const [model, hidList] of hidByModel.entries()) {
      if (model !== 'dualsense' && model !== 'dualsense_edge' && model !== 'switch_pro') continue;
      const candidates = padEntries.filter((e) => e.baseId.model === model);
      if (candidates.length === 0) {
        for (const s of hidList) s.matchedGamepadIndex = null;
        continue;
      }
      const candidateIndices = new Set(candidates.map((c) => c.pad.index));
      for (const s of hidList) {
        if (s.matchedGamepadIndex !== null && !candidateIndices.has(s.matchedGamepadIndex)) {
          s.matchedGamepadIndex = null;
        }
      }
      // The Gamepad disconnect can precede the HID disconnect. During that
      // interval the remaining pad is not necessarily a duplicate.
      if (candidates.length <= hidList.length && !hidList.some(s => s.lostPair)) {
        for (const c of candidates) suppressedPadIndices.add(c.pad.index);
        if (candidates.length === 1 && hidList.length === 1) {
          hidList[0].matchedGamepadIndex = candidates[0].pad.index;
        }
        continue;
      }

      // HID callbacks and Gamepad snapshots need not observe the same edge in the
      // same frame. A confirmed pair lives until one of the connections ends.
      const usedHid = new Set<number>();
      for (let hi = 0; hi < hidList.length; hi++) {
        const stickyIdx = hidList[hi].matchedGamepadIndex;
        if (stickyIdx === null || suppressedPadIndices.has(stickyIdx)) continue;
        usedHid.add(hi);
        suppressedPadIndices.add(stickyIdx);
      }

      if (usedHid.size === hidList.length) continue;
      const distMatrix = hidList.map((s) => {
        const lost = s.lostPair;
        if (lost && s.lastReportAt === lost.lastReportAt) return [];
        return candidates
          .filter(c => !lost?.peers.has(this.gamepadSessions.get(c.pad.index)!.id))
          .map(c => ({ padIndex: c.pad.index, dist: this.computeHidGamepadDistance(s, c.pad) }));
      });
      const pairs: Array<{ hidIdx: number; padIndex: number; dist: number }> = [];
      for (let hi = 0; hi < hidList.length; hi++) {
        // Until the first decoded report, zero-filled axes would erroneously
        // select a different resting pad and invalidate its live session.
        if (usedHid.has(hi) || hidList[hi].lastInputId === undefined) continue;
        // A neutral report matching the other idle controller during a delayed
        // press is not positive evidence for a permanent binding.
        const h = hidList[hi].input;
        if (Math.max(Math.hypot(h.lx, h.ly), Math.hypot(h.rx, h.ry), h.l2, h.r2) < STICKY_MARGIN &&
            !Object.values(h.buttons).some(Boolean)) continue;
        for (const entry of distMatrix[hi]) {
          if (suppressedPadIndices.has(entry.padIndex)) continue;
          pairs.push({ hidIdx: hi, padIndex: entry.padIndex, dist: entry.dist });
        }
      }
      pairs.sort((a, b) => a.dist - b.dist);
      for (const pair of pairs) {
        if (usedHid.has(pair.hidIdx) || suppressedPadIndices.has(pair.padIndex)) continue;
        // Indistinguishable devices can appear twice until one moves. Guessing
        // would throw away the other controller's independent measurements.
        const runnerUp = distMatrix[pair.hidIdx]
          .filter((r) => r.padIndex !== pair.padIndex && !suppressedPadIndices.has(r.padIndex))
          .reduce<number>((min, r) => (r.dist < min ? r.dist : min), Infinity);
        if (pair.dist < 0.25 && runnerUp - pair.dist > STICKY_MARGIN) {
          usedHid.add(pair.hidIdx);
          suppressedPadIndices.add(pair.padIndex);
          hidList[pair.hidIdx].matchedGamepadIndex = pair.padIndex;
          hidList[pair.hidIdx].lostPair = undefined;
        }
        if (usedHid.size === hidList.length) break;
      }
    }

    for (const { pad, baseId } of padEntries) {
      if (suppressedPadIndices.has(pad.index)) {
        // A return to browser input after a HID session starts a fresh measurement.
        const session = this.gamepadSessions.get(pad.index)!;
        if (session.hidden) continue;
        session.hidden = true;
        this.gamepadPrevBtnMask.delete(pad.index);
        this.gamepadLastActivity.delete(pad.index);
        this.gamepadInputs.delete(pad.index);
        continue;
      }
      const session = this.gamepadSessions.get(pad.index)!;
      if (session.hidden) {
        session.id = 'gp-' + pad.index + '#' + this.nextGamepadSeq++;
        session.hidden = false;
      }
      const lastActivityAt = this.pollGamepadActivity(pad);
      slots.push({
        id: `gp-${pad.index}`,
        sessionId: session.id,
        playerNumber: slots.length + 1,
        source: 'gamepad',
        identity: {
          ...baseId,
          transport: 'unknown',
          source: 'gamepad',
        },
        battery: { percent: 0, charging: false, full: false, known: false },
        observedReportHz: null,
        lastActivityAt,
      });
    }

    // Ensure activeSlotId always resolves to an existing slot when any controller is connected
    if (slots.length === 0) {
      this.activeSlotId = null;
    } else if (!this.activeSlotId || !slots.some((s) => s.id === this.activeSlotId)) {
      this.activeSlotId = slots[0].id;
    }

    return slots;
  }

  public getActiveSlotId(): string | null {
    this.getConnectedControllers();
    return this.activeSlotId;
  }

  public setActiveSlot(slotId: string): boolean {
    const slots = this.getConnectedControllers();
    if (!slots.some((s) => s.id === slotId)) return false;
    if (this.activeSlotId !== slotId) {
      this.activeSlotId = slotId;
      this.emit({ type: 'slots_changed', slotId });
    }
    return true;
  }

  private getHidSessionForSlot(slotId?: string): HidDeviceSession | null {
    if (slotId !== undefined) {
      const session = this.hidSessions.get(slotId);
      return session && session.device.opened ? session : null;
    }
    const slots = this.getConnectedControllers();
    const targetId = this.activeSlotId ?? slots[0]?.id ?? null;
    if (!targetId) return null;
    const session = this.hidSessions.get(targetId);
    return session && session.device.opened ? session : null;
  }

  private getActiveHidSession(): HidDeviceSession | null {
    return this.getHidSessionForSlot();
  }

  private getGamepadForSlot(slotId?: string): ExtendedGamepad | null {
    if (!DualSenseControllerManager.isGamepadSupported()) return null;
    if (slotId !== undefined) {
      if (!slotId.startsWith('gp-')) return null;
      const idx = Number(slotId.slice(3));
      const pad = this.readRawGamepadList()[idx];
      return pad && pad.connected && !this.isVirtualGamepad(pad) ? (pad as ExtendedGamepad) : null;
    }
    const slots = this.getConnectedControllers();
    const targetId = this.activeSlotId ?? slots[0]?.id ?? null;

    if (targetId && targetId.startsWith('gp-')) {
      const idx = Number(targetId.slice(3));
      const pad = this.readRawGamepadList()[idx];
      if (pad && pad.connected && !this.isVirtualGamepad(pad)) return pad as ExtendedGamepad;
    }

    // If active slot is WebHID, return null so Xbox trigger-rumble / gamepad fallback doesn't fire on a different physical controller
    if (targetId && targetId.startsWith('hid-')) {
      return null;
    }

    for (const p of this.readRawGamepadList()) {
      if (p && p.connected && !this.isVirtualGamepad(p)) return p as ExtendedGamepad;
    }
    return null;
  }

  public getActiveGamepad(): ExtendedGamepad | null {
    return this.getGamepadForSlot();
  }

  public getGamepadActuatorEffects(slotId?: string): readonly string[] {
    const pad = this.getGamepadForSlot(slotId);
    const act = pad?.vibrationActuator;
    if (!act) return [];
    if (Array.isArray(act.effects) && act.effects.length > 0) return act.effects;
    if (typeof act.playEffect === 'function') return ['dual-rumble'];
    return [];
  }

  public hasTriggerRumbleSupport(slotId?: string): boolean {
    return this.getGamepadActuatorEffects(slotId).includes('trigger-rumble');
  }

  public hasDualRumbleSupport(slotId?: string): boolean {
    const effects = this.getGamepadActuatorEffects(slotId);
    return effects.includes('dual-rumble') || Boolean(this.getGamepadForSlot(slotId)?.vibrationActuator?.playEffect);
  }

  /**
   * Opens the browser WebHID device picker to connect (or append) a DualSense / DualSense Edge
   * or Nintendo Switch Pro controller. Existing connected controllers remain active and untouched.
   */
  public async connect(options?: ConnectWebHidOptions): Promise<boolean> {
    if (!DualSenseControllerManager.isWebHIDSupported()) {
      throw new Error('WebHID requires a Chromium browser (Chrome or Edge on desktop).');
    }
    const brand = options?.brand;
    const filters: HIDDeviceFilter[] = [];
    if (!brand || brand === 'sony') {
      for (const productId of DUALSENSE_PIDS) {
        filters.push({ vendorId: SONY_VENDOR_ID, productId });
      }
    }
    if (!brand || brand === 'nintendo') {
      for (const productId of SWITCH_PRO_PIDS) {
        filters.push({ vendorId: NINTENDO_VENDOR_ID, productId });
      }
    }
    const devices = await navigator.hid.requestDevice({ filters });
    if (!devices.length) return false;

    let attachedId: string | null = null;
    for (const dev of devices) {
      attachedId = await this.attachDevice(dev);
    }
    if (attachedId) {
      this.activeSlotId = attachedId;
      this.emit({ type: 'slots_changed', slotId: attachedId });
    }
    return Boolean(attachedId);
  }

  /**
   * Silently re-attaches all previously authorized DualSense & Switch Pro WebHID devices (zero browser prompts).
   */
  public async reconnectAuthorized(): Promise<boolean> {
    if (!DualSenseControllerManager.isWebHIDSupported()) return false;
    const devices = await navigator.hid.getDevices();
    const matches = devices.filter((d) => this.isSupportedHidDevice(d));
    if (!matches.length) return false;

    let attachedAny = false;
    for (const dev of matches) {
      try {
        await this.attachDevice(dev);
        attachedAny = true;
      } catch {
        // Skip devices that cannot be reopened right now
      }
    }
    return attachedAny;
  }

  private attachDevice(device: HIDDevice): Promise<string> {
    // If this exact physical HIDDevice is already attached, reuse its session
    for (const existing of this.hidSessions.values()) {
      if (existing.device === device && existing.device.opened) {
        return Promise.resolve(existing.id);
      }
    }
    // Coalesce concurrent attach calls for the same device (e.g. reconnectAuthorized + hotplug connect)
    const pending = this.attachingDevices.get(device);
    if (pending) return pending;

    const task = this.attachDeviceImpl(device).finally(() => {
      if (this.attachingDevices.get(device) === task) {
        this.attachingDevices.delete(device);
      }
    });
    this.attachingDevices.set(device, task);
    return task;
  }

  private async attachDeviceImpl(device: HIDDevice): Promise<string> {
    if (!device.opened) await device.open();

    const isSwitchPro = device.vendorId === NINTENDO_VENDOR_ID && SWITCH_PRO_PIDS.includes(device.productId);
    if (isSwitchPro) {
      return this.attachSwitchProDevice(device);
    }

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

    const transport: TransportType = hasUsb02 ? 'usb' : hasBt31 ? 'bluetooth' : 'usb';
    const isEdge = device.productId === 0x0df2;
    // Only authorized DualSense connections need these feature report decoders.
    const features = await import('./dualSenseFeatures.js');
    const firmwareInfo = await features.readFirmwareInfoSafe(device);
    const { gyroScale, accelCal } = await features.readDualSenseCalibration(device);

    const slotId = `hid-${this.nextHidSeq++}`;
    const displayName = isEdge ? 'DualSense Edge' : 'PlayStation DualSense';
    const input = createEmptyInput();
    input.connected = true;
    input.source = 'webhid';
    input.mapping = 'hid';
    input.isDualSense = true;
    input.deviceName = device.productName || displayName;
    input.identity = {
      brand: 'sony',
      model: isEdge ? 'dualsense_edge' : 'dualsense',
      displayName,
      rawId: device.productName || displayName,
      vendorId: device.vendorId,
      productId: device.productId,
      transport,
      source: 'webhid',
      firmwareInfo,
    };

    const session: HidDeviceSession = {
      id: slotId,
      kind: 'dualsense',
      device,
      transport,
      firmwareInfo,
      usbPayloadLength,
      btPayloadLength,
      btSeq: 0,
      gyroBias: { x: 0, y: 0, z: 0 },
      gyroScale,
      accelCal,
      matchedGamepadIndex: null,
      switchSubcmdLength: 48,
      switchRumbleLength: 9,
      switchUsb80Length: 1,
      switchPacketNum: 0,
      switchCal: createDefaultSwitchCal(),
      switchUserCalLeft: false,
      switchUserCalRight: false,
      switchFactoryCalApplied: false,
      switchPendingAck: null,
      switchRumbleTimer: null,
      switchSeqTimers: [],
      switchRumbleSeq: 0,
      reportTimes: [],
      reportTimesHead: 0,
      lastReportAt: 0,
      input,
      outState: createDefaultOutState(this.hidSessions.size),
      legacyTimer: null,
      legacyResolve: null,
      legacySeq: 0,
      lastActivityAt: performance.now(),
      prevBtnMask: 0,
      boundInputReport: (e: HIDInputReportEvent) => this.handleInputReport(session, e),
    };

    this.hidSessions.set(slotId, session);
    if (!this.activeSlotId) {
      this.activeSlotId = slotId;
    }
    this.getConnectedControllers();

    device.addEventListener('inputreport', session.boundInputReport);
    if (!this.hidDisconnectAttached && typeof navigator !== 'undefined' && navigator.hid) {
      navigator.hid.addEventListener('disconnect', this.boundDisconnect);
      this.hidDisconnectAttached = true;
    }

    await this.flushSessionOutput(session, { includeAudioConfig: true, includeTriggers: true, includeLeds: true });

    this.emit({
      type: 'connected',
      slotId,
      deviceName: input.deviceName,
      productId: device.productId,
      transport,
      firmwareInfo,
    });

    return slotId;
  }

  private async attachSwitchProDevice(device: HIDDevice): Promise<string> {
    let hasUsb80 = false;
    let switchSubcmdLength = 48;
    let switchRumbleLength = 9;
    let switchUsb80Length = 1;

    for (const col of device.collections || []) {
      for (const rep of col.outputReports || []) {
        const byteLen = Math.ceil(
          (rep.items || []).reduce((acc, it) => acc + (it.reportSize || 0) * (it.reportCount || 0), 0) / 8
        );
        if (rep.reportId === 0x80) {
          hasUsb80 = true;
          if (byteLen >= 1) switchUsb80Length = byteLen;
        }
        if (rep.reportId === 0x01 && byteLen >= 10) {
          switchSubcmdLength = byteLen;
        }
        if (rep.reportId === 0x10 && byteLen >= 9) {
          switchRumbleLength = byteLen;
        }
      }
    }

    const transport: TransportType = hasUsb80 ? 'usb' : 'bluetooth';
    const slotId = `hid-${this.nextHidSeq++}`;
    const displayName = 'Nintendo Switch Pro Controller';
    const input = createEmptyInput();
    input.connected = true;
    input.source = 'webhid';
    input.mapping = 'hid';
    input.isDualSense = false;
    input.deviceName = device.productName || displayName;
    input.identity = {
      brand: 'nintendo',
      model: 'switch_pro',
      displayName,
      rawId: device.productName || displayName,
      vendorId: device.vendorId,
      productId: device.productId,
      transport,
      source: 'webhid',
      calibrationSource: 'default',
    };

    const playerIndex = this.hidSessions.size;
    const defaultSwGyroScale = 1 / SWITCH_PRO_GYRO_DEFAULT_LSB_PER_NORM;
    const session: HidDeviceSession = {
      id: slotId,
      kind: 'switch_pro',
      device,
      transport,
      firmwareInfo: undefined,
      usbPayloadLength: 47,
      btPayloadLength: 77,
      btSeq: 0,
      gyroBias: { x: 0, y: 0, z: 0 },
      gyroScale: { x: defaultSwGyroScale, y: defaultSwGyroScale, z: defaultSwGyroScale },
      matchedGamepadIndex: null,
      switchSubcmdLength,
      switchRumbleLength,
      switchUsb80Length,
      switchPacketNum: 0,
      switchCal: createDefaultSwitchCal(),
      switchUserCalLeft: false,
      switchUserCalRight: false,
      switchFactoryCalApplied: false,
      switchPendingAck: null,
      switchRumbleTimer: null,
      switchSeqTimers: [],
      switchRumbleSeq: 0,
      reportTimes: [],
      reportTimesHead: 0,
      lastReportAt: 0,
      input,
      outState: createDefaultOutState(playerIndex),
      legacyTimer: null,
      legacyResolve: null,
      legacySeq: 0,
      lastActivityAt: performance.now(),
      prevBtnMask: 0,
      boundInputReport: (e: HIDInputReportEvent) => this.handleSwitchProInputReport(session, e),
    };

    this.hidSessions.set(slotId, session);
    if (!this.activeSlotId) {
      this.activeSlotId = slotId;
    }
    this.getConnectedControllers();

    device.addEventListener('inputreport', session.boundInputReport);
    if (!this.hidDisconnectAttached && typeof navigator !== 'undefined' && navigator.hid) {
      navigator.hid.addEventListener('disconnect', this.boundDisconnect);
      this.hidDisconnectAttached = true;
    }

    await this.initSwitchProSession(session, playerIndex);

    this.emit({
      type: 'connected',
      slotId,
      deviceName: input.deviceName,
      productId: device.productId,
      transport,
    });

    return slotId;
  }

  private async sendSwitchUsbCmd(session: HidDeviceSession, cmd: number): Promise<void> {
    if (!session.device.opened) return;
    const payload = new Uint8Array(Math.max(1, session.switchUsb80Length));
    payload[0] = cmd & 0xff;
    await session.device.sendReport(0x80, payload);
  }

  private async sendSwitchSubcommand(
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

  private async sendSwitchRumbleBytes(
    session: HidDeviceSession,
    left4: Uint8Array,
    right4: Uint8Array
  ): Promise<boolean> {
    if (!session.device.opened) return false;
    const len = Math.max(9, session.switchRumbleLength);
    const payload = new Uint8Array(len);
    payload[0] = session.switchPacketNum & 0x0f;
    session.switchPacketNum = (session.switchPacketNum + 1) & 0x0f;
    payload.set(left4.subarray(0, 4), 1);
    payload.set(right4.subarray(0, 4), 5);
    await session.device.sendReport(0x10, payload);
    return true;
  }

  private clearLegacyRumbleTimer(session: HidDeviceSession, result = false): void {
    session.legacySeq++;
    if (session.legacyTimer) {
      clearTimeout(session.legacyTimer);
      session.legacyTimer = null;
    }
    if (session.legacyResolve) {
      const resolve = session.legacyResolve;
      session.legacyResolve = null;
      resolve(result);
    }
  }

  private clearSwitchPendingAck(session: HidDeviceSession, result = false): void {
    const pending = session.switchPendingAck;
    if (!pending) return;
    session.switchPendingAck = null;
    clearTimeout(pending.timer);
    pending.resolve(result);
  }

  private clearSwitchRumbleTimers(session: HidDeviceSession): void {
    session.switchRumbleSeq++;
    if (session.switchRumbleTimer) {
      clearTimeout(session.switchRumbleTimer);
      session.switchRumbleTimer = null;
    }
    for (const t of session.switchSeqTimers) {
      clearTimeout(t);
    }
    session.switchSeqTimers = [];
  }

  private async sendSwitchSubcommandWithAck(
    session: HidDeviceSession,
    subcmd: number,
    args: number[] = [],
    opts: { retries?: number; timeoutMs?: number; expectedSpiAddr?: number } = {}
  ): Promise<boolean> {
    const retries = Math.max(1, opts.retries ?? 2);
    const timeoutMs = Math.max(20, opts.timeoutMs ?? (session.transport === 'bluetooth' ? 180 : 80));
    for (let attempt = 0; attempt < retries; attempt++) {
      if (!session.device.opened || this.hidSessions.get(session.id) !== session) return false;
      this.clearSwitchPendingAck(session, false);
      const ackPromise = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          if (session.switchPendingAck?.resolve === resolve) {
            session.switchPendingAck = null;
          }
          resolve(false);
        }, timeoutMs);
        session.switchPendingAck = {
          subcmd,
          expectedSpiAddr: opts.expectedSpiAddr,
          resolve,
          timer,
        };
      });
      try {
        await this.sendSwitchSubcommand(session, subcmd, args);
      } catch {
        this.clearSwitchPendingAck(session, false);
        return false;
      }
      if (await ackPromise) return true;
    }
    return false;
  }

  private async initSwitchProSession(session: HidDeviceSession, playerIndex: number): Promise<void> {
    try {
      if (session.transport === 'usb') {
        await this.sendSwitchUsbCmd(session, 0x02).catch(() => {});
        await sleepMs(20);
        await this.sendSwitchUsbCmd(session, 0x04).catch(() => {});
        await sleepMs(20);
      }

      const ackTimeout = session.transport === 'bluetooth' ? 180 : 80;
      // Standard full 60Hz input mode (buttons + 12-bit sticks + 3x 6-axis IMU frames)
      await this.sendSwitchSubcommandWithAck(session, 0x03, [0x30], { retries: 3, timeoutMs: ackTimeout });
      // Enable 6-axis IMU (gyroscope + accelerometer)
      await this.sendSwitchSubcommandWithAck(session, 0x40, [0x01], { retries: 2, timeoutMs: ackTimeout });
      // Enable dual-band HD Rumble LRAs
      await this.sendSwitchSubcommandWithAck(session, 0x48, [0x01], { retries: 2, timeoutMs: ackTimeout });
      // Set player indicator LEDs (P1..P4)
      await this.sendSwitchSubcommandWithAck(
        session,
        0x30,
        [SWITCH_PLAYER_LED_PATTERNS[playerIndex % SWITCH_PLAYER_LED_PATTERNS.length]],
        { retries: 2, timeoutMs: ackTimeout }
      );
      // Read-only SPI user stick calibration (0x8010, 22 bytes) - takes priority when console-calibrated
      await this.sendSwitchSubcommandWithAck(session, 0x10, [0x10, 0x80, 0x00, 0x00, 22], {
        retries: 2,
        timeoutMs: ackTimeout,
        expectedSpiAddr: 0x8010,
      }).catch(() => false);
      // Read-only SPI factory stick calibration (0x603D, 18 bytes) - fallback for uncalibrated stick(s)
      if (!session.switchUserCalLeft || !session.switchUserCalRight) {
        await this.sendSwitchSubcommandWithAck(session, 0x10, [0x3d, 0x60, 0x00, 0x00, 18], {
          retries: 3,
          timeoutMs: ackTimeout,
          expectedSpiAddr: 0x603d,
        }).catch(() => false);
      }
      // Read-only SPI factory IMU calibration (0x6020, 24 bytes) for resting gyro zero-bias & scale
      await this.sendSwitchSubcommandWithAck(session, 0x10, [0x20, 0x60, 0x00, 0x00, 24], {
        retries: 2,
        timeoutMs: ackTimeout,
        expectedSpiAddr: 0x6020,
      }).catch(() => false);
      // Read-only device info (firmware major/minor version)
      await this.sendSwitchSubcommandWithAck(session, 0x02, [], { retries: 2, timeoutMs: ackTimeout }).catch(() => false);
    } catch {
      // Allow partial init if a third-party Pro-compatible pad rejects an optional subcommand
    }
  }

  private parseSwitchDeviceInfo(session: HidDeviceSession, data: DataView): void {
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

  private updateSwitchCalSource(session: HidDeviceSession): void {
    if (session.switchUserCalLeft || session.switchUserCalRight) {
      session.input.identity.calibrationSource = 'user_spi';
    } else if (session.switchFactoryCalApplied) {
      session.input.identity.calibrationSource = 'factory_spi';
    } else {
      session.input.identity.calibrationSource = 'default';
    }
  }

  private parseSwitchSpiCalibration(session: HidDeviceSession, data: DataView): void {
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
      this.updateSwitchCalSource(session);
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
      this.updateSwitchCalSource(session);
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

  private handleSwitchProInputReport(session: HidDeviceSession, event: HIDInputReportEvent): void {
    const { reportId, data } = event;
    if (reportId === 0x21) {
      this.parseSwitchSpiCalibration(session, data);
      this.parseSwitchDeviceInfo(session, data);
      const pending = session.switchPendingAck;
      if (pending && data.byteLength >= 14) {
        const ack = data.getUint8(12);
        const sub = data.getUint8(13);
        const addrMatch =
          pending.expectedSpiAddr === undefined ||
          (data.byteLength >= 18 && data.getUint32(14, true) === pending.expectedSpiAddr);
        if ((ack & 0x80) !== 0 && sub === pending.subcmd && addrMatch) {
          this.clearSwitchPendingAck(session, true);
        }
      }
    }
    if (reportId !== 0x30 || data.byteLength < 11) {
      return;
    }

    const input = session.input;
    const now = performance.now();

    this.recordReportTimestamp(session, now);

    session.lastInputId = reportId;
    // Battery (byte 1 in WebHID DataView): upper 3 bits = 0..4 bars, bit 4 (0x10) = charging
    const battByte = data.getUint8(1);
    const bars = Math.min(4, (battByte >> 5) & 0x07);
    input.battery.percent = bars * 25;
    input.battery.charging = Boolean(battByte & 0x10);
    input.battery.full = bars >= 4;
    input.battery.known = true;

    // Standard Switch Pro 24-bit buttons (bytes 2, 3, 4 in WebHID DataView)
    const bRight = data.getUint8(2);
    const bShared = data.getUint8(3);
    const bLeft = data.getUint8(4);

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
    const btnMask = (bRight & 0xcf) | ((bShared & 0x3f) << 8) | ((bLeft & 0xcf) << 16);
    if ((btnMask & ~session.prevBtnMask) !== 0) {
      session.lastActivityAt = now;
    }
    session.prevBtnMask = btnMask;

    // 12-bit analog sticks with ZERO hidden software deadzone (calibrated against factory SPI bounds)
    const normAxis = (raw: number, cal: SwitchStickAxisCal): number => {
      const diff = raw - cal.center;
      const denom = diff >= 0 ? cal.maxDelta : cal.minDelta;
      const v = denom > 0 ? diff / denom : 0;
      return Math.max(-1, Math.min(1, v));
    };

    const lxRaw = data.getUint8(5) | ((data.getUint8(6) & 0x0f) << 8);
    const lyRaw = ((data.getUint8(6) >> 4) & 0x0f) | (data.getUint8(7) << 4);
    const rxRaw = data.getUint8(8) | ((data.getUint8(9) & 0x0f) << 8);
    const ryRaw = ((data.getUint8(9) >> 4) & 0x0f) | (data.getUint8(10) << 4);

    input.lx = normAxis(lxRaw, session.switchCal.lx);
    input.ly = -normAxis(lyRaw, session.switchCal.ly); // Switch Y+ is Up; standard Gamepad Y+ is Down
    input.rx = normAxis(rxRaw, session.switchCal.rx);
    input.ry = -normAxis(ryRaw, session.switchCal.ry);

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
      const avgAx = sumAx / 3;
      const avgAy = sumAy / 3;
      const avgAz = sumAz / 3;
      const avgGx = sumGx / 3 - session.gyroBias.x;
      const avgGy = sumGy / 3 - session.gyroBias.y;
      const avgGz = sumGz / 3 - session.gyroBias.z;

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

    this.emitRawInput(session, now, reportId);
  }

  /**
   * Disconnects a specific WebHID controller slot, or the active WebHID slot when `slotId` is omitted.
   * With `forget: true` the browser permission is revoked too (`HIDDevice.forget()`), so the controller
   * is not silently re-attached by `reconnectAuthorized()` on the next visit.
   */
  public async disconnect(slotId?: string, options: { forget?: boolean } = {}): Promise<void> {
    const targetId =
      slotId ??
      (this.activeSlotId && this.hidSessions.has(this.activeSlotId)
        ? this.activeSlotId
        : Array.from(this.hidSessions.keys())[0]);
    if (!targetId) return;
    const session = this.hidSessions.get(targetId);
    if (!session) return;

    this.clearLegacyRumbleTimer(session, false);
    this.clearSwitchPendingAck(session, false);
    this.clearSwitchRumbleTimers(session);

    try {
      if (session.kind === 'switch_pro') {
        await this.sendSwitchRumbleBytes(session, SWITCH_NEUTRAL_RUMBLE, SWITCH_NEUTRAL_RUMBLE);
      } else {
        const wasRumbling = session.outState.legacyRumbleActive;
        session.outState.leftTrigger = encodeTriggerEffect({ type: 'off' });
        session.outState.rightTrigger = encodeTriggerEffect({ type: 'off' });
        session.outState.legacyLeft = 0;
        session.outState.legacyRight = 0;
        session.outState.legacyRumbleActive = wasRumbling;
        try {
          await this.flushSessionOutput(session, { includeTriggers: true });
        } finally {
          session.outState.legacyRumbleActive = false;
        }
      }
    } catch {
      // ignore teardown errors
    }

    session.device.removeEventListener('inputreport', session.boundInputReport);
    try {
      if (session.device.opened) await session.device.close();
    } catch {
      // ignore
    }

    this.hidSessions.delete(targetId);
    if (this.hidSessions.size === 0 && this.hidDisconnectAttached && typeof navigator !== 'undefined' && navigator.hid) {
      navigator.hid.removeEventListener('disconnect', this.boundDisconnect);
      this.hidDisconnectAttached = false;
    }

    if (this.activeSlotId === targetId) {
      const remaining = this.getConnectedControllers();
      this.activeSlotId = remaining[0]?.id ?? null;
    }

    this.emit({ type: 'disconnected', slotId: targetId });

    if (options.forget) {
      const device = session.device as HIDDevice & { forget?: () => Promise<void> };
      if (typeof device.forget === 'function') await device.forget().catch(() => {});
    }
  }

  public async disconnectAll(): Promise<void> {
    const ids = Array.from(this.hidSessions.keys());
    for (const id of ids) {
      await this.disconnect(id);
    }
  }

  private handleDisconnect(e: HIDConnectionEvent): void {
    for (const [slotId, session] of this.hidSessions.entries()) {
      if (session.device === e.device) {
        this.clearLegacyRumbleTimer(session, false);
        this.clearSwitchPendingAck(session, false);
        this.clearSwitchRumbleTimers(session);
        session.device.removeEventListener('inputreport', session.boundInputReport);
        this.hidSessions.delete(slotId);
        if (this.activeSlotId === slotId) {
          const remaining = this.getConnectedControllers();
          this.activeSlotId = remaining[0]?.id ?? null;
        }
        this.emit({ type: 'disconnected', slotId });
      }
    }
    if (this.hidSessions.size === 0 && this.hidDisconnectAttached && typeof navigator !== 'undefined' && navigator.hid) {
      navigator.hid.removeEventListener('disconnect', this.boundDisconnect);
      this.hidDisconnectAttached = false;
    }
  }

  private handleInputReport(session: HidDeviceSession, event: HIDInputReportEvent): void {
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
    // Track browser-observed WebHID report rate (time-windowed with gap & burst guards)
    const now = performance.now();
    this.recordReportTimestamp(session, now);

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

    if (simple) {
      this.emitRawInput(session, now, reportId);
      return;
    }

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

    this.emitRawInput(session, now, reportId);
  }

  private populateGamepadInput(pad: ExtendedGamepad, out: UnifiedInputState): UnifiedInputState {
    const clamp = (v: number) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
    const baseId = this.identifyGamepad(pad);
    out.connected = true;
    out.source = 'gamepad';
    out.deviceName = baseId.displayName;
    out.isDualSense = baseId.model === 'dualsense' || baseId.model === 'dualsense_edge';
    out.identity = {
      ...baseId,
      transport: 'unknown',
      source: 'gamepad',
    };
    const rule = this.gamepadMappings.find((r) => {
      try {
        return r.match({ id: pad.id || '', mapping: pad.mapping ?? 'standard', index: pad.index });
      } catch {
        return false;
      }
    });
    // Only an explicit empty string means "non-standard"; older shims omit the field entirely.
    out.mapping = rule ? 'custom' : pad.mapping === '' ? 'nonstandard' : 'standard';

    out.sessionId = this.gamepadSession(pad);
    out.gamepadButtonCount = pad.buttons.length;
    out.rawButtons = out.mapping === 'nonstandard' ? pad.buttons.map((b) => b.pressed) : undefined;

    const axis = (name: 'lx' | 'ly' | 'rx' | 'ry', fallback: number) => {
      const src = rule?.axes?.[name];
      if (src === undefined) return clamp(pad.axes[fallback] ?? 0);
      const index = typeof src === 'number' ? src : src.index;
      const invert = typeof src === 'number' ? false : Boolean(src.invert);
      const v = clamp(pad.axes[index] ?? 0);
      return invert ? -v : v;
    };
    const unit = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    const trigger = (name: 'l2' | 'r2', fallback: number) => {
      const src = rule?.triggers?.[name];
      if (!src) return unit(pad.buttons[fallback]?.value ?? 0);
      if ('button' in src) return unit(pad.buttons[src.button]?.value ?? 0);
      const raw = pad.axes[src.axis] ?? (src.range === 'unsigned' ? 0 : -1);
      return unit(src.range === 'unsigned' ? raw : (raw + 1) / 2);
    };
    const pressed = (name: ButtonName, fallback: number) =>
      Boolean(pad.buttons[rule?.buttons?.[name] ?? fallback]?.pressed);

    // ZERO deadzone masking on Gamepad API raw axes
    out.lx = axis('lx', 0);
    out.ly = axis('ly', 1);
    out.rx = axis('rx', 2);
    out.ry = axis('ry', 3);
    out.l2 = trigger('l2', 6);
    out.r2 = trigger('r2', 7);

    for (const [name, index] of STANDARD_GAMEPAD_BUTTON_INDEX) out.buttons[name] = pressed(name, index);
    if (rule?.triggers?.l2) out.buttons.l2Btn = out.buttons.l2Btn || out.l2 > 0.5;
    if (rule?.triggers?.r2) out.buttons.r2Btn = out.buttons.r2Btn || out.r2 > 0.5;
    out.touch.active = false;
    out.touch2.active = false;
    out.battery.known = false;
    out.observedReportHz = null;
    return out;
  }

  /**
   * Returns a live input snapshot for a specific controller slot (e.g. `hid-1` or `gp-0`).
   * Returns a disconnected empty snapshot when that slot is not currently connected.
   */
  public getInputStateForSlot(slotId: string): UnifiedInputState {
    const hidSession = this.getHidSessionForSlot(slotId);
    if (hidSession) {
      this.refreshReportRateFreshness(hidSession);
      return hidSession.input;
    }

    const pad = this.getGamepadForSlot(slotId);
    if (pad) {
      let buf = this.gamepadInputs.get(pad.index);
      if (!buf) {
        buf = createEmptyInput();
        this.gamepadInputs.set(pad.index, buf);
      }
      return this.populateGamepadInput(pad, buf);
    }

    return createEmptyInput();
  }

  private readInputState(slotId: string | undefined, consumeVirtualLatch: boolean): UnifiedInputState {
    if (slotId !== undefined) {
      return this.getInputStateForSlot(slotId);
    }
    const virtualSnap = this.readVirtualSnapshot(consumeVirtualLatch);
    const activeHid = this.getActiveHidSession();
    if (activeHid) {
      this.refreshReportRateFreshness(activeHid);
      return mergeVirtualInputState(activeHid.input, virtualSnap);
    }

    const pad = this.getActiveGamepad();
    if (pad) {
      return mergeVirtualInputState(this.populateGamepadInput(pad, this.fallbackInput), virtualSnap);
    }

    if (virtualSnap?.active) {
      return mergeVirtualInputState(createEmptyInput(), virtualSnap);
    }

    // Keyboard fallback (when no physical controller is connected)
    const k = this.keysDown;
    const lx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ly = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const out = this.fallbackInput;
    out.connected = false;
    out.sessionId = undefined;
    out.rawButtons = undefined;
    out.gamepadButtonCount = undefined;
    out.source = 'keyboard_mouse';
    out.mapping = 'none';
    out.deviceName = 'Keyboard & Mouse';
    out.isDualSense = false;
    out.identity = {
      brand: 'none',
      model: 'none',
      displayName: 'Keyboard & Mouse',
      rawId: '',
      transport: 'disconnected',
      source: 'keyboard_mouse',
    };
    out.lx = lx;
    out.ly = ly;
    out.rx = 0;
    out.ry = 0;
    out.l2 = k.has('ShiftLeft') || k.has('KeyQ') ? 1 : 0;
    out.r2 = k.has('Space') || k.has('KeyE') ? 1 : 0;
    out.buttons.cross = k.has('Space') || k.has('Enter');
    out.buttons.circle = k.has('KeyC') || k.has('Escape');
    out.buttons.square = k.has('KeyR');
    out.buttons.triangle = k.has('KeyF');
    out.buttons.l1 = k.has('KeyQ');
    out.buttons.r1 = k.has('KeyE');
    out.buttons.l2Btn = out.l2 > 0.5;
    out.buttons.r2Btn = out.r2 > 0.5;
    out.buttons.l3 = false;
    out.buttons.r3 = false;
    out.buttons.up = k.has('ArrowUp') || k.has('KeyW');
    out.buttons.down = k.has('ArrowDown') || k.has('KeyS');
    out.buttons.left = k.has('ArrowLeft') || k.has('KeyA');
    out.buttons.right = k.has('ArrowRight') || k.has('KeyD');
    out.buttons.create = false;
    out.buttons.options = false;
    out.buttons.ps = false;
    out.buttons.touchpadClick = false;
    out.buttons.mute = false;
    out.buttons.fnL = false;
    out.buttons.fnR = false;
    out.buttons.paddleL = false;
    out.buttons.paddleR = false;
    out.gyro.x = 0;
    out.gyro.y = 0;
    out.gyro.z = 0;
    out.accel.x = 0;
    out.accel.y = 0;
    out.accel.z = 0;
    out.touch.active = false;
    out.touch2.active = false;
    out.battery.known = false;
    out.observedReportHz = null;
    return out;
  }

  public getInputState(slotId?: string): UnifiedInputState {
    return this.readInputState(slotId, true);
  }

  /**
   * Read-only input snapshot that does not consume virtual handheld one-frame fast-tap latches.
   * Used internally by capability polling so background checks never drop sub-frame taps.
   */
  public peekInputState(slotId?: string): UnifiedInputState {
    return this.readInputState(slotId, false);
  }

  /**
   * Computes a real-time capability matrix for the active controller slot (or a specific `slotId`).
   */
  public getCapabilityMatrixForSlot(
    slotId?: string,
    opts: { has4ChAudio?: boolean; hasControllerSpeaker?: boolean; includeVirtual?: boolean } = {}
  ): Record<CapabilityId, CapabilityStatus> {
    const baseState = this.peekInputState(slotId);
    const state =
      slotId !== undefined && opts.includeVirtual
        ? mergeVirtualInputState(baseState, this.readVirtualSnapshot(false))
        : baseState;
    const id = state.identity;
    const activeHid = this.getHidSessionForSlot(slotId);
    const isDsHid = activeHid?.kind === 'dualsense';
    const isSwitchProHid = activeHid?.kind === 'switch_pro';
    const isHid = Boolean(activeHid);
    const activeTransport = activeHid?.transport ?? 'unknown';
    const hasWebHid = DualSenseControllerManager.isWebHIDSupported();
    const isDS = id.model === 'dualsense' || id.model === 'dualsense_edge';
    const isVirtualHandheld = id.rawId === VIRTUAL_PAD_IDENTITY.rawId;
    const isXbox = id.brand === 'xbox' && !isVirtualHandheld;
    const isSwitchPro = id.model === 'switch_pro';
    const isNintendo = id.brand === 'nintendo' && !isVirtualHandheld;
    const connected = state.connected;
    const hasTrigRumble = this.hasTriggerRumbleSupport(slotId);
    const hasDualRumble = this.hasDualRumbleSupport(slotId);

    if (!connected) {
      const disc: CapabilityStatus = { inherent: false, availability: 'disconnected' };
      return {
        standard_input: disc,
        analog_triggers: disc,
        dual_motor_rumble: disc,
        impulse_triggers: disc,
        hd_rumble: disc,
        adaptive_triggers: disc,
        audio_haptics: disc,
        controller_speaker: disc,
        gyro: disc,
        accelerometer: disc,
        touchpad: disc,
        lightbar: disc,
        battery: disc,
      };
    }

    return {
      standard_input: {
        inherent: true,
        availability: 'ready',
        reason:
          state.mapping === 'nonstandard'
            ? 'Browser reports a non-standard layout; buttons may be misnamed. Provide createGamepadly({ gamepadMappings }) or connect via WebHID.'
            : undefined,
      },
      analog_triggers: {
        inherent: !isNintendo,
        availability: isNintendo ? 'unsupported' : 'ready',
        reason: isNintendo ? 'Nintendo Pro/Joy-Con triggers are digital buttons' : undefined,
      },
      dual_motor_rumble: {
        inherent: true,
        availability: isHid ? 'ready' : hasDualRumble ? 'ready' : 'unsupported',
        reason: !isHid && !hasDualRumble ? 'Browser Gamepad rumble actuator not exposed' : undefined,
      },
      impulse_triggers: {
        inherent: isXbox,
        availability: isXbox
          ? hasTrigRumble
            ? 'ready'
            : 'unsupported'
          : 'unsupported',
        reason: isXbox && !hasTrigRumble
          ? 'Requires Chrome/Edge 126+ with USB or Xbox Wireless Adapter (Windows Bluetooth often blocks trigger motors)'
          : undefined,
      },
      hd_rumble: {
        inherent: isNintendo,
        availability: !isNintendo
          ? 'unsupported'
          : isSwitchProHid
            ? 'ready'
            : isSwitchPro
              ? hasWebHid
                ? 'permission_required'
                : 'unsupported'
              : 'bridge_required',
        reason: isSwitchPro && !isSwitchProHid
          ? hasWebHid
            ? 'Connect Switch Pro via WebHID to unlock dual-band HD Rumble and 6-axis gyro'
            : 'WebHID requires desktop Chrome or Edge'
          : undefined,
      },
      adaptive_triggers: {
        inherent: isDS,
        availability: !isDS
          ? 'unsupported'
          : isDsHid
            ? 'ready'
            : hasWebHid
              ? 'permission_required'
              : 'unsupported',
        reason: isDS && !isDsHid
          ? hasWebHid
            ? 'Click Unlock DualSense WebHID (works over USB & Bluetooth)'
            : 'WebHID requires desktop Chrome or Edge'
          : undefined,
      },
      audio_haptics: {
        inherent: isDS,
        availability: !isDS
          ? 'unsupported'
          : opts.has4ChAudio
            ? 'ready'
            : activeTransport === 'bluetooth'
              ? 'configuration_required'
              : 'bridge_required',
        reason: isDS && !opts.has4ChAudio
          ? activeTransport === 'bluetooth'
            ? '4-channel audio haptics require a wired USB-C connection on Windows'
            : 'Optional Gamepadly Link or USB 4ch audio routing required'
          : undefined,
      },
      controller_speaker: {
        inherent: isDS,
        availability: !isDS
          ? 'unsupported'
          : opts.hasControllerSpeaker
            ? 'ready'
            : activeTransport === 'bluetooth'
              ? 'configuration_required'
              : 'bridge_required',
        reason: isDS && !opts.hasControllerSpeaker
          ? 'Requires wired USB-C DualSense audio output'
          : undefined,
      },
      gyro: {
        inherent: isDS || isNintendo,
        availability: isDS
          ? isDsHid
            ? 'ready'
            : hasWebHid
              ? 'permission_required'
              : 'unsupported'
          : isSwitchPro
            ? isSwitchProHid
              ? 'ready'
              : hasWebHid
                ? 'permission_required'
                : 'unsupported'
            : isNintendo
              ? 'bridge_required'
              : 'unsupported',
      },
      accelerometer: {
        inherent: isDS || isNintendo,
        availability: isDS
          ? isDsHid
            ? 'ready'
            : hasWebHid
              ? 'permission_required'
              : 'unsupported'
          : isSwitchPro
            ? isSwitchProHid
              ? 'ready'
              : hasWebHid
                ? 'permission_required'
                : 'unsupported'
            : isNintendo
              ? 'bridge_required'
              : 'unsupported',
      },
      touchpad: {
        inherent: isDS || id.model === 'dualshock4',
        availability: isDS
          ? isDsHid
            ? 'ready'
            : hasWebHid
              ? 'permission_required'
              : 'unsupported'
          : 'unsupported',
      },
      lightbar: {
        inherent: isDS || id.model === 'dualshock4',
        availability: isDS
          ? isDsHid
            ? 'ready'
            : hasWebHid
              ? 'permission_required'
              : 'unsupported'
          : 'unsupported',
      },
      battery: {
        inherent: true,
        availability: (isDS && isDsHid) || (isSwitchPro && isSwitchProHid) ? 'ready' : 'unknown',
      },
    };
  }

  public getCapabilityMatrix(
    opts: { has4ChAudio?: boolean; hasControllerSpeaker?: boolean } = {}
  ): Record<CapabilityId, CapabilityStatus> {
    return this.getCapabilityMatrixForSlot(undefined, opts);
  }

  /**
   * Drives Nintendo Switch Pro dual-band HD Rumble (LRA) over WebHID Report 0x10.
   * Automatically returns both motors to neutral off after `durationMs`.
   */
  public async playSwitchHdRumble(spec: SwitchHdRumbleSpec, slotId?: string): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'switch_pro' || !session.device.opened) return false;
    this.clearSwitchRumbleTimers(session);
    const seq = session.switchRumbleSeq;

    const left4 = encodeSwitchHdRumbleSide(spec.left);
    const right4 = encodeSwitchHdRumbleSide(spec.right);
    const rawDur = Number.isFinite(spec.durationMs) ? spec.durationMs! : 220;
    const dur = Math.max(30, Math.min(2500, Math.round(rawDur)));

    try {
      await this.sendSwitchRumbleBytes(session, left4, right4);
    } catch {
      return false;
    }

    if (session.switchRumbleSeq !== seq || !session.device.opened) {
      return false;
    }

    session.switchRumbleTimer = setTimeout(() => {
      if (session.switchRumbleSeq !== seq || !session.device.opened) return;
      this.clearSwitchRumbleTimers(session);
      void this.sendSwitchRumbleBytes(session, SWITCH_NEUTRAL_RUMBLE, SWITCH_NEUTRAL_RUMBLE).catch(() => {});
    }, dur);
    return true;
  }

  /**
   * Plays a timed sequence of Switch Pro HD Rumble steps (e.g., ice-cube sweep or L/R stereo pulse).
   */
  public async playSwitchHdRumbleSequence(
    steps: Array<SwitchHdRumbleSpec & { delayMs: number }>,
    slotId?: string
  ): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'switch_pro' || !session.device.opened || steps.length === 0) {
      return false;
    }
    this.clearSwitchRumbleTimers(session);
    const seq = session.switchRumbleSeq;

    let maxEndMs = 0;
    const MAX_SEQ_DELAY_MS = 10000;
    for (const step of steps) {
      if (session.switchRumbleSeq !== seq || !session.device.opened) return false;
      const rawDelay = Number.isFinite(step.delayMs) ? step.delayMs : 0;
      const startAt = Math.max(0, Math.min(MAX_SEQ_DELAY_MS, Math.round(rawDelay)));
      const rawDur = Number.isFinite(step.durationMs) ? step.durationMs! : 80;
      const dur = Math.max(30, Math.min(1200, Math.round(rawDur)));
      if (startAt + dur > maxEndMs) maxEndMs = startAt + dur;

      const left4 = encodeSwitchHdRumbleSide(step.left);
      const right4 = encodeSwitchHdRumbleSide(step.right);

      if (startAt === 0) {
        await this.sendSwitchRumbleBytes(session, left4, right4).catch(() => {});
        if (session.switchRumbleSeq !== seq || !session.device.opened) return false;
      } else {
        const t = setTimeout(() => {
          if (session.switchRumbleSeq !== seq || !session.device.opened) return;
          void this.sendSwitchRumbleBytes(session, left4, right4).catch(() => {});
        }, startAt);
        session.switchSeqTimers.push(t);
      }
    }

    if (session.switchRumbleSeq !== seq || !session.device.opened) return false;

    session.switchRumbleTimer = setTimeout(() => {
      if (session.switchRumbleSeq !== seq || !session.device.opened) return;
      this.clearSwitchRumbleTimers(session);
      void this.sendSwitchRumbleBytes(session, SWITCH_NEUTRAL_RUMBLE, SWITCH_NEUTRAL_RUMBLE).catch(() => {});
    }, maxEndMs + 15);

    return true;
  }

  public stopSwitchHdRumble(slotId?: string): void {
    if (slotId !== undefined) {
      const session = this.getHidSessionForSlot(slotId);
      if (session && session.kind === 'switch_pro' && session.device.opened) {
        this.clearSwitchRumbleTimers(session);
        void this.sendSwitchRumbleBytes(session, SWITCH_NEUTRAL_RUMBLE, SWITCH_NEUTRAL_RUMBLE).catch(() => {});
      }
      return;
    }
    for (const session of this.hidSessions.values()) {
      if (session.kind !== 'switch_pro' || !session.device.opened) continue;
      this.clearSwitchRumbleTimers(session);
      void this.sendSwitchRumbleBytes(session, SWITCH_NEUTRAL_RUMBLE, SWITCH_NEUTRAL_RUMBLE).catch(() => {});
    }
  }

  /**
   * Native Xbox Series Impulse Triggers (Chrome/Edge 126+, zero WebHID / zero install).
   * Automatically maps to HD Rumble when the targeted slot is a WebHID Switch Pro.
   */
  public async playTriggerRumble(
    leftTrigger: number,
    rightTrigger: number,
    durationMs: number,
    weakMagnitude = 0,
    strongMagnitude = 0,
    slotId?: string
  ): Promise<boolean> {
    const activeHid = this.getHidSessionForSlot(slotId);
    if (activeHid?.kind === 'switch_pro') {
      const lAmp = Math.max(leftTrigger, strongMagnitude);
      const rAmp = Math.max(rightTrigger, weakMagnitude);
      return this.playSwitchHdRumble(
        {
          left: lAmp > 0.02 ? { highFreqHz: 320, highAmp: lAmp * 0.65, lowFreqHz: 160, lowAmp: lAmp * 0.6 } : undefined,
          right: rAmp > 0.02 ? { highFreqHz: 320, highAmp: rAmp * 0.65, lowFreqHz: 160, lowAmp: rAmp * 0.6 } : undefined,
          durationMs,
        },
        slotId
      );
    }

    const pad = this.getGamepadForSlot(slotId);
    const act = pad?.vibrationActuator;
    if (!act?.playEffect) return false;
    const dur = Math.max(20, Math.min(2500, Math.round(durationMs)));
    const lt = Math.max(0, Math.min(1, leftTrigger));
    const rt = Math.max(0, Math.min(1, rightTrigger));
    const weak = Math.max(0, Math.min(1, weakMagnitude));
    const strong = Math.max(0, Math.min(1, strongMagnitude));

    if (this.hasTriggerRumbleSupport(slotId)) {
      try {
        const res = await act.playEffect('trigger-rumble', {
          startDelay: 0,
          duration: dur,
          leftTrigger: lt,
          rightTrigger: rt,
          weakMagnitude: weak,
          strongMagnitude: strong,
        });
        if (res !== 'not-supported' && res !== 'invalid-parameter') {
          return true;
        }
      } catch {
        // Fall through to dual-rumble if driver rejected trigger-rumble
      }
    }

    const fallbackWeak = Math.max(weak, rt * 0.65);
    const fallbackStrong = Math.max(strong, lt * 0.65);
    if (fallbackWeak > 0 || fallbackStrong > 0) {
      return this.playDualRumble(fallbackWeak, fallbackStrong, dur, slotId);
    }
    return false;
  }

  /**
   * Standard Gamepad API dual-rumble for Xbox / Switch / Generic controllers.
   * Automatically uses true HD Rumble when the targeted slot is a WebHID Switch Pro.
   */
  public async playDualRumble(
    weakMagnitude: number,
    strongMagnitude: number,
    durationMs: number,
    slotId?: string
  ): Promise<boolean> {
    const activeHid = this.getHidSessionForSlot(slotId);
    if (activeHid?.kind === 'switch_pro') {
      const side: SwitchHdRumbleSide = {
        highFreqHz: 320,
        highAmp: Math.max(0, Math.min(0.85, weakMagnitude * 0.8)),
        lowFreqHz: 150,
        lowAmp: Math.max(0, Math.min(0.85, strongMagnitude * 0.8)),
      };
      return this.playSwitchHdRumble({ left: side, right: side, durationMs }, slotId);
    }

    const pad = this.getGamepadForSlot(slotId);
    const act = pad?.vibrationActuator;
    if (!act?.playEffect) return false;
    try {
      const res = await act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(20, Math.min(2500, Math.round(durationMs))),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
      });
      return res !== 'not-supported' && res !== 'invalid-parameter';
    } catch {
      return false;
    }
  }

  private stopDualSenseLegacyRumble(slotId?: string): void {
    const stopOne = (session: HidDeviceSession) => {
      if (session.kind !== 'dualsense') return;
      this.clearLegacyRumbleTimer(session, false);
      if (!session.device.opened || !session.outState.legacyRumbleActive) return;
      session.outState.legacyLeft = 0;
      session.outState.legacyRight = 0;
      void this.flushSessionOutput(session, {})
        .then(() => {
          if (session.legacyTimer === null && session.outState.legacyLeft === 0 && session.outState.legacyRight === 0) {
            session.outState.legacyRumbleActive = false;
            return this.flushSessionOutput(session, { includeAudioConfig: true });
          }
        })
        .catch(() => {
          session.outState.legacyRumbleActive = false;
        });
    };
    if (slotId !== undefined) {
      const session = this.getHidSessionForSlot(slotId);
      if (session) stopOne(session);
      return;
    }
    for (const session of this.hidSessions.values()) {
      stopOne(session);
    }
  }

  public stopGamepadRumble(slotId?: string): void {
    this.stopSwitchHdRumble(slotId);
    this.stopDualSenseLegacyRumble(slotId);
    if (!DualSenseControllerManager.isGamepadSupported()) return;
    if (slotId !== undefined) {
      const pad = this.getGamepadForSlot(slotId);
      if (pad?.vibrationActuator?.reset) {
        void pad.vibrationActuator.reset().catch(() => {});
      }
      return;
    }
    for (const pad of this.getAllRawGamepads()) {
      const act = pad.vibrationActuator;
      if (act?.reset) {
        void act.reset().catch(() => {});
      }
    }
  }

  /**
   * Backwards-compatible helper used when 4ch VCM audio is not active.
   */
  public triggerGamepadRumbleFallback(
    weakMagnitude: number,
    strongMagnitude: number,
    durationMs: number,
    slotId?: string
  ): void {
    const activeHid = this.getHidSessionForSlot(slotId);
    if (activeHid?.kind === 'switch_pro') {
      void this.playDualRumble(weakMagnitude, strongMagnitude, durationMs, slotId);
      return;
    }
    if (activeHid?.kind === 'dualsense') {
      void this.pulseLegacyRumble(
        Math.round(Math.max(0, Math.min(1, strongMagnitude)) * 220),
        Math.round(Math.max(0, Math.min(1, weakMagnitude)) * 220),
        Math.max(25, Math.min(350, durationMs)),
        slotId
      );
      return;
    }
    void this.playDualRumble(weakMagnitude, strongMagnitude, durationMs, slotId);
  }

  private buildCommonPayload(
    outState: HidOutState,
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

  private async flushSessionOutput(
    session: HidDeviceSession,
    opts: { includeAudioConfig?: boolean; includeTriggers?: boolean; includeLeds?: boolean } = {}
  ): Promise<boolean> {
    if (session.kind !== 'dualsense' || !session.device.opened) return false;
    const common = this.buildCommonPayload(session.outState, opts);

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

  public async flushOutput(opts: {
    includeAudioConfig?: boolean;
    includeTriggers?: boolean;
    includeLeds?: boolean;
  } = {}): Promise<boolean> {
    const session = this.getActiveHidSession();
    if (!session || session.kind !== 'dualsense') return false;
    return this.flushSessionOutput(session, opts);
  }

  public async setAudioConfig(
    cfg: {
      speakerVolume?: number;
      headphoneVolume?: number;
      audioRoute?: AudioRouteMode;
      speakerPreamp?: number;
    },
    slotId?: string
  ): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'dualsense') return false;
    if (cfg.speakerVolume !== undefined) session.outState.speakerVolume = cfg.speakerVolume;
    if (cfg.headphoneVolume !== undefined) session.outState.headphoneVolume = cfg.headphoneVolume;
    if (cfg.audioRoute !== undefined) session.outState.audioRoute = cfg.audioRoute;
    if (cfg.speakerPreamp !== undefined) session.outState.speakerPreamp = cfg.speakerPreamp;
    return this.flushSessionOutput(session, { includeAudioConfig: true });
  }

  public async setTriggers(
    left?: TriggerEffectSpec,
    right?: TriggerEffectSpec,
    slotId?: string
  ): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'dualsense') return false;
    const prevLeft = session.outState.leftTrigger;
    const prevRight = session.outState.rightTrigger;
    const nextLeft = left ? encodeTriggerEffect(left) : undefined;
    const nextRight = right ? encodeTriggerEffect(right) : undefined;
    if (nextLeft) session.outState.leftTrigger = nextLeft;
    if (nextRight) session.outState.rightTrigger = nextRight;
    try {
      const ok = await this.flushSessionOutput(session, { includeTriggers: true });
      if (!ok) {
        if (nextLeft && session.outState.leftTrigger === nextLeft) session.outState.leftTrigger = prevLeft;
        if (nextRight && session.outState.rightTrigger === nextRight) session.outState.rightTrigger = prevRight;
      }
      return ok;
    } catch (err) {
      if (nextLeft && session.outState.leftTrigger === nextLeft) session.outState.leftTrigger = prevLeft;
      if (nextRight && session.outState.rightTrigger === nextRight) session.outState.rightTrigger = prevRight;
      throw err;
    }
  }

  public async resetTriggers(slotId?: string): Promise<boolean> {
    this.stopGamepadRumble(slotId);
    if (slotId !== undefined) {
      const session = this.getHidSessionForSlot(slotId);
      if (!session || !session.device.opened || session.kind !== 'dualsense') return false;
      session.outState.leftTrigger = encodeTriggerEffect({ type: 'off' });
      session.outState.rightTrigger = encodeTriggerEffect({ type: 'off' });
      return this.flushSessionOutput(session, { includeTriggers: true }).catch(() => false);
    }
    let resetAny = false;
    for (const session of this.hidSessions.values()) {
      if (!session.device.opened || session.kind !== 'dualsense') continue;
      session.outState.leftTrigger = encodeTriggerEffect({ type: 'off' });
      session.outState.rightTrigger = encodeTriggerEffect({ type: 'off' });
      const ok = await this.flushSessionOutput(session, { includeTriggers: true }).catch(() => false);
      if (ok) resetAny = true;
    }
    return resetAny;
  }

  /**
   * Fire-and-forget safety reset across ALL connected WebHID and Gamepad controllers
   * used inside `pagehide` / `beforeunload` so no controller ever stays stuck with stiff triggers or rumble.
   */
  public emergencyReset(): void {
    this.stopSwitchHdRumble();
    if (DualSenseControllerManager.isGamepadSupported()) {
      for (const pad of this.getAllRawGamepads()) {
        const act = pad.vibrationActuator;
        if (act?.reset) {
          void act.reset().catch(() => {});
        }
      }
    }
    for (const session of this.hidSessions.values()) {
      if (!session.device.opened || session.kind !== 'dualsense') continue;
      this.clearLegacyRumbleTimer(session, false);
      const wasRumbling = session.outState.legacyRumbleActive;
      session.outState.leftTrigger = encodeTriggerEffect({ type: 'off' });
      session.outState.rightTrigger = encodeTriggerEffect({ type: 'off' });
      session.outState.legacyLeft = 0;
      session.outState.legacyRight = 0;
      session.outState.legacyRumbleActive = wasRumbling;
      session.outState.lightbar = [23, 23, 23];
      session.outState.muteLed = 'off';
      void this.flushSessionOutput(session, { includeTriggers: true, includeLeds: true }).catch(() => {});
      session.outState.legacyRumbleActive = false;
    }
  }

  public async setLightbar(r: number, g: number, b: number, slotId?: string): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'dualsense') return false;
    session.outState.lightbar = [r & 0xff, g & 0xff, b & 0xff];
    return this.flushSessionOutput(session, { includeLeds: true });
  }

  /**
   * Sets the player indicator LED bitmask over WebHID:
   * - DualSense / DualSense Edge: 5 white LEDs below touchpad (`0x00..0x1f`, e.g. `0x04` = center, `0x1f` = all 5).
   * - Switch Pro: 4 green LEDs on bottom edge (`0x00..0x0f`, e.g. `0x01`, `0x03`, `0x07`, `0x0f`).
   */
  public async setPlayerLeds(mask: number, slotId?: string): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || !session.device.opened) return false;
    if (session.kind === 'switch_pro') {
      await this.sendSwitchSubcommand(session, 0x30, [mask & 0x0f]);
      return true;
    }
    session.outState.playerLeds = mask & 0x1f;
    return this.flushSessionOutput(session, { includeLeds: true });
  }

  /**
   * Controls the DualSense / DualSense Edge orange microphone mute button LED (`'off' | 'on' | 'pulse'`).
   */
  public async setMuteLed(mode: MuteLedMode, slotId?: string): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'dualsense') return false;
    session.outState.muteLed = mode;
    return this.flushSessionOutput(session, { includeLeds: true });
  }

  public async pulseLegacyRumble(
    left = 200,
    right = 200,
    durationMs = 250,
    slotId?: string
  ): Promise<boolean> {
    const session = this.getHidSessionForSlot(slotId);
    if (!session || session.kind !== 'dualsense' || !session.device.opened) return false;
    this.clearLegacyRumbleTimer(session, false);
    const seq = session.legacySeq;
    session.outState.legacyRumbleActive = true;
    session.outState.legacyLeft = left;
    session.outState.legacyRight = right;
    try {
      await this.flushSessionOutput(session, {});
    } catch (err) {
      if (session.legacySeq === seq) session.outState.legacyRumbleActive = false;
      throw err;
    }
    if (session.legacySeq !== seq || !session.device.opened) return false;
    return new Promise((resolve) => {
      session.legacyResolve = resolve;
      session.legacyTimer = setTimeout(async () => {
        session.legacyTimer = null;
        const done = session.legacyResolve;
        session.legacyResolve = null;
        if (session.legacySeq !== seq) {
          done?.(false);
          return;
        }
        try {
          session.outState.legacyLeft = 0;
          session.outState.legacyRight = 0;
          await this.flushSessionOutput(session, {});
          if (session.legacySeq === seq) {
            session.outState.legacyRumbleActive = false;
            await this.flushSessionOutput(session, { includeAudioConfig: true });
          }
        } catch {
          if (session.legacySeq === seq) session.outState.legacyRumbleActive = false;
        }
        done?.(true);
      }, durationMs);
    });
  }
}

/** Semantic alias for external consumers building brand-agnostic controller apps. */
export { DualSenseControllerManager as ControllerManager };
