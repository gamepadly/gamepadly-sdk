/**
 * Minimal audio-graph contract shared by `@gamepadly/sdk/audio` consumers.
 *
 * Anything that can hand out an `AudioContext` plus its output nodes can drive the sample bank:
 * the optional `ThreeLayerAudioEngine` from `@gamepadly/sdk/link`, `createPcAudioRouting()` below,
 * or your own engine. Nothing in this module depends on Gamepadly Link.
 */

export type AudioGraphEvent = 'pc_ready' | 'ds_ready' | 'ds_teardown';

export interface AudioRoutingSnapshot {
  /** PC speakers / headphones context (`null` until audio is unlocked by a user gesture). */
  pcCtx: AudioContext | null;
  /** Stereo bus on `pcCtx` that PC-routed samples connect into. */
  pcMasterGain: AudioNode | null;
  /** DualSense 4-channel context (`null` when no controller audio device is bound). */
  dsCtx: AudioContext | null;
  /**
   * Per-channel input nodes on `dsCtx`: `[0]`/`[1]` controller speaker (mono-safe pair),
   * `[2]`/`[3]` left/right voice-coil actuators. Empty when unbound.
   */
  dsChGains: ReadonlyArray<AudioNode>;
}

export interface AudioRoutingProvider {
  /** Returns the current output contexts & nodes. Called on every load/play, so keep it cheap. */
  getAudioRouting(): AudioRoutingSnapshot;
  /** Optional lifecycle feed so cached buffers can be warmed (`*_ready`) or dropped (`ds_teardown`). */
  onAudioGraphChange?(listener: (event: AudioGraphEvent) => void): () => void;
}

export interface PcAudioRouting extends AudioRoutingProvider {
  /** Stereo master bus that samples feed into (already connected to `destination`). */
  readonly output: GainNode;
  /** Disconnects the master bus. Does not close the `AudioContext` you passed in. */
  dispose(): void;
}

/**
 * Wraps a plain `AudioContext` as an `AudioRoutingProvider` for PC-only sample playback
 * (no DualSense 4-channel device). `'speaker'` / `'quad'` samples fall back to this bus;
 * `'vcm'` samples are skipped (the hub's cross-brand fallback haptics still fire).
 */
export function createPcAudioRouting(
  ctx: AudioContext,
  destination: AudioNode = ctx.destination
): PcAudioRouting {
  const output = ctx.createGain();
  output.connect(destination);
  let disposed = false;
  return {
    output,
    getAudioRouting: () => ({
      pcCtx: disposed ? null : ctx,
      pcMasterGain: disposed ? null : output,
      dsCtx: null,
      dsChGains: [],
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        output.disconnect();
      } catch {
        // ignore
      }
    },
  };
}
