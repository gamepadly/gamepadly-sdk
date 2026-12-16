import type {
  DualSenseControllerManager,
  SwitchHdRumbleSpec,
} from '../hid/index.js';
import {
  TACTILE_PRESETS,
  buildSwitchHdFromPulse,
  type TactilePresetId,
} from './presets.js';
import {
  triggerMobileVibratePulse,
  triggerMobileVibrateSweep,
} from './mobileVibrate.js';
import type {
  PlaySampleOptions,
  SamplePlaybackHandle,
  SampleSource,
} from './samples.js';

export interface HapticPulseSpec {
  pan?: number; // -1 (Left) .. +1 (Right)
  freqHz: number; // 25..360Hz ideal VCM band
  endFreqHz?: number;
  durationMs: number;
  intensity: number; // 0..1
  wave?: OscillatorType;
  delayMs?: number;
}

export interface HapticSweepSpec {
  fromPan: number;
  toPan: number;
  fromHz: number;
  toHz: number;
  durationMs: number;
  intensity: number;
  wave?: OscillatorType;
}

export interface ToneSpec {
  freqHz: number;
  endFreqHz?: number;
  durationMs: number;
  intensity?: number; // 0..1
  pan?: number; // -1..1
  wave?: OscillatorType;
  delayMs?: number;
}

export interface NoiseBurstSpec {
  durationMs: number;
  filterType?: BiquadFilterType;
  freqHz: number;
  endFreqHz?: number;
  q?: number;
  intensity?: number;
  pan?: number;
  delayMs?: number;
}

export type ContinuousPreset = 'ice' | 'metal' | 'gravel' | 'grass' | 'water' | 'engine' | 'tension';

export interface ContinuousHapticHandle {
  update(params: { intensity?: number; speed?: number; pan?: number; freqScale?: number }): void;
  stop(): void;
}

export type ComboPresetId =
  | 'ratchet_tick'
  | 'lock_sweet_spot'
  | 'lock_unlock'
  | 'fish_bite'
  | 'fish_splash'
  | 'pistol'
  | 'shotgun'
  | 'bow_release'
  | 'thunder';

export interface ImpulseTriggerSpec {
  left?: number; // 0..1
  right?: number; // 0..1
  durationMs?: number;
  weakGrip?: number; // 0..1
  strongGrip?: number; // 0..1
}

/** Structural 4-channel sample playback sink satisfied by `SampleBank` and `LinkAudioEngine`. */
export interface SampleAudioSink {
  loadSample(id: string, source: SampleSource): Promise<boolean>;
  hasSample(id: string): boolean;
  unloadSample(id: string): void;
  playSample(id: string, options?: PlaySampleOptions): SamplePlaybackHandle;
}

/**
 * Structural audio/4ch-haptics sink satisfied by `ThreeLayerAudioEngine` in `@gamepadly/sdk/link`.
 * Keeping this interface in core ensures `@gamepadly/sdk` stays tree-shakable with zero audio dependency.
 */
export interface HapticAudioSink {
  readonly dsMode: 'companion' | 'setsinkid' | 'none';
  readonly dsMaxChannelCount: number;
  playHapticPulse(spec: HapticPulseSpec): void;
  playHapticSweep(spec: HapticSweepSpec): void;
  createContinuous(preset: ContinuousPreset): ContinuousHapticHandle;
  playComboPreset(presetId: ComboPresetId, pan?: number): void;
  playPcTone(spec: ToneSpec): void;
  playPcNoiseBurst(opts: NoiseBurstSpec): void;
  playControllerSpeakerTone(spec: ToneSpec): void;
  /** Optional: silences every continuous haptic/audio layer (called on page exit). */
  stopAllContinuous?(): void;
  /** Optional: releases the DualSense 4-channel output (called on page exit when enabled). */
  teardownDsOutput?(): Promise<void>;
  loadSample?(id: string, source: SampleSource): Promise<boolean>;
  hasSample?(id: string): boolean;
  unloadSample?(id: string): void;
  playSample?(id: string, options?: PlaySampleOptions): SamplePlaybackHandle;
}

export type HapticRouteTier =
  | '4ch_vcm'
  | 'hd_rumble'
  | 'impulse_triggers'
  | 'dual_rumble'
  | 'mobile_vibrate'
  | 'none';

export interface HapticRouteContext {
  hid: DualSenseControllerManager;
  audio?: HapticAudioSink | null;
  slotId?: string;
  /** Whether this slot can use the attached 4ch audio stream (true for active/primary DualSense). */
  allow4ChAudio?: boolean;
  /**
   * Whether this slot may fall back to `navigator.vibrate()` on supported touch devices when no
   * physical controller is connected. Defaults to `true` when `slotId` is omitted (active slot).
   */
  allowMobileVibrate?: boolean;
}

function canUse4Ch(ctx: HapticRouteContext): boolean {
  if (ctx.allow4ChAudio === false) return false;
  return Boolean(ctx.audio && ctx.audio.dsMode !== 'none' && ctx.audio.dsMaxChannelCount >= 4);
}

function canFallbackToMobileVibrate(ctx: HapticRouteContext): boolean {
  const allowed = ctx.allowMobileVibrate ?? ctx.slotId === undefined;
  if (!allowed) return false;
  if (typeof ctx.hid.getConnectedControllers === 'function' && ctx.hid.getConnectedControllers().length > 0) {
    return false;
  }
  return true;
}

/**
 * Routes a tactile pulse across hardware tiers with faithful stereo & frequency preservation:
 * 1. DualSense 4ch VCM audio (when attached & active)
 * 2. Nintendo Switch Pro dual-band LRA HD Rumble (preserves pan + freqHz)
 * 3. Xbox Series Impulse Triggers (maps pan + crisp frequencies into L/R trigger motors)
 * 4. Standard Gamepad / DualSense legacy dual-motor fallback
 * 5. Android browser `navigator.vibrate()` fallback on touch devices with no physical pad
 *
 * Returns the actual hardware tier selected (`HapticRouteTier`).
 */
export function routeHapticPulse(ctx: HapticRouteContext, spec: HapticPulseSpec): HapticRouteTier {
  if (canUse4Ch(ctx)) {
    ctx.audio!.playHapticPulse(spec);
    return '4ch_vcm';
  }

  const matrix = ctx.hid.getCapabilityMatrixForSlot(ctx.slotId);
  const intensity = Math.max(0, Math.min(1, spec.intensity));
  const durationMs = Math.max(25, Math.min(2500, Math.round(spec.durationMs)));
  const pan = Math.max(-1, Math.min(1, spec.pan ?? 0));

  if (matrix.hd_rumble?.availability === 'ready') {
    const hdSpec = buildSwitchHdFromPulse({
      pan,
      freqHz: spec.freqHz,
      intensity,
      durationMs,
    });
    void ctx.hid.playSwitchHdRumble(hdSpec, ctx.slotId);
    return 'hd_rumble';
  }

  if (matrix.impulse_triggers?.availability === 'ready') {
    const leftGain = Math.min(1, 1 - Math.max(0, pan));
    const rightGain = Math.min(1, 1 + Math.min(0, pan));
    const crispBias = spec.freqHz >= 120 ? 0.85 : 0.45;
    const gripBias = spec.freqHz < 120 ? 0.78 : 0.35;
    void ctx.hid.playTriggerRumble(
      intensity * leftGain * crispBias,
      intensity * rightGain * crispBias,
      durationMs,
      intensity * (spec.freqHz >= 120 ? 0.65 : 0.35),
      intensity * gripBias,
      ctx.slotId
    );
    return 'impulse_triggers';
  }

  const strong = spec.freqHz < 120 ? intensity * 0.8 : intensity * 0.3;
  const weak = spec.freqHz >= 120 ? intensity * 0.85 : intensity * 0.4;
  ctx.hid.triggerGamepadRumbleFallback(weak, strong, durationMs, ctx.slotId);
  if (matrix.dual_motor_rumble?.availability === 'ready') {
    return 'dual_rumble';
  }
  if (
    canFallbackToMobileVibrate(ctx) &&
    triggerMobileVibratePulse({
      intensity: spec.intensity,
      durationMs: spec.durationMs,
      freqHz: spec.freqHz,
    })
  ) {
    return 'mobile_vibrate';
  }
  return 'none';
}

/**
 * Routes a tactile sweep across hardware tiers:
 * 1. DualSense 4ch VCM audio sweep
 * 2. Switch Pro multi-step stereo HD Rumble sequence (interpolating pan & frequency)
 * 3. Xbox / standard dual-motor fallback
 * 4. Android browser `navigator.vibrate()` 2-pulse sweep fallback on touch devices with no physical pad
 *
 * Returns the actual hardware tier selected (`HapticRouteTier`).
 */
export function routeHapticSweep(ctx: HapticRouteContext, spec: HapticSweepSpec): HapticRouteTier {
  if (canUse4Ch(ctx)) {
    ctx.audio!.playHapticSweep(spec);
    return '4ch_vcm';
  }

  const matrix = ctx.hid.getCapabilityMatrixForSlot(ctx.slotId);
  const intensity = Math.max(0, Math.min(1, spec.intensity));
  const durationMs = Math.max(40, Math.min(2500, Math.round(spec.durationMs)));

  if (matrix.hd_rumble?.availability === 'ready') {
    const stepsCount = Math.max(2, Math.min(6, Math.round(durationMs / 55)));
    const stepDur = Math.max(30, Math.round(durationMs / stepsCount));
    const steps: Array<SwitchHdRumbleSpec & { delayMs: number }> = [];
    for (let i = 0; i < stepsCount; i++) {
      const t = stepsCount === 1 ? 0 : i / (stepsCount - 1);
      const pan = spec.fromPan + (spec.toPan - spec.fromPan) * t;
      const freqHz = spec.fromHz + (spec.toHz - spec.fromHz) * t;
      steps.push({
        ...buildSwitchHdFromPulse({ pan, freqHz, intensity, durationMs: stepDur }),
        delayMs: i * stepDur,
      });
    }
    void ctx.hid.playSwitchHdRumbleSequence(steps, ctx.slotId);
    return 'hd_rumble';
  }

  if (matrix.impulse_triggers?.availability === 'ready') {
    const midPan = (spec.fromPan + spec.toPan) * 0.5;
    const leftGain = Math.min(1, 1 - Math.max(0, midPan));
    const rightGain = Math.min(1, 1 + Math.min(0, midPan));
    void ctx.hid.playTriggerRumble(
      intensity * leftGain * 0.7,
      intensity * rightGain * 0.7,
      durationMs,
      intensity * 0.5,
      intensity * 0.6,
      ctx.slotId
    );
    return 'impulse_triggers';
  }

  ctx.hid.triggerGamepadRumbleFallback(intensity * 0.55, intensity * 0.65, durationMs, ctx.slotId);
  if (matrix.dual_motor_rumble?.availability === 'ready') {
    return 'dual_rumble';
  }
  if (
    canFallbackToMobileVibrate(ctx) &&
    triggerMobileVibrateSweep({ intensity: spec.intensity, durationMs: spec.durationMs })
  ) {
    return 'mobile_vibrate';
  }
  return 'none';
}

/**
 * Plays a named cross-brand tactile preset with optional pan & intensity scale overrides.
 * Returns the actual hardware tier selected (`HapticRouteTier`).
 */
export function routeTactilePreset(
  ctx: HapticRouteContext,
  presetId: TactilePresetId,
  opts: { pan?: number; intensity?: number } = {}
): HapticRouteTier {
  const preset = TACTILE_PRESETS[presetId];
  if (!preset) return 'none';

  const pan = Math.max(-1, Math.min(1, opts.pan ?? 0));
  const intensity = Math.max(0, Math.min(1, (opts.intensity ?? 1) * preset.intensity));

  if (canUse4Ch(ctx)) {
    ctx.audio!.playHapticPulse({
      pan,
      freqHz: preset.freqHz,
      endFreqHz: preset.endFreqHz,
      durationMs: preset.durationMs,
      intensity,
      wave: preset.wave,
    });
    return '4ch_vcm';
  }

  const matrix = ctx.hid.getCapabilityMatrixForSlot(ctx.slotId);
  if (matrix.hd_rumble?.availability === 'ready' && preset.switchHd) {
    const hdSpec = buildSwitchHdFromPulse({
      pan,
      freqHz: preset.freqHz,
      intensity,
      durationMs: preset.durationMs,
      highFreqHz: preset.switchHd.highFreqHz,
      lowFreqHz: preset.switchHd.lowFreqHz,
      highWeight: preset.switchHd.highWeight,
      lowWeight: preset.switchHd.lowWeight,
    });
    void ctx.hid.playSwitchHdRumble(hdSpec, ctx.slotId);
    return 'hd_rumble';
  }

  if (matrix.impulse_triggers?.availability === 'ready' && preset.triggerEmphasis) {
    const leftGain = Math.min(1, 1 - Math.max(0, pan));
    const rightGain = Math.min(1, 1 + Math.min(0, pan));
    const trig = intensity * preset.triggerEmphasis;
    void ctx.hid.playTriggerRumble(
      trig * leftGain,
      trig * rightGain,
      Math.max(30, preset.durationMs),
      intensity * 0.45,
      intensity * 0.55,
      ctx.slotId
    );
    return 'impulse_triggers';
  }

  return routeHapticPulse(ctx, {
    pan,
    freqHz: preset.freqHz,
    endFreqHz: preset.endFreqHz,
    durationMs: preset.durationMs,
    intensity,
    wave: preset.wave,
  });
}
