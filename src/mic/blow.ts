/**
 * Microphone Blow Sensor (`createMicBlowSensor`)
 *
 * Detects blowing into a PS5 DualSense built-in microphone (or any fallback microphone)
 * for Astro-style windmills, dandelions, and breath-powered mechanics.
 *
 * Key design detail: disables browser `noiseSuppression`, `echoCancellation`, and
 * `autoGainControl` because standard voice filters actively suppress broadband wind/breath.
 */
import { openMicInput, type MicInput } from './input.js';

export type MicBlowStatus = 'idle' | 'active' | 'denied' | 'unsupported';

export interface MicBlowOptions {
  /**
   * Prefer a connected DualSense / Wireless Controller microphone when available.
   * Falls back cleanly to the system default microphone if unavailable. Default `true`.
   */
  preferControllerMic?: boolean;
  /** Optional explicit `MediaDeviceInfo.deviceId` override. */
  deviceId?: string;
  /** Minimum RMS floor (`0..1`) before breath energy registers. Default `0.035`. */
  rmsThreshold?: number;
  /** Minimum broadband spectral flatness (`0..1`) separating breath noise from tonal voice/humming. Default `0.28`. */
  flatnessThreshold?: number;
  /** Output intensity threshold (`0..1`) above which `blowing` becomes true. Default `0.22`. */
  blowingThreshold?: number;
  /** Smoothing factor (`0..1`) for rising/falling `intensity`. Default `0.28`. */
  smoothing?: number;
  /** FFT size for `AnalyserNode` (power of 2, 256..2048). Default `512`. */
  fftSize?: number;
}

export interface MicBlowState {
  status: MicBlowStatus;
  /** Smoothed breath intensity (`0..1`) ready to drive windmills, sails, or particles. */
  intensity: number;
  /** True while `intensity >= blowingThreshold`. */
  blowing: boolean;
  /** Continuous milliseconds that `blowing` has been true. */
  sustainedMs: number;
  /** Peak intensity observed during the current active session (`0..1`). */
  peakIntensity: number;
  /** Raw broadband time-domain RMS level (`0..1`). */
  rms: number;
  /** Spectral flatness (`0..1`, higher = broadband wind/breath, lower = tonal speech/whistle). */
  flatness: number;
  /** Active input device label (when exposed by browser). */
  deviceLabel: string;
  /** True when the active input device matches a PS5 DualSense / Wireless Controller mic. */
  usingControllerMic: boolean;
}

export interface MicBlowSensor {
  /**
   * Requests microphone permission and begins live blow analysis.
   * Must be invoked inside a user gesture (click / button press).
   */
  start(): Promise<boolean>;
  /** Stops all microphone tracks and releases the AudioContext cleanly. */
  stop(): void;
  /** Polls the latest FFT & time-domain frame and returns updated `MicBlowState`. */
  sample(nowMs?: number): MicBlowState;
  /** Returns the latest `MicBlowState` without reading new audio buffers. */
  getState(): MicBlowState;
  /** Alias for `stop()`, matching `Disposables` and hub cleanup conventions. */
  dispose(): void;
}

export interface BlowSpectrumMetrics {
  rms: number;
  flatness: number;
  rawIntensity: number;
}


function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure spectral classifier separating broadband wind/breath (80–1600 Hz flat noise)
 * from narrowband tonal speech/whistling and silence. Exported for deterministic testing.
 */
export function analyzeBlowSpectrum(
  freqBins: Uint8Array,
  timeDomain: Uint8Array,
  sampleRate: number,
  fftSize: number,
  opts: { rmsThreshold?: number; flatnessThreshold?: number } = {}
): BlowSpectrumMetrics {
  const rmsThreshold = opts.rmsThreshold ?? 0.035;
  const flatnessThreshold = opts.flatnessThreshold ?? 0.28;

  // 1. Compute normalized RMS from unsigned 8-bit centered time-domain samples (128 = 0)
  let sumSq = 0;
  for (let i = 0; i < timeDomain.length; i++) {
    const s = (timeDomain[i] - 128) / 128;
    sumSq += s * s;
  }
  const rms = timeDomain.length > 0 ? Math.sqrt(sumSq / timeDomain.length) : 0;

  // 2. Measure broadband spectral flatness in the 80 Hz .. 1600 Hz wind-noise band
  const binHz = sampleRate / Math.max(1, fftSize);
  const startBin = Math.max(1, Math.floor(80 / binHz));
  const endBin = Math.min(freqBins.length - 1, Math.ceil(1600 / binHz));
  const count = Math.max(1, endBin - startBin + 1);

  let arithSum = 0;
  let logSum = 0;
  let activeBins = 0;

  for (let i = startBin; i <= endBin; i++) {
    const mag = Math.max(1e-4, freqBins[i] / 255);
    arithSum += mag;
    logSum += Math.log(mag);
    if (freqBins[i] > 18) activeBins++;
  }

  const arithMean = arithSum / count;
  const geomMean = Math.exp(logSum / count);
  const flatness = arithMean > 1e-4 ? clamp(geomMean / arithMean, 0, 1) : 0;
  const bandFill = activeBins / count;

  if (rms < rmsThreshold) {
    return { rms, flatness, rawIntensity: 0 };
  }

  const levelNorm = clamp((rms - rmsThreshold) / Math.max(0.05, 0.28 - rmsThreshold), 0, 1);
  // Broadband breath has high spectral flatness & wide band fill; pure sine tones score near 0
  const flatnessFactor = clamp(
    (flatness - flatnessThreshold * 0.65) / Math.max(0.15, 0.78 - flatnessThreshold * 0.65),
    0,
    1
  );
  const fillFactor = clamp(bandFill / 0.45, 0, 1);
  const rawIntensity = clamp(levelNorm * (0.25 + 0.75 * flatnessFactor * fillFactor), 0, 1);

  return { rms, flatness, rawIntensity };
}

/**
 * Creates a zero-dependency microphone blow sensor tuned for PS5 DualSense & desktop microphones.
 */
export function createMicBlowSensor(options: MicBlowOptions = {}): MicBlowSensor {
  const rmsThreshold = clamp(options.rmsThreshold ?? 0.035, 0.005, 0.5);
  const flatnessThreshold = clamp(options.flatnessThreshold ?? 0.28, 0.05, 0.9);
  const blowingThreshold = clamp(options.blowingThreshold ?? 0.22, 0.05, 0.95);
  const smoothing = clamp(options.smoothing ?? 0.28, 0.05, 1);
  const fftSize = options.fftSize ?? 512;

  let input: MicInput | null = null;
  let analyser: AnalyserNode | null = null;
  let freqBuf: Uint8Array<ArrayBuffer> | null = null;
  let timeBuf: Uint8Array<ArrayBuffer> | null = null;
  let blowingSinceMs = 0;
  let opSeq = 0;

  const state: MicBlowState = {
    status: 'idle',
    intensity: 0,
    blowing: false,
    sustainedMs: 0,
    peakIntensity: 0,
    rms: 0,
    flatness: 0,
    deviceLabel: '',
    usingControllerMic: false,
  };

  function stop(): void {
    opSeq++;
    input?.close();
    input = null;
    analyser = null;
    freqBuf = null;
    timeBuf = null;
    blowingSinceMs = 0;
    state.status = state.status === 'denied' || state.status === 'unsupported' ? state.status : 'idle';
    state.intensity = 0;
    state.blowing = false;
    state.sustainedMs = 0;
    state.rms = 0;
    state.flatness = 0;
    state.deviceLabel = '';
    state.usingControllerMic = false;
  }

  return {
    async start(): Promise<boolean> {
      stop();
      const mySeq = opSeq;
      state.peakIntensity = 0;
      const opened = await openMicInput({
        preferControllerMic: options.preferControllerMic,
        deviceId: options.deviceId,
        fftSize,
        smoothing: 0.55,
      });
      if (mySeq !== opSeq) {
        if (typeof opened !== 'string') opened.close();
        return false;
      }
      if (typeof opened === 'string') {
        state.status = opened;
        return false;
      }
      input = opened;
      analyser = opened.analyser;
      freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      state.status = 'active';
      state.deviceLabel = opened.label || 'Microphone';
      state.usingControllerMic = opened.usingControllerMic;
      return true;
    },

    stop,

    sample(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()): MicBlowState {
      if (state.status !== 'active' || !input || !analyser || !freqBuf || !timeBuf) {
        return state;
      }
      analyser.getByteFrequencyData(freqBuf);
      analyser.getByteTimeDomainData(timeBuf);

      const metrics = analyzeBlowSpectrum(freqBuf, timeBuf, input.ctx.sampleRate, analyser.fftSize, {
        rmsThreshold,
        flatnessThreshold,
      });

      const target = metrics.rawIntensity;
      state.intensity = state.intensity + (target - state.intensity) * smoothing;
      if (state.intensity < 0.005) state.intensity = 0;
      if (state.intensity > state.peakIntensity) state.peakIntensity = state.intensity;
      state.rms = metrics.rms;
      state.flatness = metrics.flatness;

      const isBlowing = state.intensity >= blowingThreshold;
      if (isBlowing) {
        if (!state.blowing) blowingSinceMs = nowMs;
        state.sustainedMs = Math.max(0, nowMs - blowingSinceMs);
      } else {
        blowingSinceMs = 0;
        state.sustainedMs = 0;
      }
      state.blowing = isBlowing;
      return state;
    },

    getState(): MicBlowState {
      return state;
    },

    dispose(): void {
      stop();
    },
  };
}
