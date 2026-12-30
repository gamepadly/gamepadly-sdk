import type { SwitchHdRumbleSide } from './index.js';

const SWITCH_NEUTRAL_RUMBLE = /* @__PURE__ */ new Uint8Array([0x00, 0x01, 0x40, 0x40]);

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
