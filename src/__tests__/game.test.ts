import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGameHost,
  createMockGameSDK,
  defineGame,
  type GameManifestBase,
} from '../game/index.js';
import { createMotionTracker, createTactileBuffer } from '../index.js';
import { createSampleBank } from '../audio/index.js';
import { ThreeLayerAudioEngine } from '../link/index.js';

function stubLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  });
  return store;
}

describe('@gamepadly/sdk/game', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('createMockGameSDK reports brand-specific capabilities, slots and editable input', () => {
    const sdk = createMockGameSDK({
      gameId: 'demo',
      locale: 'en',
      players: [{ brand: 'sony' }, { brand: 'xbox', displayName: 'Pad 2' }],
      bestScore: 10,
    });

    expect(sdk.getCapabilities().tier).toBe('dualsense_full_4ch');
    expect(sdk.getCapabilities().hasAdaptiveTriggers).toBe(true);
    expect(sdk.getCapabilities().hasDualRumble).toBe(true);
    expect(sdk.players.get(1).getCapabilities().hasImpulseTriggers).toBe(true);
    expect(sdk.players.get(1).getCapabilities().identity.displayName).toBe('Pad 2');
    expect(sdk.players.get('gp-1')).toBe(sdk.players.get(1));
    expect(sdk.players.getSlots().map((s) => s.id)).toEqual(['gp-0', 'gp-1']);

    // Unassigned seats resolve to a disconnected keyboard handle instead of throwing
    expect(sdk.players.get(3).getSlotId()).toBeNull();
    expect(sdk.players.get(3).getCapabilities().tier).toBe('keyboard_mouse');

    sdk.mockPlayers[0].state.buttons.cross = true;
    expect(sdk.input.getState().buttons.cross).toBe(true);

    sdk.storage.saveBestScore(5);
    expect(sdk.storage.getBestScore()).toBe(10);
    sdk.storage.saveBestScore(42.4);
    expect(sdk.storage.getBestScore()).toBe(42);

    // Pure helpers compose with any GameSDK input
    const motion = createMotionTracker();
    expect(() => motion.update(sdk.input.getState(), 1 / 60)).not.toThrow();
  });

  it('mounts a defineGame() module against the mock and unmounts cleanly', async () => {
    interface DemoManifest extends GameManifestBase {
      title: string;
    }
    const unmount = vi.fn();
    const game = defineGame<DemoManifest, 'en' | 'zh'>({
      manifest: { id: 'demo', title: 'Demo', maxPlayers: 2 },
      mount(_container, sdk) {
        sdk.haptics.playPreset('recoil');
        sdk.triggers.applyPreset('weapon', 'right');
        const actions = sdk.createActions({ actions: { fire: ['r2', 'Space'] } });
        actions.update(sdk.input.getState(), 0);
        return { unmount };
      },
    });

    const sdk = createMockGameSDK({ gameId: game.manifest.id, locale: 'zh' as const });
    const inst = await game.mount({} as HTMLElement, sdk);
    inst.unmount();
    expect(unmount).toHaveBeenCalledTimes(1);
  });

  it('createGameHost provides scoped storage, keyboard isolation, idle seats and idempotent dispose', () => {
    const store = stubLocalStorage();
    const host = createGameHost({
      gameId: 'vault',
      locale: 'en',
      hub: { autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
      getPlayerSeats: () => [null, null],
    });

    expect(host.sdk.gameId).toBe('vault');
    host.sdk.storage.saveBestScore(120);
    expect(store.get('gamepadly:best:vault')).toBe('120');
    host.sdk.storage.saveBestScore(80);
    expect(host.sdk.storage.getBestScore()).toBe(120);

    // No controller: keyboard-fallback state is never leaked to the game
    expect(host.sdk.input.getState().source).not.toBe('gamepad');
    // Empty seat -> disconnected idle handle
    const p2 = host.sdk.players.get(1);
    expect(p2.getSlotId()).toBeNull();
    expect(p2.input.getState().connected).toBe(false);
    expect(() => p2.haptics.pulse({ freqHz: 120, intensity: 0.5, durationMs: 40 })).not.toThrow();

    const listener = vi.fn();
    host.sdk.onCapabilitiesChange(listener);
    host.notifyPlayerSeatsChanged();
    expect(listener).toHaveBeenCalledTimes(1);

    host.dispose();
    host.dispose();
    host.notifyPlayerSeatsChanged();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('createGameHost honours custom storage and key prefix', () => {
    const store = stubLocalStorage();
    const prefixed = createGameHost({
      gameId: 'g1',
      locale: 'en',
      hub: { autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
      storageKeyPrefix: 'mysite:best:',
    });
    prefixed.sdk.storage.saveBestScore(7);
    expect(store.get('mysite:best:g1')).toBe('7');
    prefixed.dispose();

    const custom = { getBestScore: () => 99, saveBestScore: vi.fn() };
    const withCustom = createGameHost({
      gameId: 'g2',
      locale: 'en',
      hub: { autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
      storage: custom,
    });
    expect(withCustom.sdk.storage.getBestScore()).toBe(99);
    withCustom.dispose();
  });

  it('createGameHost isolates P2 seated audio samples from P1 DualSense and routes fallback haptics to P2', async () => {
    const p1Effect = vi.fn(async () => 'complete');
    const p2Effect = vi.fn(async () => 'complete');
    const makePad = (index: number, id: string, playEffect: ReturnType<typeof vi.fn>) => ({
      index,
      id,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: {
        effects: ['dual-rumble', 'trigger-rumble'],
        playEffect,
        reset: vi.fn(async () => 'complete'),
      },
    });
    vi.stubGlobal('navigator', {
      getGamepads: () => [
        makePad(0, 'DualSense Wireless Controller (Vendor: 054c Product: 0ce6)', p1Effect),
        makePad(1, 'Xbox Wireless Controller (Vendor: 045e Product: 0b13)', p2Effect),
      ],
    });

    const dsSources: unknown[] = [];
    const makeParam = (initial = 0) => ({
      value: initial,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    const makeCtx = () => ({
      sampleRate: 48000,
      currentTime: 1,
      createGain: vi.fn(() => ({ gain: makeParam(1), connect: vi.fn(), disconnect: vi.fn() })),
      createStereoPanner: vi.fn(() => ({ pan: makeParam(0), connect: vi.fn(), disconnect: vi.fn() })),
      createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
      createBuffer: vi.fn((ch: number, len: number, sr: number) => {
        const data = Array.from({ length: ch }, () => new Float32Array(len));
        return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (c: number) => data[c] };
      }),
      createBufferSource: vi.fn(() => {
        const src = {
          buffer: null,
          loop: false,
          playbackRate: makeParam(1),
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          onended: null as (() => void) | null,
        };
        dsSources.push(src);
        return src;
      }),
    });

    const engine = new ThreeLayerAudioEngine();
    const dsCtx = makeCtx();
    engine.dsCtx = dsCtx as unknown as AudioContext;
    engine.dsMode = 'companion';
    engine.dsMaxChannelCount = 4;
    (engine as unknown as { dsChGains: unknown[] }).dsChGains = [0, 1, 2, 3].map(() => dsCtx.createGain());

    const bank = createSampleBank(engine);
    await bank.loadSample('step', createTactileBuffer('footstep_ice'));

    let seats: Array<string | null> = ['gp-0', 'gp-1'];
    const host = createGameHost({
      gameId: 'duel',
      locale: 'en',
      getPlayerSeats: () => seats,
      hub: { audio: engine, samples: bank, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });

    const p2 = host.sdk.players.get(1);
    const p2Vcm = p2.audio.playSample('step', { route: 'vcm' });
    expect(p2Vcm.active).toBe(false);
    expect(dsSources).toHaveLength(0);
    expect(p2Effect).toHaveBeenCalledTimes(1);
    expect(p1Effect).not.toHaveBeenCalled();

    // Unassigned seat is a safe no-op
    seats = ['gp-0', null];
    expect(p2.audio.playSample('step', { route: 'vcm' }).active).toBe(false);

    // P1 seated still reaches P1's bound DualSense 4ch audio
    const p1Vcm = host.sdk.players.get(0).audio.playSample('step', { route: 'vcm' });
    expect(p1Vcm.active).toBe(true);
    expect(dsSources).toHaveLength(1);

    host.dispose();
    bank.dispose();
  });
  it('createGameHost keeps PC-bus audio audible for an empty seat while controller outputs stay inert', () => {
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    const audioSink = {
      dsMode: 'none' as const,
      dsMaxChannelCount: 0,
      playHapticPulse: vi.fn(),
      playHapticSweep: vi.fn(),
      createContinuous: vi.fn(() => ({ update: vi.fn(), stop: vi.fn() })),
      playComboPreset: vi.fn(),
      playPcTone: vi.fn(),
      playPcNoiseBurst: vi.fn(),
      playControllerSpeakerTone: vi.fn(),
    };
    const activeHandle = { active: true, update: vi.fn(), stop: vi.fn() };
    const samples = {
      loadSample: vi.fn(async () => true),
      hasSample: vi.fn(() => true),
      unloadSample: vi.fn(),
      playSample: vi.fn(() => activeHandle),
    };
    const host = createGameHost({
      gameId: 'duel',
      locale: 'en',
      getPlayerSeats: () => [null, null],
      hub: { audio: audioSink, samples, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });
    const p2 = host.sdk.players.get(1);

    p2.audio.playPcTone({ freqHz: 440, durationMs: 50, intensity: 0.3 });
    p2.audio.playPcNoise({ durationMs: 40, intensity: 0.2 });
    expect(audioSink.playPcTone).toHaveBeenCalledTimes(1);
    expect(audioSink.playPcNoiseBurst).toHaveBeenCalledTimes(1);

    p2.audio.playControllerSpeakerTone({ freqHz: 880, durationMs: 50, intensity: 0.5 });
    expect(audioSink.playControllerSpeakerTone).not.toHaveBeenCalled();

    // 'pc' plays as-is; 'quad' / 'speaker' are downmixed to the PC bus; 'vcm' is dropped. No fallback haptics.
    expect(p2.audio.playSample('hit', { route: 'pc', gain: 0.6 }).active).toBe(true);
    expect(p2.audio.playSample('hit', { route: 'quad', gain: 0.8 }).active).toBe(true);
    expect(p2.audio.playSample('hit', { route: 'speaker' }).active).toBe(true);
    expect(p2.audio.playSample('hit', { route: 'vcm' }).active).toBe(false);
    expect(samples.playSample.mock.calls.map((c) => (c as unknown[])[1])).toEqual([
      { route: 'pc', gain: 0.6 },
      { route: 'pc', gain: 0.4 },
      { route: 'pc', gain: 0.85 * 0.45 },
    ]);
    expect(audioSink.playHapticPulse).not.toHaveBeenCalled();

    host.dispose();
  });
});
