import type { SwitchHdRumbleSpec, TriggerEffectSpec } from '../hid/index.js';

export type TriggerPresetId =
  | 'off'
  | 'weapon'
  | 'heavy_weapon'
  | 'bow'
  | 'abs'
  | 'soft_wall'
  | 'rapid_pulse'
  | 'precision_damp';

export const TRIGGER_PRESETS: Record<TriggerPresetId, TriggerEffectSpec> = {
  off: { type: 'off' },
  weapon: { type: 'weapon', startZone: 2, endZone: 5, strength: 7 },
  heavy_weapon: { type: 'weapon', startZone: 3, endZone: 6, strength: 8 },
  bow: { type: 'slope', startZone: 1, endZone: 8, startStrength: 1, endStrength: 7 },
  abs: { type: 'vibration', startZone: 2, amplitude: 6, frequencyHz: 22 },
  soft_wall: { type: 'feedback', startZone: 4, strength: 4 },
  rapid_pulse: { type: 'vibration', startZone: 1, amplitude: 7, frequencyHz: 14 },
  precision_damp: { type: 'feedback', startZone: 2, strength: 3 },
};

export type TactilePresetId =
  | 'click'
  | 'ratchet'
  | 'wall_hit'
  | 'marble_click'
  | 'recoil'
  | 'heavy_impact'
  | 'lock_unlock'
  | 'splash'
  | 'boost'
  | 'error_buzz';

export interface TactilePresetSpec {
  freqHz: number;
  endFreqHz?: number;
  durationMs: number;
  intensity: number;
  wave?: OscillatorType;
  /** Optional Xbox impulse trigger emphasis (0..1) */
  triggerEmphasis?: number;
  /** Optional Switch Pro dual-band fine tuning */
  switchHd?: {
    highFreqHz: number;
    lowFreqHz: number;
    highWeight: number;
    lowWeight: number;
  };
}

export const TACTILE_PRESETS: Record<TactilePresetId, TactilePresetSpec> = {
  click: {
    freqHz: 210,
    endFreqHz: 140,
    durationMs: 26,
    intensity: 0.45,
    wave: 'triangle',
    triggerEmphasis: 0.65,
    switchHd: { highFreqHz: 340, lowFreqHz: 165, highWeight: 0.75, lowWeight: 0.25 },
  },
  ratchet: {
    freqHz: 180,
    endFreqHz: 110,
    durationMs: 22,
    intensity: 0.5,
    wave: 'triangle',
    triggerEmphasis: 0.75,
    switchHd: { highFreqHz: 320, lowFreqHz: 155, highWeight: 0.8, lowWeight: 0.2 },
  },
  wall_hit: {
    freqHz: 135,
    endFreqHz: 58,
    durationMs: 65,
    intensity: 0.78,
    wave: 'triangle',
    triggerEmphasis: 0.5,
    switchHd: { highFreqHz: 290, lowFreqHz: 130, highWeight: 0.55, lowWeight: 0.75 },
  },
  marble_click: {
    freqHz: 290,
    endFreqHz: 210,
    durationMs: 32,
    intensity: 0.62,
    wave: 'sine',
    triggerEmphasis: 0.85,
    switchHd: { highFreqHz: 380, lowFreqHz: 190, highWeight: 0.85, lowWeight: 0.18 },
  },
  recoil: {
    freqHz: 115,
    endFreqHz: 46,
    durationMs: 75,
    intensity: 0.88,
    wave: 'triangle',
    triggerEmphasis: 1.0,
    switchHd: { highFreqHz: 310, lowFreqHz: 120, highWeight: 0.65, lowWeight: 0.85 },
  },
  heavy_impact: {
    freqHz: 75,
    endFreqHz: 34,
    durationMs: 140,
    intensity: 0.95,
    wave: 'sine',
    triggerEmphasis: 0.7,
    switchHd: { highFreqHz: 220, lowFreqHz: 95, highWeight: 0.45, lowWeight: 0.95 },
  },
  lock_unlock: {
    freqHz: 95,
    endFreqHz: 220,
    durationMs: 120,
    intensity: 0.72,
    wave: 'triangle',
    triggerEmphasis: 0.6,
    switchHd: { highFreqHz: 350, lowFreqHz: 150, highWeight: 0.7, lowWeight: 0.55 },
  },
  splash: {
    freqHz: 90,
    endFreqHz: 48,
    durationMs: 110,
    intensity: 0.6,
    wave: 'sine',
    triggerEmphasis: 0.35,
    switchHd: { highFreqHz: 250, lowFreqHz: 120, highWeight: 0.5, lowWeight: 0.6 },
  },
  boost: {
    freqHz: 65,
    endFreqHz: 165,
    durationMs: 160,
    intensity: 0.75,
    wave: 'sawtooth',
    triggerEmphasis: 0.85,
    switchHd: { highFreqHz: 300, lowFreqHz: 135, highWeight: 0.6, lowWeight: 0.75 },
  },
  error_buzz: {
    freqHz: 145,
    endFreqHz: 115,
    durationMs: 95,
    intensity: 0.65,
    wave: 'square',
    triggerEmphasis: 0.45,
    switchHd: { highFreqHz: 260, lowFreqHz: 125, highWeight: 0.55, lowWeight: 0.65 },
  },
};

/**
 * Helper to build a Switch Pro stereo HD Rumble frame from pan (-1..+1), frequency, and intensity (0..1).
 */
export function buildSwitchHdFromPulse(opts: {
  pan?: number;
  freqHz: number;
  intensity: number;
  durationMs: number;
  highFreqHz?: number;
  lowFreqHz?: number;
  highWeight?: number;
  lowWeight?: number;
}): SwitchHdRumbleSpec {
  const pan = Math.max(-1, Math.min(1, opts.pan ?? 0));
  const intensity = Math.max(0, Math.min(1, opts.intensity));
  const leftGain = Math.min(1, 1 - Math.max(0, pan));
  const rightGain = Math.min(1, 1 + Math.min(0, pan));

  const highFreqHz = opts.highFreqHz ?? Math.max(160, Math.min(620, opts.freqHz * 1.9));
  const lowFreqHz = opts.lowFreqHz ?? Math.max(60, Math.min(240, opts.freqHz));
  const highBias = opts.highWeight ?? (opts.freqHz >= 140 ? 0.78 : 0.42);
  const lowBias = opts.lowWeight ?? (opts.freqHz < 140 ? 0.82 : 0.38);

  const mkSide = (gain: number) => {
    const scaled = intensity * gain;
    if (scaled < 0.02) return undefined;
    return {
      highFreqHz,
      highAmp: Math.min(0.85, scaled * highBias * 0.85),
      lowFreqHz,
      lowAmp: Math.min(0.85, scaled * lowBias * 0.85),
    };
  };

  return {
    left: mkSide(leftGain),
    right: mkSide(rightGain),
    durationMs: Math.max(30, Math.min(2500, Math.round(opts.durationMs))),
  };
}
