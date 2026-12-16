import {
  NOOP_SAMPLE_HANDLE,
  type PlaySampleOptions,
  type RawPcmSample,
  type SamplePlaybackHandle,
  type SampleRoute,
  type SampleSource,
} from '../haptics/samples.js';
import type { AudioGraphEvent, AudioRoutingProvider, AudioRoutingSnapshot } from './routing.js';

export interface SampleBank {
  /**
   * Loads & caches an audio/haptic sample from a URL, encoded `ArrayBuffer` (`.ogg`/`.wav`/`.mp3`),
   * or raw float `RawPcmSample` (1ch mono, 2ch stereo, or 4ch quad `[spkL, spkR, vcmL, vcmR]`).
   * Automatically decodes for both PC speakers and DualSense 4-channel VCM contexts (even if 4ch connects later).
   */
  loadSample(id: string, source: SampleSource): Promise<boolean>;
  hasSample(id: string): boolean;
  unloadSample(id: string): void;
  /**
   * Plays a preloaded sample on PC speakers (`'pc'`), DualSense Controller Speaker (`'speaker'`),
   * DualSense L/R voice-coil haptics (`'vcm'`), or synchronized 4-channel quad (`'quad'`).
   */
  playSample(id: string, options?: PlaySampleOptions): SamplePlaybackHandle;
  /** Stops all currently playing samples in this bank. */
  stopAll(fadeOutMs?: number): void;
  /** Stops active samples, unsubscribes from audio graph events, and clears cached buffers. */
  dispose(): void;
}

interface StoredSample {
  rawEncoded?: ArrayBuffer;
  rawPcm?: RawPcmSample;
  pcCtxRef?: AudioContext | null;
  pcBuffer?: AudioBuffer | null;
  pcDecoding?: boolean;
  dsCtxRef?: AudioContext | null;
  dsBuffer?: AudioBuffer | null;
  dsDecoding?: boolean;
}

/**
 * Tree-shakable 4-channel sample-driven audio & VCM haptics bank.
 *
 * Bound to any `AudioRoutingProvider`: `ThreeLayerAudioEngine` from `@gamepadly/sdk/link`,
 * `createPcAudioRouting(ctx)` for PC-only playback, or your own audio engine.
 */
export function createSampleBank(provider: AudioRoutingProvider): SampleBank {
  const sampleStore = new Map<string, StoredSample>();
  const activeSamples = new Map<SamplePlaybackHandle, 'pc' | 'ds'>();
  let disposed = false;

  const routing = (): AudioRoutingSnapshot => provider.getAudioRouting();

  function buildAudioBufferFromPcm(ctx: AudioContext, pcm: RawPcmSample): AudioBuffer {
    const chCount = Math.max(1, Math.min(4, pcm.channels.length));
    const frameCount = Math.max(1, pcm.channels[0]?.length ?? 1);
    const buf = ctx.createBuffer(chCount, frameCount, Math.max(8000, Math.round(pcm.sampleRate)));
    for (let c = 0; c < chCount; c++) {
      const dst = buf.getChannelData(c);
      const src = pcm.channels[c] ?? pcm.channels[0];
      if (src) {
        dst.set(src.length === frameCount ? src : src.subarray(0, frameCount));
      }
    }
    return buf;
  }

  function decodeSampleForContext(id: string, target: 'pc' | 'ds'): Promise<AudioBuffer | null> {
    if (disposed) return Promise.resolve(null);
    const entry = sampleStore.get(id);
    const snap = routing();
    const ctx = target === 'pc' ? snap.pcCtx : snap.dsCtx;
    if (!entry || !ctx) return Promise.resolve(null);

    if (target === 'pc' && entry.pcCtxRef === ctx && entry.pcBuffer) {
      return Promise.resolve(entry.pcBuffer);
    }
    if (target === 'ds' && entry.dsCtxRef === ctx && entry.dsBuffer) {
      return Promise.resolve(entry.dsBuffer);
    }

    if (entry.rawPcm) {
      const buf = buildAudioBufferFromPcm(ctx, entry.rawPcm);
      if (target === 'pc') {
        entry.pcCtxRef = ctx;
        entry.pcBuffer = buf;
      } else {
        entry.dsCtxRef = ctx;
        entry.dsBuffer = buf;
      }
      return Promise.resolve(buf);
    }

    if (!entry.rawEncoded) return Promise.resolve(null);
    if ((target === 'pc' && entry.pcDecoding) || (target === 'ds' && entry.dsDecoding)) {
      return Promise.resolve(null);
    }

    if (target === 'pc') entry.pcDecoding = true;
    else entry.dsDecoding = true;

    // Clone the encoded ArrayBuffer because Web Audio `decodeAudioData` detaches its input.
    const copy = entry.rawEncoded.slice(0);
    return ctx
      .decodeAudioData(copy)
      .then((decoded) => {
        if (disposed || sampleStore.get(id) !== entry) return null;
        const latest = routing();
        if (target === 'pc' && latest.pcCtx === ctx) {
          entry.pcCtxRef = ctx;
          entry.pcBuffer = decoded;
        } else if (target === 'ds' && latest.dsCtx === ctx) {
          entry.dsCtxRef = ctx;
          entry.dsBuffer = decoded;
        }
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        if (target === 'pc') entry.pcDecoding = false;
        else entry.dsDecoding = false;
      });
  }

  function warmSamplesForContext(target: 'pc' | 'ds'): void {
    for (const id of sampleStore.keys()) {
      void decodeSampleForContext(id, target);
    }
  }

  function getSampleBufferSync(id: string, target: 'pc' | 'ds'): AudioBuffer | null {
    const entry = sampleStore.get(id);
    const snap = routing();
    const ctx = target === 'pc' ? snap.pcCtx : snap.dsCtx;
    if (!entry || !ctx) return null;

    if (target === 'pc') {
      if (entry.pcCtxRef === ctx && entry.pcBuffer) return entry.pcBuffer;
    } else {
      if (entry.dsCtxRef === ctx && entry.dsBuffer) return entry.dsBuffer;
    }

    if (entry.rawPcm) {
      const buf = buildAudioBufferFromPcm(ctx, entry.rawPcm);
      if (target === 'pc') {
        entry.pcCtxRef = ctx;
        entry.pcBuffer = buf;
      } else {
        entry.dsCtxRef = ctx;
        entry.dsBuffer = buf;
      }
      return buf;
    }

    void decodeSampleForContext(id, target);
    return null;
  }

  function stopMatching(fadeOutMs = 0, target?: 'pc' | 'ds'): void {
    for (const [h, hTarget] of Array.from(activeSamples.entries())) {
      if (target && hTarget !== target) continue;
      try {
        h.stop(fadeOutMs);
      } catch {
        // ignore
      }
      activeSamples.delete(h);
    }
  }

  function stopAll(fadeOutMs = 0): void {
    stopMatching(fadeOutMs);
  }

  const unsubGraph =
    typeof provider.onAudioGraphChange === 'function'
      ? provider.onAudioGraphChange((ev: AudioGraphEvent) => {
          if (disposed) return;
          if (ev === 'pc_ready') {
            warmSamplesForContext('pc');
          } else if (ev === 'ds_ready') {
            warmSamplesForContext('ds');
          } else if (ev === 'ds_teardown') {
            stopMatching(0, 'ds');
            for (const entry of sampleStore.values()) {
              entry.dsCtxRef = null;
              entry.dsBuffer = null;
              entry.dsDecoding = false;
            }
          }
        })
      : () => {};

  return {
    async loadSample(id: string, source: SampleSource): Promise<boolean> {
      if (disposed || !id) return false;
      try {
        if (typeof source === 'string') {
          const res = await fetch(source);
          if (!res.ok || disposed) return false;
          const raw = await res.arrayBuffer();
          if (disposed) return false;
          sampleStore.set(id, { rawEncoded: raw });
        } else if (source instanceof ArrayBuffer) {
          sampleStore.set(id, { rawEncoded: source.slice(0) });
        } else if (source && Array.isArray(source.channels) && source.channels.length > 0) {
          sampleStore.set(id, {
            rawPcm: {
              sampleRate: source.sampleRate,
              channels: source.channels.map((ch) => new Float32Array(ch)),
            },
          });
        } else {
          return false;
        }

        const snap = routing();
        const tasks: Array<Promise<AudioBuffer | null>> = [];
        if (snap.pcCtx) tasks.push(decodeSampleForContext(id, 'pc'));
        if (snap.dsCtx) tasks.push(decodeSampleForContext(id, 'ds'));
        if (tasks.length > 0) await Promise.all(tasks);
        return true;
      } catch {
        return false;
      }
    },

    hasSample(id: string): boolean {
      return sampleStore.has(id);
    },

    unloadSample(id: string): void {
      sampleStore.delete(id);
    },

    playSample(id: string, options: PlaySampleOptions = {}): SamplePlaybackHandle {
      if (disposed) return NOOP_SAMPLE_HANDLE;
      const route: SampleRoute = options.route ?? 'pc';
      const initPan = Math.max(-1, Math.min(1, options.pan ?? 0));
      const initGain = Math.max(0.001, Math.min(1.5, options.gain ?? 0.85));
      const initRate = Math.max(0.25, Math.min(4.0, options.playbackRate ?? 1.0));
      const loop = Boolean(options.loop);
      const delaySec = Math.max(0, (options.delayMs ?? 0) / 1000);

      const snap = routing();
      const dsReady4Ch = Boolean(snap.dsCtx && snap.dsChGains.length >= 4);
      const dsReady2Ch = Boolean(snap.dsCtx && snap.dsChGains.length >= 2);

      let target: 'pc' | 'ds' = 'pc';
      let effectiveRoute: SampleRoute = route;
      let gainScale = 1.0;

      if (route === 'vcm') {
        if (!dsReady4Ch) return NOOP_SAMPLE_HANDLE;
        target = 'ds';
      } else if (route === 'speaker') {
        if (dsReady2Ch) {
          target = 'ds';
        } else if (snap.pcCtx && snap.pcMasterGain) {
          target = 'pc';
          effectiveRoute = 'pc';
          gainScale = 0.45;
        } else {
          return NOOP_SAMPLE_HANDLE;
        }
      } else if (route === 'quad') {
        if (dsReady4Ch) {
          target = 'ds';
        } else if (snap.pcCtx && snap.pcMasterGain) {
          target = 'pc';
          effectiveRoute = 'pc';
          gainScale = 0.5;
        } else {
          return NOOP_SAMPLE_HANDLE;
        }
      } else {
        if (!snap.pcCtx || !snap.pcMasterGain) return NOOP_SAMPLE_HANDLE;
        target = 'pc';
      }

      const ctx = target === 'pc' ? snap.pcCtx! : snap.dsCtx!;
      // Prevent one-shot PC SFX from piling up at frozen currentTime while AudioContext is suspended/interrupted
      // (eager sample decoding on 'pc_ready' still runs normally).
      if (target === 'pc' && !loop && ctx.state && ctx.state !== 'running') {
        return NOOP_SAMPLE_HANDLE;
      }
      const buffer = getSampleBufferSync(id, target);
      if (!buffer) return NOOP_SAMPLE_HANDLE;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      src.playbackRate.value = initRate;

      const masterGain = ctx.createGain();
      masterGain.gain.value = initGain * gainScale;

      let pcPanner: StereoPannerNode | null = null;
      let vcmGainL: GainNode | null = null;
      let vcmGainR: GainNode | null = null;
      const cleanupNodes: AudioNode[] = [src, masterGain];

      if (effectiveRoute === 'pc') {
        pcPanner = ctx.createStereoPanner();
        pcPanner.pan.value = initPan;
        src.connect(masterGain);
        if (buffer.numberOfChannels >= 4) {
          // Isolate speaker channels (ch0/ch1) so ch2/ch3 VCM waveforms never downmix into audible speakers.
          const splitter = ctx.createChannelSplitter(4);
          masterGain.connect(splitter);
          if (typeof ctx.createChannelMerger === 'function') {
            const merger = ctx.createChannelMerger(2);
            splitter.connect(merger, 0, 0);
            splitter.connect(merger, 1, 1);
            merger.connect(pcPanner);
            cleanupNodes.push(splitter, merger);
          } else {
            const spkMono = ctx.createGain();
            spkMono.gain.value = 0.5;
            splitter.connect(spkMono, 0);
            splitter.connect(spkMono, 1);
            spkMono.connect(pcPanner);
            cleanupNodes.push(splitter, spkMono);
          }
        } else {
          masterGain.connect(pcPanner);
        }
        pcPanner.connect(snap.pcMasterGain!);
        cleanupNodes.push(pcPanner);
      } else if (effectiveRoute === 'speaker') {
        src.connect(masterGain);
        if (buffer.numberOfChannels >= 4) {
          // DualSense speaker is mono (Ch0+Ch1 equal): downmix only speaker pair ch0/ch1, never ch2/ch3 VCM.
          const splitter = ctx.createChannelSplitter(4);
          const spkMono = ctx.createGain();
          spkMono.gain.value = 0.5;
          masterGain.connect(splitter);
          splitter.connect(spkMono, 0);
          splitter.connect(spkMono, 1);
          spkMono.connect(snap.dsChGains[0]);
          spkMono.connect(snap.dsChGains[1]);
          cleanupNodes.push(splitter, spkMono);
        } else {
          masterGain.connect(snap.dsChGains[0]);
          masterGain.connect(snap.dsChGains[1]);
        }
      } else if (effectiveRoute === 'vcm') {
        vcmGainL = ctx.createGain();
        vcmGainR = ctx.createGain();
        if (buffer.numberOfChannels >= 4) {
          // Route only ch2/ch3 VCM channels to the left/right voice coils, never ch0/ch1 speaker audio.
          const splitter = ctx.createChannelSplitter(4);
          vcmGainL.gain.value = Math.cos(((initPan + 1) * Math.PI) / 4) * Math.SQRT2;
          vcmGainR.gain.value = Math.sin(((initPan + 1) * Math.PI) / 4) * Math.SQRT2;
          src.connect(masterGain);
          masterGain.connect(splitter);
          splitter.connect(vcmGainL, 2);
          splitter.connect(vcmGainR, 3);
          vcmGainL.connect(snap.dsChGains[2]);
          vcmGainR.connect(snap.dsChGains[3]);
          cleanupNodes.push(splitter, vcmGainL, vcmGainR);
        } else {
          vcmGainL.gain.value = Math.cos(((initPan + 1) * Math.PI) / 4);
          vcmGainR.gain.value = Math.sin(((initPan + 1) * Math.PI) / 4);
          src.connect(masterGain);
          masterGain.connect(vcmGainL);
          masterGain.connect(vcmGainR);
          vcmGainL.connect(snap.dsChGains[2]);
          vcmGainR.connect(snap.dsChGains[3]);
          cleanupNodes.push(vcmGainL, vcmGainR);
        }
      } else {
        if (buffer.numberOfChannels >= 4) {
          const splitter = ctx.createChannelSplitter(4);
          // The DualSense speaker is mono: Ch0/Ch1 must carry identical signal (mono-safe),
          // so the sample's speaker pair is down-mixed `(L + R) / 2` and fed to both channels.
          const spkMono = ctx.createGain();
          spkMono.gain.value = 0.5;
          vcmGainL = ctx.createGain();
          vcmGainR = ctx.createGain();
          vcmGainL.gain.value = Math.cos(((initPan + 1) * Math.PI) / 4) * Math.SQRT2;
          vcmGainR.gain.value = Math.sin(((initPan + 1) * Math.PI) / 4) * Math.SQRT2;
          src.connect(masterGain);
          masterGain.connect(splitter);
          splitter.connect(spkMono, 0);
          splitter.connect(spkMono, 1);
          spkMono.connect(snap.dsChGains[0]);
          spkMono.connect(snap.dsChGains[1]);
          splitter.connect(vcmGainL, 2);
          splitter.connect(vcmGainR, 3);
          vcmGainL.connect(snap.dsChGains[2]);
          vcmGainR.connect(snap.dsChGains[3]);
          cleanupNodes.push(splitter, spkMono, vcmGainL, vcmGainR);
        } else {
          const spkAtt = ctx.createGain();
          spkAtt.gain.value = 0.35;
          vcmGainL = ctx.createGain();
          vcmGainR = ctx.createGain();
          vcmGainL.gain.value = Math.cos(((initPan + 1) * Math.PI) / 4);
          vcmGainR.gain.value = Math.sin(((initPan + 1) * Math.PI) / 4);
          src.connect(masterGain);
          masterGain.connect(spkAtt);
          spkAtt.connect(snap.dsChGains[0]);
          spkAtt.connect(snap.dsChGains[1]);
          masterGain.connect(vcmGainL);
          masterGain.connect(vcmGainR);
          vcmGainL.connect(snap.dsChGains[2]);
          vcmGainR.connect(snap.dsChGains[3]);
          cleanupNodes.push(spkAtt, vcmGainL, vcmGainR);
        }
      }

      let isActive = true;
      const disposeNodes = () => {
        if (!isActive) return;
        isActive = false;
        activeSamples.delete(handle);
        for (const n of cleanupNodes) {
          try {
            n.disconnect();
          } catch {
            // ignore
          }
        }
      };

      const handle: SamplePlaybackHandle = {
        get active() {
          return isActive;
        },
        update: ({ pan, gain, playbackRate } = {}) => {
          if (!isActive) return;
          const now = ctx.currentTime;
          if (gain !== undefined) {
            const g = Math.max(0.0001, Math.min(1.5, gain)) * gainScale;
            masterGain.gain.setTargetAtTime(g, now, 0.02);
          }
          if (playbackRate !== undefined) {
            const r = Math.max(0.25, Math.min(4.0, playbackRate));
            src.playbackRate.setTargetAtTime(r, now, 0.025);
          }
          if (pan !== undefined) {
            const p = Math.max(-1, Math.min(1, pan));
            if (pcPanner) {
              pcPanner.pan.setTargetAtTime(p, now, 0.02);
            }
            if (vcmGainL && vcmGainR) {
              const mult =
                (effectiveRoute === 'quad' || effectiveRoute === 'vcm') && buffer.numberOfChannels >= 4
                  ? Math.SQRT2
                  : 1;
              vcmGainL.gain.setTargetAtTime(Math.cos(((p + 1) * Math.PI) / 4) * mult, now, 0.02);
              vcmGainR.gain.setTargetAtTime(Math.sin(((p + 1) * Math.PI) / 4) * mult, now, 0.02);
            }
          }
        },
        stop: (fadeOutMs = 0) => {
          if (!isActive) return;
          const now = ctx.currentTime;
          if (fadeOutMs > 4) {
            const fadeSec = Math.min(2, fadeOutMs / 1000);
            try {
              masterGain.gain.cancelScheduledValues(now);
              masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
              masterGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
              src.stop(now + fadeSec + 0.015);
            } catch {
              disposeNodes();
            }
          } else {
            try {
              src.stop();
            } catch {
              // ignore
            }
            disposeNodes();
          }
        },
      };

      src.onended = () => {
        disposeNodes();
      };

      activeSamples.set(handle, target);
      src.start(ctx.currentTime + delaySec);
      return handle;
    },

    stopAll,

    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubGraph();
      stopAll(0);
      sampleStore.clear();
    },
  };
}
