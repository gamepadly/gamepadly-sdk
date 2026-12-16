import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createEmptyInput,
  createGamepadly,
  createMotionTracker,
  createTactileBuffer,
  createTouchpadGestures,
  type TactileBufferPreset,
} from '../index.js';
import { ThreeLayerAudioEngine, createLinkAudio } from '../link/index.js';
import { createPcAudioRouting, createSampleBank } from '../audio/index.js';
import { analyzeBlowSpectrum, createMicBlowSensor, createMicLevelMeter, openMicInput } from '../mic/index.js';

function createMockAudioContext(sampleRate = 48000) {
  const createdSources: Array<{
    buffer: unknown;
    loop: boolean;
    playbackRate: { value: number; setTargetAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }> = [];

  const createdSplitters: Array<{
    channels: number;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const ctx = {
    sampleRate,
    currentTime: 1.0,
    state: 'running' as AudioContextState,
    destination: { channelCount: 4, maxChannelCount: 4 },
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createGain: vi.fn(() => ({
      gain: makeParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => ({
      pan: makeParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createChannelSplitter: vi.fn((channels = 2) => {
      const node = {
        channels,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      createdSplitters.push(node);
      return node;
    }),
    createChannelMerger: vi.fn((channels = 2) => ({
      channels,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((numberOfChannels: number, length: number, sr: number) => {
      const data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
      return {
        numberOfChannels,
        length,
        sampleRate: sr,
        getChannelData: (c: number) => data[c],
      };
    }),
    decodeAudioData: vi.fn(async (buf: ArrayBuffer) => ({
      numberOfChannels: 2,
      length: Math.max(16, buf.byteLength),
      sampleRate,
      getChannelData: () => new Float32Array(16),
    })),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as unknown,
        loop: false,
        playbackRate: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      createdSources.push(src);
      return src;
    }),
  };

  return { ctx, createdSources, createdSplitters };
}

describe('createMotionTracker (6-axis pose, recenter, shake & flick)', () => {
  it('fuses gravity tilt & gyro into pitch/roll/yaw and zeroes cleanly on recenter()', () => {
    const motion = createMotionTracker();
    const inp = createEmptyInput();
    inp.connected = true;

    // Rest flat with gravity along +Y
    inp.accel = { x: 0, y: 1, z: 0 };
    inp.gyro = { x: 0, y: 0, z: 0 };
    const rest = motion.update(inp, 1 / 60, 100);
    expect(rest.active).toBe(true);
    expect(rest.pitch).toBeCloseTo(0, 3);
    expect(rest.roll).toBeCloseTo(0, 3);

    // Tilt controller right (-accel.x & CW -gyro.z -> positive roll) + apply positive yaw rate
    inp.accel = { x: -0.707, y: 0.707, z: 0 };
    inp.gyro = { x: 0, y: 0.4, z: -0.25 };
    for (let i = 1; i <= 40; i++) {
      motion.update(inp, 1 / 60, 100 + i * 16.6);
    }
    const tilted = motion.getState();
    expect(tilted.roll).toBeGreaterThan(0.35);
    expect(tilted.rollNorm).toBeGreaterThan(0.45);
    expect(tilted.yaw).toBeGreaterThan(0.5);

    // Recentering makes the tilted lap pose the new (0, 0, 0) neutral origin
    motion.recenter();
    const centered = motion.getState();
    expect(centered.pitch).toBeCloseTo(0, 5);
    expect(centered.roll).toBeCloseTo(0, 5);
    expect(centered.yaw).toBeCloseTo(0, 5);
  });

  it('detects brisk directional wrist flicks with cooldown and sustained shaking', () => {
    const motion = createMotionTracker({ flickCooldownMs: 300 });
    const inp = createEmptyInput();
    inp.connected = true;
    inp.accel = { x: 0, y: 1, z: 0 };
    motion.update(inp, 1 / 60, 100);

    // Upward wrist flick
    inp.gyro = { x: 0.9, y: 0, z: 0 };
    inp.accel = { x: 0, y: 1.5, z: 0.2 };
    const f1 = motion.update(inp, 1 / 60, 150);
    expect(f1.justFlicked).toBe(true);
    expect(f1.flickDirection).toBe('up');

    // Cooldown suppresses immediate double-trigger
    const f2 = motion.update(inp, 1 / 60, 220);
    expect(f2.justFlicked).toBe(false);

    // Sustained back-and-forth shaking drives shakeIntensity & shaking=true
    for (let i = 0; i < 16; i++) {
      const sign = i % 2 === 0 ? 1 : -1;
      inp.accel = { x: sign * 0.85, y: 1, z: 0 };
      inp.gyro = { x: 0, y: sign * 0.4, z: sign * 0.5 };
      motion.update(inp, 1 / 60, 260 + i * 16.6);
    }
    expect(motion.getState().shakeIntensity).toBeGreaterThan(0.5);
    expect(motion.getState().shaking).toBe(true);

    // Rest allows shake energy to decay back down
    inp.accel = { x: 0, y: 1, z: 0 };
    inp.gyro = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 45; i++) {
      motion.update(inp, 1 / 60, 600 + i * 16.6);
    }
    expect(motion.getState().shaking).toBe(false);
  });
});

describe('createTouchpadGestures (drag, swipe, tap/double-tap, pinch & click)', () => {
  it('detects single tap, double tap, swipe direction, velocity, and physical click', () => {
    const tp = createTouchpadGestures();
    const inp = createEmptyInput();
    inp.connected = true;

    // First quick tap
    inp.touch = { active: true, x: 0.5, y: 0.5 };
    expect(tp.update(inp, 1 / 60, 100).justTouched).toBe(true);
    inp.touch = { active: false, x: 0.5, y: 0.5 };
    const tap1 = tp.update(inp, 1 / 60, 170);
    expect(tap1.justTapped).toBe(true);
    expect(tap1.justDoubleTapped).toBe(false);

    // Second quick tap within double-tap window
    inp.touch = { active: true, x: 0.51, y: 0.49 };
    tp.update(inp, 1 / 60, 250);
    inp.touch = { active: false, x: 0.51, y: 0.49 };
    const tap2 = tp.update(inp, 1 / 60, 310);
    expect(tap2.justTapped).toBe(true);
    expect(tap2.justDoubleTapped).toBe(true);

    // Brisk upward swipe (e.g. rolling a ball forward!)
    inp.touch = { active: true, x: 0.5, y: 0.8 };
    tp.update(inp, 1 / 60, 500);
    for (let i = 1; i <= 5; i++) {
      inp.touch = { active: true, x: 0.5, y: 0.8 - i * 0.1 };
      tp.update(inp, 1 / 60, 500 + i * 16);
    }
    expect(tp.getState().vy).toBeLessThan(-2);
    inp.touch = { active: false, x: 0.5, y: 0.3 };
    const swiped = tp.update(inp, 1 / 60, 600);
    expect(swiped.justSwiped).toBe(true);
    expect(swiped.swipeDirection).toBe('up');

    // Physical touchpad click edge
    inp.buttons.touchpadClick = true;
    expect(tp.update(inp, 1 / 60, 650).justClicked).toBe(true);
    expect(tp.update(inp, 1 / 60, 666).justClicked).toBe(false);
  });

  it('tracks dual-finger pinch scale and two-finger tap', () => {
    const tp = createTouchpadGestures();
    const inp = createEmptyInput();
    inp.connected = true;

    // Two fingers start 0.2 apart
    inp.touch = { active: true, x: 0.4, y: 0.5 };
    inp.touch2 = { active: true, x: 0.6, y: 0.5 };
    const s0 = tp.update(inp, 1 / 60, 100);
    expect(s0.fingerCount).toBe(2);
    expect(s0.pinchActive).toBe(true);
    expect(s0.pinchScale).toBeCloseTo(1, 3);

    // Spread fingers apart to 0.4 -> pinchScale = 2.0
    inp.touch = { active: true, x: 0.3, y: 0.5 };
    inp.touch2 = { active: true, x: 0.7, y: 0.5 };
    const s1 = tp.update(inp, 1 / 60, 116);
    expect(s1.pinchDelta).toBeGreaterThan(0.15);
    expect(s1.pinchScale).toBeCloseTo(2, 2);

    // Reset and test quick two-finger tap
    tp.reset();
    inp.touch = { active: true, x: 0.35, y: 0.5 };
    inp.touch2 = { active: true, x: 0.65, y: 0.5 };
    tp.update(inp, 1 / 60, 300);
    inp.touch = { active: false, x: 0.35, y: 0.5 };
    inp.touch2 = { active: false, x: 0.65, y: 0.5 };
    expect(tp.update(inp, 1 / 60, 380).justTwoFingerTapped).toBe(true);
  });
});

describe('createMicBlowSensor & analyzeBlowSpectrum', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('distinguishes broadband wind/breath noise from silence and narrowband tonal humming', () => {
    const sr = 48000;
    const fftSize = 512;
    const bins = fftSize / 2;

    // 1. Silence
    const silentFreq = new Uint8Array(bins).fill(0);
    const silentTime = new Uint8Array(fftSize).fill(128);
    expect(analyzeBlowSpectrum(silentFreq, silentTime, sr, fftSize).rawIntensity).toBe(0);

    // 2. Broadband breath/wind noise (energy evenly distributed across 80..1600 Hz + strong RMS)
    const windFreq = new Uint8Array(bins).fill(10);
    for (let i = 1; i <= 20; i++) windFreq[i] = 170 + ((i * 19) % 35);
    const windTime = new Uint8Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      windTime[i] = i % 2 === 0 ? 168 : 88; // strong broadband amplitude (~0.31 RMS)
    }
    const wind = analyzeBlowSpectrum(windFreq, windTime, sr, fftSize);
    expect(wind.flatness).toBeGreaterThan(0.8);
    expect(wind.rawIntensity).toBeGreaterThan(0.75);

    // 3. Pure tonal whistle/hum (single narrow frequency spike at bin 5 -> very low flatness)
    const toneFreq = new Uint8Array(bins).fill(1);
    toneFreq[5] = 240;
    const tone = analyzeBlowSpectrum(toneFreq, windTime, sr, fftSize);
    expect(tone.flatness).toBeLessThan(0.2);
    expect(tone.rawIntensity).toBeLessThan(wind.rawIntensity * 0.4);
  });

  it('prefers DualSense controller mic, disables noiseSuppression, tracks sustainedMs, and stops tracks on dispose()', async () => {
    const defaultStop = vi.fn();
    const padStop = vi.fn();
    const defaultStream = {
      getAudioTracks: () => [{ label: 'Built-in Mic', stop: defaultStop }],
      getTracks: () => [{ label: 'Built-in Mic', stop: defaultStop }],
    };
    const padStream = {
      getAudioTracks: () => [{ label: 'Wireless Controller Microphone', stop: padStop }],
      getTracks: () => [{ label: 'Wireless Controller Microphone', stop: padStop }],
    };

    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      const audio = constraints.audio as MediaTrackConstraints;
      if (audio?.deviceId && typeof audio.deviceId === 'object' && 'exact' in audio.deviceId) {
        return padStream;
      }
      return defaultStream;
    });

    const closeCtx = vi.fn(async () => {});
    const mockAnalyser = {
      fftSize: 512,
      frequencyBinCount: 256,
      smoothingTimeConstant: 0.5,
      getByteFrequencyData: vi.fn((arr: Uint8Array) => {
        arr.fill(180);
      }),
      getByteTimeDomainData: vi.fn((arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) arr[i] = i % 2 === 0 ? 172 : 84;
      }),
    };

    class MockAudioCtx {
      sampleRate = 48000;
      state = 'running';
      resume = vi.fn(async () => {});
      close = closeCtx;
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createAnalyser = vi.fn(() => mockAnalyser);
    }

    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia,
        enumerateDevices: vi.fn(async () => [
          { kind: 'audioinput', deviceId: 'def', label: 'Built-in Mic' },
          { kind: 'audioinput', deviceId: 'ds-mic-1', label: 'Wireless Controller Microphone' },
        ]),
      },
    });
    vi.stubGlobal('window', { AudioContext: MockAudioCtx });

    const sensor = createMicBlowSensor({ smoothing: 0.8 });
    const started = await sensor.start();
    expect(started).toBe(true);
    // Labels already visible (permission granted earlier): the DualSense mic is opened directly
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(defaultStop).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: expect.objectContaining({
          noiseSuppression: false,
          echoCancellation: false,
          autoGainControl: false,
        }),
      })
    );
    expect(sensor.getState().usingControllerMic).toBe(true);
    expect(sensor.getState().deviceLabel).toContain('Wireless Controller');

    const s1 = sensor.sample(1000);
    const s2 = sensor.sample(1250);
    expect(s1.blowing).toBe(true);
    expect(s2.intensity).toBeGreaterThan(0.7);
    expect(s2.sustainedMs).toBe(250);

    sensor.dispose();
    expect(padStop).toHaveBeenCalledTimes(1);
    expect(closeCtx).toHaveBeenCalledTimes(1);
    expect(sensor.getState().status).toBe('idle');
  });
});

describe('createTactileBuffer & 4-channel sample-driven haptics engine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('synthesizes valid 4-channel 48 kHz quad PCM samples for all 7 built-in presets', () => {
    const presets: TactileBufferPreset[] = [
      'footstep_ice',
      'footstep_metal',
      'footstep_gravel',
      'footstep_water',
      'zipper_tick',
      'spring_boing',
      'engine_hum',
    ];
    for (const preset of presets) {
      const pcm = createTactileBuffer(preset, 48000);
      expect(pcm.sampleRate, preset).toBe(48000);
      expect(pcm.channels, preset).toHaveLength(4);
      expect(pcm.channels[0].length, preset).toBeGreaterThan(500);
      let peak = 0;
      let allFinite = true;
      for (const ch of pcm.channels) {
        for (let i = 0; i < ch.length; i++) {
          const v = ch[i];
          if (!Number.isFinite(v)) allFinite = false;
          const a = Math.abs(v);
          if (a > peak) peak = a;
        }
      }
      expect(allFinite, `${preset} finite`).toBe(true);
      expect(peak, `${preset} peak`).toBeGreaterThan(0.1);
      expect(peak, `${preset} headroom`).toBeLessThanOrEqual(0.95);
    }
  });

  it('loads PCM & encoded samples via createLinkAudio / createSampleBank, routes 4ch quad buffers to Ch0/1 Speaker + Ch2/3 VCM, supports live update/stop, and falls back cross-brand on Xbox', async () => {
    const engine = createLinkAudio();
    const pcMock = createMockAudioContext(48000);
    const dsMock = createMockAudioContext(48000);

    // Wire mocked PC and 4-channel DualSense audio contexts into engine
    engine.pcCtx = pcMock.ctx as unknown as AudioContext;
    (engine as unknown as { pcMasterGain: unknown }).pcMasterGain = pcMock.ctx.createGain();
    engine.dsCtx = dsMock.ctx as unknown as AudioContext;
    engine.dsMode = 'companion';
    engine.dsMaxChannelCount = 4;
    const dsGains = [
      dsMock.ctx.createGain(),
      dsMock.ctx.createGain(),
      dsMock.ctx.createGain(),
      dsMock.ctx.createGain(),
    ];
    (engine as unknown as { dsChGains: unknown[] }).dsChGains = dsGains;

    // 1. Load a 4-channel procedural PCM sample & play on 'quad' route
    const okPcm = await engine.loadSample('ice_step', createTactileBuffer('footstep_ice'));
    expect(okPcm).toBe(true);
    expect(engine.hasSample('ice_step')).toBe(true);

    const quadHandle = engine.playSample('ice_step', {
      route: 'quad',
      pan: -0.6,
      gain: 0.9,
      playbackRate: 1.15,
      loop: true,
    });
    expect(quadHandle.active).toBe(true);
    expect(dsMock.createdSplitters).toHaveLength(1);
    expect(dsMock.createdSplitters[0].channels).toBe(4);
    // Ch0/1 are down-mixed into one mono-safe node feeding BOTH speaker channels; Ch2/3 go through L/R VCM pan gains
    const splitterCalls = dsMock.createdSplitters[0].connect.mock.calls as Array<[{ connect: ReturnType<typeof vi.fn>; gain: { value: number } }, number]>;
    const spkMono = splitterCalls.find(([, out]) => out === 0)?.[0];
    expect(spkMono).toBeDefined();
    expect(splitterCalls.find(([, out]) => out === 1)?.[0]).toBe(spkMono);
    expect(spkMono!.gain.value).toBe(0.5);
    expect(spkMono!.connect).toHaveBeenCalledWith(dsGains[0]);
    expect(spkMono!.connect).toHaveBeenCalledWith(dsGains[1]);
    expect(dsMock.createdSources[0].start).toHaveBeenCalledTimes(1);

    quadHandle.update({ pan: 0.7, gain: 0.5, playbackRate: 1.4 });
    expect(dsMock.createdSources[0].playbackRate.setTargetAtTime).toHaveBeenCalledWith(1.4, 1.0, 0.025);

    quadHandle.stop();
    expect(quadHandle.active).toBe(false);
    expect(dsMock.createdSources[0].stop).toHaveBeenCalled();

    // 2. Standalone createSampleBank(rawEngine) + encoded ArrayBuffer cloning + hub wiring
    const rawEngine = new ThreeLayerAudioEngine();
    rawEngine.pcCtx = pcMock.ctx as unknown as AudioContext;
    (rawEngine as unknown as { pcMasterGain: unknown }).pcMasterGain = pcMock.ctx.createGain();
    rawEngine.dsCtx = dsMock.ctx as unknown as AudioContext;
    rawEngine.dsMode = 'companion';
    rawEngine.dsMaxChannelCount = 4;
    (rawEngine as unknown as { dsChGains: unknown[] }).dsChGains = dsGains;

    const bank = createSampleBank(rawEngine);
    const encoded = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
    const okEnc = await bank.loadSample('zip', encoded);
    expect(okEnc).toBe(true);
    expect(pcMock.ctx.decodeAudioData).toHaveBeenCalledTimes(1);
    expect(dsMock.ctx.decodeAudioData).toHaveBeenCalledTimes(1);

    const hubWithBank = createGamepadly({
      audio: rawEngine,
      samples: bank,
      capabilityPollMs: 0,
      autoHotplug: false,
      autoEmergencyReset: false,
    });
    expect(hubWithBank.active.audio.hasSample('zip')).toBe(true);
    const activeLoop = hubWithBank.active.audio.playSample('zip', { route: 'pc', loop: true });
    expect(activeLoop.active).toBe(true);
    hubWithBank.dispose();
    expect(activeLoop.active).toBe(false);

    bank.unloadSample('zip');
    expect(bank.hasSample('zip')).toBe(false);
    bank.dispose();

    // 3. Cross-brand fallback via PlayerHandle when playing a 'vcm' sample on Xbox Series (no 4ch)
    const playEffect = vi.fn(async () => 'complete');
    const xboxPad = {
      index: 0,
      id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: {
        effects: ['dual-rumble', 'trigger-rumble'],
        playEffect,
        reset: vi.fn(async () => 'complete'),
      },
    };
    vi.stubGlobal('navigator', { getGamepads: () => [xboxPad] });

    const offlineEngine = createLinkAudio(); // dsMode='none'
    const hub = createGamepadly({
      audio: offlineEngine,
      capabilityPollMs: 0,
      autoHotplug: false,
      autoEmergencyReset: false,
    });

    hub.active.audio.playSample('ice_step', {
      route: 'vcm',
      pan: 0.8,
      gain: 0.9,
      fallbackHaptic: { freqHz: 220, durationMs: 55, intensity: 0.8 },
    });
    expect(playEffect).toHaveBeenCalledWith(
      'trigger-rumble',
      expect.objectContaining({ duration: 55 })
    );
    hub.dispose();
  });
});

describe('decoupled audio routing & per-player sample isolation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('plays samples through createPcAudioRouting(ctx) with no Link engine: quad/speaker fall back to PC, vcm is skipped', async () => {
    const pcMock = createMockAudioContext(48000);
    const routing = createPcAudioRouting(pcMock.ctx as unknown as AudioContext);
    const bank = createSampleBank(routing);

    expect(await bank.loadSample('ice', createTactileBuffer('footstep_ice'))).toBe(true);
    expect(bank.playSample('ice', { route: 'vcm' }).active).toBe(false);

    const quad = bank.playSample('ice', { route: 'quad', gain: 1 });
    expect(quad.active).toBe(true);
    // 4-channel quad sample falling back to PC must split and route ONLY speaker ch0/ch1 (never ch2/ch3 VCM)
    expect(pcMock.createdSplitters).toHaveLength(1);
    expect(pcMock.createdSplitters[0].channels).toBe(4);
    const pcSplitterOutputs = (pcMock.createdSplitters[0].connect.mock.calls as Array<[unknown, number]>).map(
      ([, out]) => out
    );
    expect(pcSplitterOutputs).toEqual([0, 1]);
    expect(pcMock.ctx.createStereoPanner).toHaveBeenCalled();

    bank.dispose();
    expect(quad.active).toBe(false);
    routing.dispose();
    expect(routing.getAudioRouting().pcCtx).toBeNull();
  });

  it('[SDK-7A] isolates 4-channel sample speaker (ch0/ch1) and VCM (ch2/ch3) channels across pc, speaker, and vcm routes', async () => {
    const pcMock = createMockAudioContext(48000);
    const dsMock = createMockAudioContext(48000);
    const engine = new ThreeLayerAudioEngine();
    engine.pcCtx = pcMock.ctx as unknown as AudioContext;
    (engine as unknown as { pcMasterGain: unknown }).pcMasterGain = pcMock.ctx.createGain();
    engine.dsCtx = dsMock.ctx as unknown as AudioContext;
    engine.dsMode = 'companion';
    engine.dsMaxChannelCount = 4;
    const dsGains = [0, 1, 2, 3].map(() => dsMock.ctx.createGain());
    (engine as unknown as { dsChGains: unknown[] }).dsChGains = dsGains;

    const bank = createSampleBank(engine);
    await bank.loadSample('quad_fx', createTactileBuffer('footstep_metal'));

    // 1. 'pc' route splits 4ch and forwards ONLY ch0 & ch1 (never ch2/ch3 VCM)
    const hPc = bank.playSample('quad_fx', { route: 'pc' });
    expect(hPc.active).toBe(true);
    expect(pcMock.createdSplitters).toHaveLength(1);
    expect(
      (pcMock.createdSplitters[0].connect.mock.calls as Array<[unknown, number]>).map(([, out]) => out)
    ).toEqual([0, 1]);

    // 2. 'speaker' route splits 4ch and feeds ONLY ch0/ch1 mono-safe equally to dsChGains[0] & [1]
    const hSpk = bank.playSample('quad_fx', { route: 'speaker' });
    expect(hSpk.active).toBe(true);
    expect(dsMock.createdSplitters).toHaveLength(1);
    const spkCalls = dsMock.createdSplitters[0].connect.mock.calls as Array<
      [{ connect: ReturnType<typeof vi.fn>; gain: { value: number } }, number]
    >;
    expect(spkCalls.map(([, out]) => out)).toEqual([0, 1]);
    expect(spkCalls[0][0]).toBe(spkCalls[1][0]);
    expect(spkCalls[0][0].gain.value).toBe(0.5);
    expect(spkCalls[0][0].connect).toHaveBeenCalledWith(dsGains[0]);
    expect(spkCalls[0][0].connect).toHaveBeenCalledWith(dsGains[1]);

    // 3. 'vcm' route splits 4ch and forwards ONLY ch2 & ch3 to dsChGains[2] & [3]
    const hVcm = bank.playSample('quad_fx', { route: 'vcm', pan: 0 });
    expect(hVcm.active).toBe(true);
    expect(dsMock.createdSplitters).toHaveLength(2);
    const vcmCalls = dsMock.createdSplitters[1].connect.mock.calls as Array<
      [{ connect: ReturnType<typeof vi.fn>; gain: { value: number } }, number]
    >;
    expect(vcmCalls.map(([, out]) => out)).toEqual([2, 3]);
    expect(vcmCalls[0][0].connect).toHaveBeenCalledWith(dsGains[2]);
    expect(vcmCalls[1][0].connect).toHaveBeenCalledWith(dsGains[3]);

    bank.dispose();
  });

  it('never routes a non-primary player\'s controller samples into the primary DualSense', async () => {
    const pad = (index: number) => ({
      index,
      id: `Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13) #${index}`,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: {
        effects: ['dual-rumble'],
        playEffect: vi.fn(async () => 'complete'),
        reset: vi.fn(async () => 'complete'),
      },
    });
    vi.stubGlobal('navigator', { getGamepads: () => [pad(0), pad(1)] });

    const pcMock = createMockAudioContext(48000);
    const dsMock = createMockAudioContext(48000);
    const engine = new ThreeLayerAudioEngine();
    engine.pcCtx = pcMock.ctx as unknown as AudioContext;
    (engine as unknown as { pcMasterGain: unknown }).pcMasterGain = pcMock.ctx.createGain();
    engine.dsCtx = dsMock.ctx as unknown as AudioContext;
    engine.dsMode = 'companion';
    engine.dsMaxChannelCount = 4;
    (engine as unknown as { dsChGains: unknown[] }).dsChGains = [0, 1, 2, 3].map(() => dsMock.ctx.createGain());

    const bank = createSampleBank(engine);
    await bank.loadSample('step', createTactileBuffer('footstep_metal'));
    const hub = createGamepadly({
      audio: engine,
      samples: bank,
      capabilityPollMs: 0,
      autoHotplug: false,
      autoEmergencyReset: false,
    });

    const p2 = hub.player(1);
    expect(p2.getSlotId()).not.toBeNull();
    expect(p2.audio.playSample('step', { route: 'vcm' }).active).toBe(false);
    expect(dsMock.createdSources).toHaveLength(0);

    const p2Quad = p2.audio.playSample('step', { route: 'quad' });
    expect(p2Quad.active).toBe(true);
    expect(dsMock.createdSources).toHaveLength(0);
    expect(pcMock.createdSources).toHaveLength(1);

    const p1Vcm = hub.player(0).audio.playSample('step', { route: 'vcm' });
    expect(p1Vcm.active).toBe(true);
    expect(dsMock.createdSources).toHaveLength(1);

    hub.dispose();
    bank.dispose();
  });

  it('keeps active PC samples playing on ds_teardown and ignores late fetch resolution after dispose()', async () => {
    const pcMock = createMockAudioContext(48000);
    const dsMock = createMockAudioContext(48000);
    const engine = new ThreeLayerAudioEngine();
    engine.pcCtx = pcMock.ctx as unknown as AudioContext;
    (engine as unknown as { pcMasterGain: unknown }).pcMasterGain = pcMock.ctx.createGain();
    engine.dsCtx = dsMock.ctx as unknown as AudioContext;
    engine.dsMode = 'companion';
    engine.dsMaxChannelCount = 4;
    (engine as unknown as { dsChGains: unknown[] }).dsChGains = [0, 1, 2, 3].map(() => dsMock.ctx.createGain());

    const bank = createSampleBank(engine);
    await bank.loadSample('step', createTactileBuffer('footstep_ice'));

    const pcHandle = bank.playSample('step', { route: 'pc', loop: true });
    const dsHandle = bank.playSample('step', { route: 'vcm', loop: true });
    expect(pcHandle.active).toBe(true);
    expect(dsHandle.active).toBe(true);

    await engine.teardownDsOutput();
    expect(dsHandle.active).toBe(false);
    expect(pcHandle.active).toBe(true);

    let resolveFetch!: (res: { ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          })
      )
    );
    const loading = bank.loadSample('late', '/late.ogg');
    bank.dispose();
    resolveFetch({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
    expect(await loading).toBe(false);
    expect(bank.hasSample('late')).toBe(false);
  });
});

describe('@gamepadly/sdk/mic shared input & level meter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubMic(labelsHiddenUntilGrant: boolean) {
    const defaultStop = vi.fn();
    const padStop = vi.fn();
    const track = (label: string, stop: () => void, deviceId: string) => ({
      label,
      stop,
      getSettings: () => ({ deviceId }),
    });
    const defaultStream = {
      getAudioTracks: () => [track('Built-in Mic', defaultStop, 'def')],
      getTracks: () => [track('Built-in Mic', defaultStop, 'def')],
    };
    const padStream = {
      getAudioTracks: () => [track('Wireless Controller Microphone', padStop, 'ds-mic-1')],
      getTracks: () => [track('Wireless Controller Microphone', padStop, 'ds-mic-1')],
    };
    let granted = false;
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      granted = true;
      const audio = constraints.audio as MediaTrackConstraints;
      return audio?.deviceId ? padStream : defaultStream;
    });
    const enumerateDevices = vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'def', label: labelsHiddenUntilGrant && !granted ? '' : 'Built-in Mic' },
      {
        kind: 'audioinput',
        deviceId: 'ds-mic-1',
        label: labelsHiddenUntilGrant && !granted ? '' : 'Wireless Controller Microphone',
      },
    ]);
    const closeCtx = vi.fn(async () => {});
    class MockAudioCtx {
      sampleRate = 48000;
      state = 'running';
      resume = vi.fn(async () => {});
      close = closeCtx;
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createAnalyser = vi.fn(() => ({
        fftSize: 256,
        frequencyBinCount: 128,
        smoothingTimeConstant: 0.5,
        getByteFrequencyData: vi.fn(),
        getByteTimeDomainData: vi.fn((arr: Uint8Array) => {
          for (let i = 0; i < arr.length; i++) arr[i] = i % 2 === 0 ? 160 : 96; // rms 0.25
        }),
      }));
    }
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } });
    vi.stubGlobal('window', { AudioContext: MockAudioCtx });
    return { getUserMedia, defaultStop, padStop, closeCtx };
  }

  it('switches from the default mic to the DualSense mic once labels appear after the first grant', async () => {
    const m = stubMic(true);
    const meter = createMicLevelMeter();
    expect(await meter.start()).toBe(true);
    expect(m.getUserMedia).toHaveBeenCalledTimes(2);
    expect(m.defaultStop).toHaveBeenCalledTimes(1);
    expect(meter.getState().usingControllerMic).toBe(true);

    const st = meter.sample();
    expect(st.rms).toBeCloseTo(0.25, 2);
    expect(st.level).toBeCloseTo(0.65, 2);
    expect(st.peak).toBeCloseTo(0.65, 2);

    meter.dispose();
    expect(m.padStop).toHaveBeenCalledTimes(1);
    expect(m.closeCtx).toHaveBeenCalledTimes(1);
    expect(meter.getState().status).toBe('idle');
    expect(meter.getState().level).toBe(0);
  });

  it('reports unsupported / denied without throwing', async () => {
    vi.stubGlobal('navigator', {});
    const meter = createMicLevelMeter();
    expect(await meter.start()).toBe(false);
    expect(meter.getState().status).toBe('unsupported');

    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn(async () => {
          throw new Error('NotAllowedError');
        }),
      },
    });
    vi.stubGlobal('window', { AudioContext: class {} });
    expect(await openMicInput()).toBe('denied');
  });

  it('closes late-resolving mic streams if stop() or dispose() ran during getUserMedia()', async () => {
    const trackStop = vi.fn();
    const closeCtx = vi.fn(async () => {});
    let resolveGum!: (stream: unknown) => void;
    const getUserMedia = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveGum = resolve;
        })
    );
    class MockAudioCtx {
      sampleRate = 48000;
      state = 'running';
      resume = vi.fn(async () => {});
      close = closeCtx;
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createAnalyser = vi.fn(() => ({
        fftSize: 256,
        frequencyBinCount: 128,
        smoothingTimeConstant: 0.5,
        getByteFrequencyData: vi.fn(),
        getByteTimeDomainData: vi.fn(),
      }));
    }
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia,
        enumerateDevices: vi.fn(async () => []),
      },
    });
    vi.stubGlobal('window', { AudioContext: MockAudioCtx });

    const meter = createMicLevelMeter();
    const pendingMeter = meter.start();
    // Wait until getUserMedia() is actually in flight (independent of how many awaits precede it)
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));
    meter.dispose();
    resolveGum({
      getAudioTracks: () => [{ label: 'Built-in Mic', stop: trackStop, getSettings: () => ({ deviceId: 'def' }) }],
      getTracks: () => [{ label: 'Built-in Mic', stop: trackStop, getSettings: () => ({ deviceId: 'def' }) }],
    });
    expect(await pendingMeter).toBe(false);
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(closeCtx).toHaveBeenCalledTimes(1);
    expect(meter.getState().status).toBe('idle');

    const trackStop2 = vi.fn();
    const closeCtx2 = vi.fn(async () => {});
    class MockAudioCtx2 extends MockAudioCtx {
      close = closeCtx2;
    }
    vi.stubGlobal('window', { AudioContext: MockAudioCtx2 });
    const blow = createMicBlowSensor();
    const pendingBlow = blow.start();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    blow.dispose();
    resolveGum({
      getAudioTracks: () => [{ label: 'Built-in Mic', stop: trackStop2, getSettings: () => ({ deviceId: 'def' }) }],
      getTracks: () => [{ label: 'Built-in Mic', stop: trackStop2, getSettings: () => ({ deviceId: 'def' }) }],
    });
    expect(await pendingBlow).toBe(false);
    expect(trackStop2).toHaveBeenCalledTimes(1);
    expect(closeCtx2).toHaveBeenCalledTimes(1);
    expect(blow.getState().status).toBe('idle');
  });
});
