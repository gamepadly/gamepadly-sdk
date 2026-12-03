/**
 * Sample-driven audio & 4-channel VCM haptics types + procedural PCM tactile buffer builder.
 * Pure TypeScript with zero Web Audio dependency so core `@gamepadly/sdk` stays headless & tree-shakable.
 */

export type SampleRoute = 'pc' | 'speaker' | 'vcm' | 'quad';

export interface RawPcmSample {
  /** Sample rate in Hz (48000 recommended for DualSense 4-channel VCM fidelity). */
  sampleRate: number;
  /**
   * Channel PCM arrays (`-1..1` float samples):
   * - 1 channel: mono
   * - 2 channels: stereo `[left, right]`
   * - 4 channels (for `route: 'quad'`): `[speakerL, speakerR, vcmLeft, vcmRight]`
   */
  channels: Float32Array[];
}

export type SampleSource = string | ArrayBuffer | RawPcmSample;

export interface PlaySampleOptions {
  /**
   * Output bus routing:
   * - `'pc'`      — PC speakers / headphones (stereo panned)
   * - `'speaker'` — DualSense built-in controller speaker Ch0+Ch1 (falls back to PC if unbound)
   * - `'vcm'`     — DualSense L/R voice-coil actuators Ch2+Ch3 (falls back via cross-brand haptics router)
   * - `'quad'`    — Synchronized 4-channel playback: Ch0/1 -> Controller Speaker, Ch2/3 -> L/R VCM
   * Default `'pc'`.
   */
  route?: SampleRoute;
  /** Stereo pan `-1` (left) .. `+1` (right). Default `0`. */
  pan?: number;
  /** Playback gain `0..1.5`. Default `0.85`. */
  gain?: number;
  /** Playback rate `0.25..4.0` (modulate pitch/texture with movement speed). Default `1.0`. */
  playbackRate?: number;
  /** Loop continuously until `.stop()` is called. Default `false`. */
  loop?: boolean;
  /** Optional start delay in milliseconds. Default `0`. */
  delayMs?: number;
  /**
   * Optional cross-brand fallback tactile pulse used by `PlayerHandle` when `route` is `'vcm'`
   * or `'quad'` on non-4ch hardware (Switch Pro HD Rumble, Xbox Impulse Triggers, standard rumble).
   */
  fallbackHaptic?: {
    freqHz?: number;
    durationMs?: number;
    intensity?: number;
  };
}

export interface SamplePlaybackHandle {
  /** Dynamically modulates an active (especially looping) sample's pan, gain, or playback rate. */
  update(params: { pan?: number; gain?: number; playbackRate?: number }): void;
  /** Stops playback cleanly, with an optional smooth fade-out in milliseconds. */
  stop(fadeOutMs?: number): void;
  /** True while the sample node is still active. */
  readonly active: boolean;
}

export const NOOP_SAMPLE_HANDLE: SamplePlaybackHandle = {
  update() {},
  stop() {},
  get active() {
    return false;
  },
};

export type TactileBufferPreset =
  | 'footstep_ice'
  | 'footstep_metal'
  | 'footstep_gravel'
  | 'footstep_water'
  | 'zipper_tick'
  | 'spring_boing'
  | 'engine_hum';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function makeSeededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

/**
 * Generates deterministic 48 kHz 4-channel quad PCM tactile samples (`[spkL, spkR, vcmL, vcmR]`)
 * with synchronized near-field speaker transients (Ch0/1) and voice-coil waveforms (Ch2/3).
 * Ideal for prototyping Astro-style surface footsteps, zipper ticks, and springs with zero external assets.
 */
export function createTactileBuffer(
  preset: TactileBufferPreset,
  sampleRate = 48000
): RawPcmSample {
  const sr = Math.max(8000, Math.round(sampleRate));
  const noise = makeSeededNoise(preset.length * 9973 + 1337);

  const durationSec: Record<TactileBufferPreset, number> = {
    footstep_ice: 0.09,
    footstep_metal: 0.14,
    footstep_gravel: 0.11,
    footstep_water: 0.16,
    zipper_tick: 0.032,
    spring_boing: 0.28,
    engine_hum: 0.5,
  };

  const len = Math.max(64, Math.round(durationSec[preset] * sr));
  const spkL = new Float32Array(len);
  const spkR = new Float32Array(len);
  const vcmL = new Float32Array(len);
  const vcmR = new Float32Array(len);

  let lp = 0;
  let phaseVcm = 0;
  let phaseSpk = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const u = i / len;
    const rawN = noise();
    lp = lp * 0.72 + rawN * 0.28;

    let spk = 0;
    let vcm = 0;

    switch (preset) {
      case 'footstep_ice': {
        const env = Math.pow(1 - u, 2.2) * Math.min(1, t / 0.003);
        phaseVcm += (2 * Math.PI * (240 - u * 90)) / sr;
        phaseSpk += (2 * Math.PI * (2400 - u * 950)) / sr;
        vcm = (Math.sin(phaseVcm) * 0.65 + (rawN - lp) * 0.45) * env;
        spk = (Math.sin(phaseSpk) * 0.45 + (rawN - lp) * 0.65) * env;
        break;
      }
      case 'footstep_metal': {
        const envVcm = Math.pow(1 - u, 1.8) * Math.min(1, t / 0.002);
        const envSpk = Math.pow(1 - u, 1.4) * Math.min(1, t / 0.002);
        phaseVcm += (2 * Math.PI * (148 - u * 35)) / sr;
        phaseSpk += (2 * Math.PI * 1380) / sr;
        vcm = (Math.sin(phaseVcm) * 0.78 + Math.sin(phaseVcm * 2.13) * 0.22) * envVcm;
        spk = (Math.sin(phaseSpk) * 0.55 + Math.sin(phaseSpk * 1.47) * 0.35 + (rawN - lp) * 0.2) * envSpk;
        break;
      }
      case 'footstep_gravel': {
        const env = Math.pow(1 - u, 1.9) * Math.min(1, t / 0.004);
        const grain = 0.55 + 0.45 * Math.sin(2 * Math.PI * 62 * t);
        phaseVcm += (2 * Math.PI * (118 + lp * 40)) / sr;
        vcm = (Math.sin(phaseVcm) * 0.5 + lp * 0.65) * grain * env;
        spk = (rawN * 0.72 + lp * 0.28) * grain * env;
        break;
      }
      case 'footstep_water': {
        const env = Math.sin(Math.PI * Math.pow(u, 0.7)) * (1 - u * 0.35);
        phaseVcm += (2 * Math.PI * (78 - u * 32)) / sr;
        phaseSpk += (2 * Math.PI * (520 + u * 640)) / sr;
        vcm = (Math.sin(phaseVcm) * 0.75 + lp * 0.35) * env;
        spk = (Math.sin(phaseSpk) * 0.35 + lp * 0.6) * env;
        break;
      }
      case 'zipper_tick': {
        const env = Math.pow(1 - u, 2.8) * Math.min(1, t / 0.0015);
        phaseVcm += (2 * Math.PI * (260 - u * 110)) / sr;
        phaseSpk += (2 * Math.PI * (2850 - u * 900)) / sr;
        vcm = Math.sin(phaseVcm) * env;
        spk = (Math.sin(phaseSpk) * 0.7 + (rawN - lp) * 0.3) * env;
        break;
      }
      case 'spring_boing': {
        const env = Math.pow(1 - u, 1.35) * Math.min(1, t / 0.004);
        const wobble = Math.sin(2 * Math.PI * 19 * t);
        phaseVcm += (2 * Math.PI * (68 + u * 115 + wobble * 18)) / sr;
        phaseSpk += (2 * Math.PI * (260 + u * 540 + wobble * 45)) / sr;
        vcm = Math.sin(phaseVcm) * env * 0.92;
        spk = Math.sin(phaseSpk) * env * 0.78;
        break;
      }
      case 'engine_hum': {
        // Seamless loopable periodic engine waveform (exact integer cycles over 0.5s!)
        const fBase = 48; // 24 cycles in 0.5s
        const w1 = Math.sin(2 * Math.PI * fBase * t);
        const w2 = Math.sin(2 * Math.PI * (fBase * 2) * t) * 0.45;
        const w3 = Math.sin(2 * Math.PI * (fBase * 3) * t) * 0.22;
        vcm = (w1 + w2 + w3) * 0.58;
        spk = (w2 * 0.5 + w3 * 0.5) * 0.35;
        break;
      }
    }

    const sClamped = clamp(spk, -0.95, 0.95);
    const vClamped = clamp(vcm, -0.95, 0.95);
    spkL[i] = sClamped;
    spkR[i] = sClamped;
    vcmL[i] = vClamped;
    vcmR[i] = vClamped;
  }

  return {
    sampleRate: sr,
    channels: [spkL, spkR, vcmL, vcmR],
  };
}
