import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSampleBank } from '../audio/index.js';
import {
  CompanionRequestError,
  ThreeLayerAudioEngine,
  connectDualSenseViaBrowser,
  connectDualSenseViaCompanion,
} from '../link/index.js';

const BIND = { ok: true } as unknown as Awaited<ReturnType<ThreeLayerAudioEngine['connectDualSenseCompanion']>>;

function fakeEngine(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    initPcOutput: vi.fn(async () => ({})),
    probeCompanion: vi.fn(async () => ({ online: true, version: '1.0.0' })),
    listCompanionDevices: vi.fn(async () => [
      { id: 'spk', name: 'Speakers', channels: 2, isDualSense: false },
      { id: 'ds2', name: 'DualSense (2ch)', channels: 2, isDualSense: true },
      { id: 'ds4', name: 'DualSense', channels: 4, isDualSense: true },
    ]),
    connectDualSenseCompanion: vi.fn(async () => BIND),
    unlockBrowserDeviceLabels: vi.fn(async () => true),
    listBrowserOutputDevices: vi.fn(async () => [
      { deviceId: 'default', label: 'Default - DualSense', isLikelyDualSense: true },
      { deviceId: 'abc', label: 'DualSense Wireless Controller', isLikelyDualSense: true },
    ]),
    connectDualSenseBrowserSink: vi.fn(async () => BIND),
    ...overrides,
  } as unknown as ThreeLayerAudioEngine;
}

describe('@gamepadly/sdk/link connect helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('binds the 4-channel DualSense endpoint through Link', async () => {
    const audio = fakeEngine();
    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false });
    expect(res.ok).toBe(true);
    expect(audio.connectDualSenseCompanion).toHaveBeenCalledWith('ds4', 'DualSense');
    expect(res.devices).toHaveLength(3);
  });

  it('reports link_not_running without launching when autoLaunch is off', async () => {
    const audio = fakeEngine({ probeCompanion: vi.fn(async () => ({ online: false })) });
    const onLaunchingChange = vi.fn();
    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false, onLaunchingChange });
    expect(res).toMatchObject({ ok: false, error: 'link_not_running' });
    expect(onLaunchingChange).not.toHaveBeenCalled();
    expect(audio.connectDualSenseCompanion).not.toHaveBeenCalled();
  });

  it('never throws: engine errors become error "failed"', async () => {
    const audio = fakeEngine({
      connectDualSenseCompanion: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false });
    expect(res).toMatchObject({ ok: false, error: 'failed', message: 'boom' });
  });

  it('browser sink: skips the "default" alias and picks the real DualSense output', async () => {
    vi.spyOn(ThreeLayerAudioEngine, 'checkBrowserCapabilities').mockReturnValue({
      hasWebAudio: true,
      hasSetSinkId: true,
      hasAudioWorklet: true,
      isSecureContext: true,
    });
    const audio = fakeEngine();
    const res = await connectDualSenseViaBrowser(audio);
    expect(res.ok).toBe(true);
    expect(audio.connectDualSenseBrowserSink).toHaveBeenCalledWith('abc', 'DualSense Wireless Controller');
  });

  it('browser sink: reports no_set_sink_id and dualsense_audio_not_found', async () => {
    const caps = vi.spyOn(ThreeLayerAudioEngine, 'checkBrowserCapabilities');
    caps.mockReturnValue({ hasWebAudio: true, hasSetSinkId: false, hasAudioWorklet: true, isSecureContext: true });
    expect(await connectDualSenseViaBrowser(fakeEngine())).toEqual({ ok: false, error: 'no_set_sink_id' });

    caps.mockReturnValue({ hasWebAudio: true, hasSetSinkId: true, hasAudioWorklet: true, isSecureContext: true });
    const audio = fakeEngine({ listBrowserOutputDevices: vi.fn(async () => []) });
    expect(await connectDualSenseViaBrowser(audio)).toEqual({ ok: false, error: 'dualsense_audio_not_found' });
  });

  it('ThreeLayerAudioEngine uses balanced speaker gain, parses syncSystemVolume, and keeps mute across setGains()', async () => {
    const engine = new ThreeLayerAudioEngine();
    expect(engine.dsSpeakerGainValue).toBe(0.65);
    expect(engine.dsHapticGainValue).toBe(0.95);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          ok: true,
          version: '0.3.3',
          protocolVersion: 1,
          platform: 'win32',
          syncSystemVolume: true,
        }),
      }))
    );
    const health = await engine.probeCompanion(200);
    expect(health).toEqual({
      online: true,
      version: '0.3.3',
      protocolVersion: 1,
      platform: 'win32',
      syncSystemVolume: true,
    });

    const mkGain = () => ({ gain: { value: 1, setTargetAtTime: vi.fn() } });
    const spkL = mkGain();
    const spkR = mkGain();
    const vcmL = mkGain();
    const vcmR = mkGain();
    const pcMaster = mkGain();
    const fakeCtx = { currentTime: 1.5 };
    Object.assign(engine as unknown as Record<string, unknown>, {
      pcCtx: fakeCtx,
      pcMasterGain: pcMaster,
      dsCtx: fakeCtx,
      dsChGains: [spkL, spkR, vcmL, vcmR],
    });

    engine.setAudioMuted(true);
    spkL.gain.setTargetAtTime.mockClear();
    spkR.gain.setTargetAtTime.mockClear();
    pcMaster.gain.setTargetAtTime.mockClear();

    engine.setGains({ pc: 0.9, dsSpeaker: 0.8, dsHaptic: 0.9 });
    expect(pcMaster.gain.setTargetAtTime).toHaveBeenCalledWith(0, 1.5, 0.02);
    expect(spkL.gain.setTargetAtTime).toHaveBeenCalledWith(0, 1.5, 0.02);
    expect(spkR.gain.setTargetAtTime).toHaveBeenCalledWith(0, 1.5, 0.02);
    expect(vcmL.gain.setTargetAtTime).toHaveBeenCalledWith(0.9, 1.5, 0.02);
    expect(vcmR.gain.setTargetAtTime).toHaveBeenCalledWith(0.9, 1.5, 0.02);
  });

  it('protocol/v1.1: acquires session BEFORE listing devices, passes token, and reuses token on connect', async () => {
    const callOrder: string[] = [];
    const audio = fakeEngine({
      probeCompanion: vi.fn(async () => ({
        online: true,
        version: '0.4.0',
        protocolVersion: 1.1,
        originAuthorized: false,
      })),
      acquireCompanionSession: vi.fn(async () => {
        callOrder.push('session');
        return 'tok_123';
      }),
      listCompanionDevices: vi.fn(async (token?: string) => {
        callOrder.push(`devices:${token}`);
        return [{ id: 'ds4', name: 'DualSense', channels: 4, isDualSense: true }];
      }),
      connectDualSenseCompanion: vi.fn(async () => {
        callOrder.push('connect');
        return BIND;
      }),
    });

    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false, minProtocolVersion: 1.1 });
    expect(res.ok).toBe(true);
    expect(callOrder).toEqual(['session', 'devices:tok_123', 'connect']);
    expect(audio.connectDualSenseCompanion).toHaveBeenCalledWith('ds4', 'DualSense', { reuseSessionToken: true });
  });

  it('protocol/v1.1: maps user_denied (with retryAfterSec), consent_timeout, consent_busy, origin_not_allowed, link_outdated and dualsense_audio_not_found', async () => {
    // 1. link_outdated
    const outdated = fakeEngine({
      probeCompanion: vi.fn(async () => ({ online: true, version: '0.3.3', protocolVersion: 1 })),
    });
    expect(
      await connectDualSenseViaCompanion(outdated, { autoLaunch: false, minProtocolVersion: 1.1 })
    ).toMatchObject({ ok: false, error: 'link_outdated' });

    // 2. user_denied + retryAfterSec
    const denied = fakeEngine({
      acquireCompanionSession: vi.fn(async () => {
        throw new CompanionRequestError('user_denied', 'User denied access', { httpStatus: 403, retryAfterSec: 60 });
      }),
    });
    expect(await connectDualSenseViaCompanion(denied, { autoLaunch: false })).toMatchObject({
      ok: false,
      error: 'user_denied',
      retryAfterSec: 60,
    });

    // 3. consent_timeout
    const timedOut = fakeEngine({
      acquireCompanionSession: vi.fn(async () => {
        throw new CompanionRequestError('consent_timeout', 'Timed out', { httpStatus: 403, retryAfterSec: 20 });
      }),
    });
    expect(await connectDualSenseViaCompanion(timedOut, { autoLaunch: false })).toMatchObject({
      ok: false,
      error: 'consent_timeout',
      retryAfterSec: 20,
    });

    // 4. consent_busy
    const busy = fakeEngine({
      acquireCompanionSession: vi.fn(async () => {
        throw new CompanionRequestError('consent_busy', 'Prompt open', { httpStatus: 409 });
      }),
    });
    expect(await connectDualSenseViaCompanion(busy, { autoLaunch: false })).toMatchObject({
      ok: false,
      error: 'consent_busy',
    });

    // 5. origin_not_allowed
    const notAllowed = fakeEngine({
      acquireCompanionSession: vi.fn(async () => {
        throw new CompanionRequestError('origin_not_allowed', 'Headless', { httpStatus: 403 });
      }),
    });
    expect(await connectDualSenseViaCompanion(notAllowed, { autoLaunch: false })).toMatchObject({
      ok: false,
      error: 'origin_not_allowed',
    });

    // 6. dualsense_audio_not_found when Link returns non-DualSense endpoints only
    const noDs = fakeEngine({
      acquireCompanionSession: vi.fn(async () => 'tok_ok'),
      listCompanionDevices: vi.fn(async () => [{ id: 'spk', name: 'PC Speakers', channels: 2, isDualSense: false }]),
    });
    expect(await connectDualSenseViaCompanion(noDs, { autoLaunch: false })).toMatchObject({
      ok: false,
      error: 'dualsense_audio_not_found',
    });
  });

  it('ThreeLayerAudioEngine parses v1.1 health originAuthorized, sends X-Gamepadly-Token on /api/devices, and throws CompanionRequestError on 403', async () => {
    const engine = new ThreeLayerAudioEngine();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          version: '0.4.0',
          protocolVersion: 1.1,
          platform: 'win32',
          originAuthorized: false,
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({
          ok: false,
          code: 'user_denied',
          error: 'User denied access for this origin.',
          retryAfterSec: 60,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, token: 'abc123', protocolVersion: 1.1, grant: 'once' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ devices: [{ id: 'ds4', name: 'DualSense', channels: 4, isDualSense: true }] }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const health = await engine.probeCompanion(200);
    expect(health).toEqual({
      online: true,
      version: '0.4.0',
      protocolVersion: 1.1,
      platform: 'win32',
      originAuthorized: false,
      syncSystemVolume: undefined,
    });

    await expect(engine.acquireCompanionSession()).rejects.toMatchObject({
      name: 'CompanionRequestError',
      code: 'user_denied',
      httpStatus: 403,
      retryAfterSec: 60,
    });

    const tok = await engine.acquireCompanionSession();
    expect(tok).toBe('abc123');

    const devs = await engine.listCompanionDevices();
    expect(devs).toHaveLength(1);
    const devicesCallInit = fetchMock.mock.calls[3]?.[1] as { headers?: Record<string, string> };
    expect(devicesCallInit.headers?.['X-Gamepadly-Token']).toBe('abc123');
  });

  it('loads inline Blob URL AudioWorklet by default (revoking after load) and honors explicit workletUrl override', async () => {
    const addModule = vi.fn(async () => {});
    const fakeCtx = { audioWorklet: { addModule } } as unknown as AudioContext;
    const createObjectURL = vi.fn(() => 'blob:mock-worklet');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const defaultEngine = new ThreeLayerAudioEngine();
    await (defaultEngine as unknown as { loadCaptureWorkletModule(c: AudioContext): Promise<void> }).loadCaptureWorkletModule(fakeCtx);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(addModule).toHaveBeenCalledWith('blob:mock-worklet');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-worklet');

    addModule.mockClear();
    createObjectURL.mockClear();
    const customEngine = new ThreeLayerAudioEngine({ workletUrl: '/custom-csp/worklet.js' });
    await (customEngine as unknown as { loadCaptureWorkletModule(c: AudioContext): Promise<void> }).loadCaptureWorkletModule(fakeCtx);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(addModule).toHaveBeenCalledWith('/custom-csp/worklet.js');
  });

  it('completes all 3 companion WebSocket reconnect attempts and settles cleanly to disconnected', async () => {
    vi.useFakeTimers();
    try {
      const engine = new ThreeLayerAudioEngine();
      const states: Array<{ state: string; msg?: string }> = [];
      engine.onCompanionStreamState((state, msg) => states.push({ state, msg }));

      const openSpy = vi
        .spyOn(
          engine as unknown as { openCompanionWebSocket(id: string): Promise<{ ws: WebSocket; ready: unknown }> },
          'openCompanionWebSocket'
        )
        .mockRejectedValue(new Error('offline'));

      const fakeWs = { close: vi.fn(), onclose: null as ((ev: CloseEvent) => void) | null } as unknown as WebSocket;
      const fakeCtxClose = vi.fn(async () => {});
      let teardownObservedMode: string | null = null;
      engine.onAudioGraphChange((ev) => {
        if (ev === 'ds_teardown') teardownObservedMode = engine.dsMode;
      });
      engine.dsMode = 'companion';
      engine.dsMaxChannelCount = 4;
      engine.dsCtx = { close: fakeCtxClose } as unknown as AudioContext;
      (engine as unknown as { dsWs: WebSocket | null }).dsWs = fakeWs;
      (engine as unknown as { attachWsReconnectHandler(ws: WebSocket, id: string): void }).attachWsReconnectHandler(
        fakeWs,
        'ds4'
      );

      // Unexpected disconnect triggers backoff attempts 1 (800ms), 2 (1600ms), 3 (3200ms) -> teardown + disconnected
      fakeWs.onclose?.({} as CloseEvent);
      expect(states.at(-1)?.state).toBe('reconnecting');

      await vi.advanceTimersByTimeAsync(800);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(states.filter((s) => s.state === 'reconnecting')).toHaveLength(2);

      await vi.advanceTimersByTimeAsync(1600);
      expect(openSpy).toHaveBeenCalledTimes(2);
      expect(states.filter((s) => s.state === 'reconnecting')).toHaveLength(3);

      await vi.advanceTimersByTimeAsync(3200);
      expect(openSpy).toHaveBeenCalledTimes(3);
      expect(states.at(-1)?.state).toBe('disconnected');
      expect(teardownObservedMode).toBe('none');
      expect(engine.dsMode).toBe('none');
      expect(engine.dsCtx).toBeNull();
      expect(engine.dsMaxChannelCount).toBe(2);
      expect(fakeCtxClose).toHaveBeenCalledTimes(1);

      await engine.teardownDsOutput();
    } finally {
      vi.useRealTimers();
    }
  });

  it('tears down opened WebSocket and AudioContext if companion worklet loading fails', async () => {
    const wsClose = vi.fn();
    const ctxClose = vi.fn(async () => {});
    const fakeWs = { close: wsClose, onclose: null } as unknown as WebSocket;

    class FailingAudioContext {
      state = 'running';
      sampleRate = 48000;
      audioWorklet = {
        addModule: vi.fn(async () => {
          throw new Error('CSP blocked blob worklet');
        }),
      };
      resume = vi.fn(async () => {});
      close = ctxClose;
    }
    vi.stubGlobal('window', { AudioContext: FailingAudioContext });

    const engine = new ThreeLayerAudioEngine({ workletUrl: '/blocked-worklet.js' });
    vi.spyOn(
      engine as unknown as { openCompanionWebSocket(id: string): Promise<{ ws: WebSocket; ready: unknown }> },
      'openCompanionWebSocket'
    ).mockResolvedValue({
      ws: fakeWs,
      ready: { id: 'ds4', name: 'DualSense', channels: 4, sampleRate: 48000 },
    });

    await expect(engine.connectDualSenseCompanion('ds4')).rejects.toThrow('CSP blocked blob worklet');
    expect(wsClose).toHaveBeenCalledTimes(1);
    expect(ctxClose).toHaveBeenCalledTimes(1);
    expect(engine.dsMode).toBe('none');
    expect(engine.dsCtx).toBeNull();
  });

  it('[SDK-7D] cancels pending runThreeLayerCalibration() timers on teardownDsOutput() and dispose()', async () => {
    vi.useFakeTimers();
    try {
      const engine = new ThreeLayerAudioEngine();
      vi.spyOn(engine, 'resumeAll').mockResolvedValue(undefined);
      const pcToneSpy = vi.spyOn(engine, 'playPcTone').mockImplementation(() => {});
      const spkToneSpy = vi.spyOn(engine, 'playControllerSpeakerTone').mockImplementation(() => {});
      const hapticSpy = vi.spyOn(engine, 'playHapticPulse').mockImplementation(() => {});
      const sweepSpy = vi.spyOn(engine, 'playHapticSweep').mockImplementation(() => {});

      const steps: number[] = [];
      await engine.runThreeLayerCalibration((step) => steps.push(step));
      expect(steps).toEqual([1]);
      expect(pcToneSpy).toHaveBeenCalledTimes(2);

      // Teardown before step 2 cancels all remaining scheduled calibration callbacks
      await engine.teardownDsOutput();
      await vi.advanceTimersByTimeAsync(5000);
      expect(steps).toEqual([1]);
      expect(spkToneSpy).not.toHaveBeenCalled();
      expect(hapticSpy).not.toHaveBeenCalled();
      expect(sweepSpy).not.toHaveBeenCalled();

      // Re-running calibration and calling dispose() also cancels pending steps cleanly
      steps.length = 0;
      await engine.runThreeLayerCalibration((step) => steps.push(step));
      expect(steps).toEqual([1]);
      await vi.advanceTimersByTimeAsync(800);
      expect(steps).toEqual([1, 2]);
      await engine.dispose();
      await vi.advanceTimersByTimeAsync(5000);
      expect(steps).toEqual([1, 2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('unlockPcOutputSync() synchronously builds the master graph, prevents suspended audio blasts, deduplicates same-tick resumes, handles closed/interrupted states, and syncs iOS audioSession', async () => {
    vi.useFakeTimers();
    try {
      const graphEvents: string[] = [];
      const resumeSpy = vi.fn(async () => {});
      const primeStartSpy = vi.fn();
      const oscStartSpy = vi.fn();
      const audioSession = { type: 'ambient' };
      let createdCount = 0;

      class FakeMobileAudioContext {
        state: string = 'suspended';
        sampleRate = 48000;
        currentTime = 0.25;
        destination = {};
        constructor() {
          createdCount++;
        }
        createGain = () => ({
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
            setTargetAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        });
        createStereoPanner = () => ({ pan: { value: 0, setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() });
        createOscillator = () => ({
          type: 'sine',
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: oscStartSpy,
          stop: vi.fn(),
        });
        createDynamicsCompressor = () => ({
          threshold: { value: 0 },
          knee: { value: 0 },
          ratio: { value: 1 },
          connect: vi.fn(),
        });
        createChannelSplitter = () => ({ connect: vi.fn() });
        createAnalyser = () => ({ fftSize: 256, smoothingTimeConstant: 0.5, connect: vi.fn() });
        createBuffer = (_ch: number, len: number) => ({
          numberOfChannels: 1,
          getChannelData: () => new Float32Array(len),
        });
        createBufferSource = () => ({
          buffer: null,
          loop: false,
          playbackRate: { value: 1, setTargetAtTime: vi.fn() },
          onended: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: primeStartSpy,
          stop: vi.fn(),
        });
        resume = () => {
          resumeSpy();
          return new Promise<void>(() => {});
        };
        close = vi.fn(async () => {});
      }

      vi.stubGlobal('window', { AudioContext: FakeMobileAudioContext });
      vi.stubGlobal('navigator', { audioSession });

      const engine = new ThreeLayerAudioEngine();
      const samples = createSampleBank(engine);
      await samples.loadSample('beep', { sampleRate: 22050, channels: [new Float32Array(64)] });
      engine.onAudioGraphChange((ev) => graphEvents.push(ev));

      // 1. Synchronously creates pcCtx, builds pcMasterGain + emits 'pc_ready' BEFORE resume() settles
      engine.unlockPcOutputSync();
      expect(engine.pcCtx).not.toBeNull();
      expect(engine.getAudioRouting().pcMasterGain).not.toBeNull();
      expect(graphEvents).toEqual(['pc_ready']);
      expect(audioSession.type).toBe('playback');
      expect(resumeSpy).toHaveBeenCalledTimes(1);
      expect(primeStartSpy).toHaveBeenCalledTimes(1);

      // 2. Duplicate call in the exact same tick (< 16ms, e.g. window capture + shell onUserGesture) is deduped
      engine.unlockPcOutputSync();
      expect(resumeSpy).toHaveBeenCalledTimes(1);
      expect(primeStartSpy).toHaveBeenCalledTimes(1);

      // 3. While pcCtx is still suspended, one-shot tones and non-looping samples do NOT pile up at frozen currentTime
      engine.playPcTone({ freqHz: 440, durationMs: 80 });
      expect(oscStartSpy).not.toHaveBeenCalled();
      expect(samples.playSample('beep', { route: 'pc' }).active).toBe(false);

      // Once running, tones and samples play immediately and unlockPcOutputSync() is an O(1) no-op
      (engine.pcCtx as unknown as { state: string }).state = 'running';
      engine.playPcTone({ freqHz: 440, durationMs: 80 });
      expect(oscStartSpy).toHaveBeenCalledTimes(1);
      expect(samples.playSample('beep', { route: 'pc' }).active).toBe(true);
      expect(engine.unlockPcOutputSync()).toBe(true);
      expect(resumeSpy).toHaveBeenCalledTimes(1);

      // 4. Recovers cleanly after >= 16ms when iOS WebKit transitions AudioContext into `'interrupted'`
      vi.advanceTimersByTime(30);
      (engine.pcCtx as unknown as { state: string }).state = 'interrupted';
      engine.unlockPcOutputSync();
      expect(resumeSpy).toHaveBeenCalledTimes(2);

      // 5. Muting restores iOS `'ambient'` session and prevents unlockPcOutputSync() from hijacking audio while muted
      vi.advanceTimersByTime(30);
      engine.setAudioMuted(true);
      expect(audioSession.type).toBe('ambient');
      resumeSpy.mockClear();
      expect(engine.unlockPcOutputSync()).toBe(false);
      expect(resumeSpy).not.toHaveBeenCalled();

      // 6. Unmuting + unlock immediately restores `'playback'` and resumes
      engine.setAudioMuted(false);
      expect(audioSession.type).toBe('playback');
      engine.unlockPcOutputSync();
      expect(resumeSpy).toHaveBeenCalledTimes(1);

      // 7. Externally closed AudioContext is cleanly recreated instead of hammering a dead context
      vi.advanceTimersByTime(30);
      (engine.pcCtx as unknown as { state: string }).state = 'closed';
      engine.unlockPcOutputSync();
      expect(createdCount).toBe(2);
      expect(graphEvents).toEqual(['pc_ready', 'pc_ready']);
      samples.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
