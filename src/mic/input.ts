/**
 * Shared raw microphone input for `@gamepadly/sdk/mic` sensors.
 *
 * Opens the mic with browser voice processing disabled (no noise suppression / echo cancellation /
 * AGC, which would flatten breath and level readings) and prefers a connected PS5 DualSense mic.
 */

export const CONTROLLER_MIC_RE = /wireless controller|dualsense|ps5/i;

export interface MicInputOptions {
  /** Prefer a connected DualSense / Wireless Controller microphone. Default `true`. */
  preferControllerMic?: boolean;
  /** Explicit `MediaDeviceInfo.deviceId` (skips controller-mic detection). */
  deviceId?: string;
  /** `AnalyserNode.fftSize` (power of 2). Default `512`. */
  fftSize?: number;
  /** `AnalyserNode.smoothingTimeConstant`. Default `0.55`. */
  smoothing?: number;
}

export interface MicInput {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  readonly stream: MediaStream;
  /** Track label, or `''` when the browser hides it. */
  readonly label: string;
  readonly usingControllerMic: boolean;
  /** Stops tracks, disconnects nodes and closes the `AudioContext`. Idempotent. */
  close(): void;
}

export type MicInputError = 'unsupported' | 'denied';

export function isMicInputSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window !== 'undefined' &&
    Boolean(
      window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    )
  );
}

function rawConstraints(deviceId?: string): MediaStreamConstraints {
  return {
    video: false,
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  };
}

function stopStream(s: MediaStream | null): void {
  if (!s) return;
  for (const track of s.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}

async function findControllerMic(): Promise<MediaDeviceInfo | undefined> {
  if (!navigator.mediaDevices?.enumerateDevices) return undefined;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.find((d) => d.kind === 'audioinput' && CONTROLLER_MIC_RE.test(d.label || ''));
  } catch {
    return undefined;
  }
}

/**
 * Requests the microphone (call inside a user gesture) and returns an analyser-ready input.
 * Resolves to `'unsupported'` / `'denied'` instead of throwing.
 */
export async function openMicInput(options: MicInputOptions = {}): Promise<MicInput | MicInputError> {
  if (!isMicInputSupported()) return 'unsupported';
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const preferPad = !options.deviceId && options.preferControllerMic !== false;

  let stream: MediaStream | null = null;
  try {
    // Labels are visible before the prompt only if permission was granted earlier.
    const known = preferPad ? await findControllerMic() : undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia(rawConstraints(options.deviceId ?? known?.deviceId));
    } catch (err) {
      if (!known) throw err;
      // The remembered controller mic may be busy or unplugged: fall back to the default mic.
      stream = await navigator.mediaDevices.getUserMedia(rawConstraints());
    }

    // After the first grant labels become visible: lock onto the DualSense mic if it is a different device.
    if (preferPad && !CONTROLLER_MIC_RE.test(stream.getAudioTracks()[0]?.label || '')) {
      const pad = await findControllerMic();
      const currentId = stream.getAudioTracks()[0]?.getSettings?.().deviceId;
      if (pad?.deviceId && pad.deviceId !== currentId) {
        try {
          const padStream = await navigator.mediaDevices.getUserMedia(rawConstraints(pad.deviceId));
          stopStream(stream);
          stream = padStream;
        } catch {
          // keep the default mic if the controller mic cannot be opened
        }
      }
    }

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = options.fftSize ?? 512;
    analyser.smoothingTimeConstant = options.smoothing ?? 0.55;
    source.connect(analyser);

    const label = stream.getAudioTracks()[0]?.label || '';
    const activeStream = stream;
    let closed = false;
    return {
      ctx,
      analyser,
      stream: activeStream,
      label,
      usingControllerMic: CONTROLLER_MIC_RE.test(label),
      close() {
        if (closed) return;
        closed = true;
        try {
          source.disconnect();
        } catch {
          // ignore
        }
        stopStream(activeStream);
        ctx.close().catch(() => {});
      },
    };
  } catch {
    stopStream(stream);
    return 'denied';
  }
}

/** Root-mean-square level (`0..1`) of an 8-bit time-domain frame (128 = silence). */
export function timeDomainRms(buf: Uint8Array): number {
  if (buf.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / buf.length);
}
