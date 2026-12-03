/**
 * Microphone level meter (`createMicLevelMeter`) for tester UIs: is the controller mic alive, and how loud?
 */
import { openMicInput, timeDomainRms, type MicInput, type MicInputOptions } from './input.js';

export type MicLevelStatus = 'idle' | 'active' | 'denied' | 'unsupported';

export interface MicLevelOptions extends MicInputOptions {
  /** Multiplier from RMS to the `0..1` level. Default `2.6` (normal speech ≈ 30–60%). */
  gain?: number;
}

export interface MicLevelState {
  status: MicLevelStatus;
  /** Current level `0..1`. */
  level: number;
  /** Highest level since `start()`. */
  peak: number;
  /** Raw time-domain RMS `0..1`. */
  rms: number;
  /** Input device label (`''` when the browser hides it). */
  deviceLabel: string;
  usingControllerMic: boolean;
}

export interface MicLevelMeter {
  /** Requests the mic (call inside a user gesture). Resolves `false` when denied/unsupported. */
  start(): Promise<boolean>;
  /** Reads the latest audio frame; call once per animation frame while active. */
  sample(): MicLevelState;
  getState(): MicLevelState;
  /** Releases the microphone. */
  stop(): void;
  dispose(): void;
}

export function createMicLevelMeter(options: MicLevelOptions = {}): MicLevelMeter {
  const gain = options.gain ?? 2.6;
  let input: MicInput | null = null;
  let buf: Uint8Array<ArrayBuffer> | null = null;
  let opSeq = 0;
  const state: MicLevelState = {
    status: 'idle',
    level: 0,
    peak: 0,
    rms: 0,
    deviceLabel: '',
    usingControllerMic: false,
  };

  const stop = () => {
    opSeq++;
    input?.close();
    input = null;
    buf = null;
    if (state.status === 'active') state.status = 'idle';
    state.level = 0;
    state.rms = 0;
  };

  return {
    async start() {
      stop();
      const mySeq = opSeq;
      const opened = await openMicInput({ fftSize: 256, smoothing: 0.65, ...options });
      if (mySeq !== opSeq) {
        if (typeof opened !== 'string') opened.close();
        return false;
      }
      if (typeof opened === 'string') {
        state.status = opened;
        return false;
      }
      input = opened;
      buf = new Uint8Array(new ArrayBuffer(opened.analyser.fftSize));
      state.status = 'active';
      state.peak = 0;
      state.deviceLabel = opened.label;
      state.usingControllerMic = opened.usingControllerMic;
      return true;
    },
    sample() {
      if (!input || !buf) return state;
      input.analyser.getByteTimeDomainData(buf);
      state.rms = timeDomainRms(buf);
      state.level = Math.min(1, state.rms * gain);
      if (state.level > state.peak) state.peak = state.level;
      return state;
    },
    getState: () => state,
    stop,
    dispose: stop,
  };
}
