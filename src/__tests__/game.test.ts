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

  it('caches localStorage best score in memory so repeated reads do not hit storage I/O', () => {
    const store = new Map<string, string>([['gamepadly:best:cached', '42']]);
    const getItem = vi.fn((k: string) => store.get(k) ?? null);
    const setItem = vi.fn((k: string, v: string) => {
      store.set(k, v);
    });
    vi.stubGlobal('localStorage', {
      getItem,
      setItem,
      removeItem: (k: string) => store.delete(k),
    });

    const host = createGameHost({
      gameId: 'cached',
      locale: 'en',
      hub: { autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });

    expect(host.sdk.storage.getBestScore()).toBe(42);
    expect(host.sdk.storage.getBestScore()).toBe(42);
    expect(host.sdk.storage.getBestScore()).toBe(42);
    expect(getItem).toHaveBeenCalledTimes(1);

    // Non-improving score does not write to storage
    host.sdk.storage.saveBestScore(30);
    expect(setItem).not.toHaveBeenCalled();

    // New record updates both cache and localStorage without extra getItem calls
    host.sdk.storage.saveBestScore(88.6);
    expect(setItem).toHaveBeenCalledWith('gamepadly:best:cached', '89');
    expect(host.sdk.storage.getBestScore()).toBe(89);
    expect(getItem).toHaveBeenCalledTimes(1);

    // Non-finite or negative values must never poison cache or localStorage
    setItem.mockClear();
    host.sdk.storage.saveBestScore(Number.NaN);
    host.sdk.storage.saveBestScore(Number.POSITIVE_INFINITY);
    host.sdk.storage.saveBestScore(Number.NEGATIVE_INFINITY);
    host.sdk.storage.saveBestScore(-100);
    expect(setItem).not.toHaveBeenCalled();
    expect(host.sdk.storage.getBestScore()).toBe(89);

    host.dispose();

    // Corrupted pre-existing storage values sanitize cleanly to 0 instead of poisoning future saves
    store.set('gamepadly:best:corrupted', 'Infinity');
    const hostCorrupt = createGameHost({
      gameId: 'corrupted',
      locale: 'en',
      hub: { autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });
    expect(hostCorrupt.sdk.storage.getBestScore()).toBe(0);
    hostCorrupt.sdk.storage.saveBestScore(15);
    expect(hostCorrupt.sdk.storage.getBestScore()).toBe(15);
    expect(store.get('gamepadly:best:corrupted')).toBe('15');
    hostCorrupt.dispose();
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

  it('createGameHost neutralizes input and silences Xbox rumble/haptics when the window blurs or hides', () => {
    const winTarget = new EventTarget();
    const docTarget = new EventTarget();
    let focused = true;
    const doc = {
      hidden: false,
      hasFocus: () => focused,
      addEventListener: docTarget.addEventListener.bind(docTarget),
      removeEventListener: docTarget.removeEventListener.bind(docTarget),
    };
    vi.stubGlobal('window', {
      addEventListener: winTarget.addEventListener.bind(winTarget),
      removeEventListener: winTarget.removeEventListener.bind(winTarget),
    });
    vi.stubGlobal('document', doc);

    const playEffect = vi.fn(async () => 'complete');
    const resetActuator = vi.fn(async () => 'complete');
    const pad = {
      index: 0,
      id: 'Xbox Wireless Controller (Vendor: 045e Product: 0b13)',
      connected: true,
      axes: [0.85, -0.6, 0, 0],
      buttons: Array.from({ length: 18 }, (_, i) => ({
        pressed: i === 0,
        touched: i === 0,
        value: i === 0 ? 1 : 0,
      })),
      vibrationActuator: {
        effects: ['dual-rumble', 'trigger-rumble'],
        playEffect,
        reset: resetActuator,
      },
    };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });

    const continuousUpdate = vi.fn();
    const continuousStop = vi.fn();
    const sampleStop = vi.fn();
    const audioSink = {
      dsMode: 'none' as const,
      dsMaxChannelCount: 0,
      playHapticPulse: vi.fn(),
      playHapticSweep: vi.fn(),
      createContinuous: vi.fn(() => ({ update: continuousUpdate, stop: continuousStop })),
      playComboPreset: vi.fn(),
      playPcTone: vi.fn(),
      playPcNoiseBurst: vi.fn(),
      playControllerSpeakerTone: vi.fn(),
    };
    const samples = {
      loadSample: vi.fn(async () => true),
      hasSample: vi.fn(() => true),
      unloadSample: vi.fn(),
      playSample: vi.fn(() => ({ active: true, update: vi.fn(), stop: sampleStop })),
    };

    const host = createGameHost({
      gameId: 'cosmo-bot',
      locale: 'en',
      tabChannelName: false,
      hub: { audio: audioSink, samples, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });

    const onCap = vi.fn();
    host.sdk.onCapabilitiesChange(onCap);

    // Active foreground window reads live stick/buttons and drives Xbox trigger-rumble
    const fgState = host.sdk.input.getState();
    expect(fgState.connected).toBe(true);
    expect(fgState.lx).toBeCloseTo(0.85);
    expect(fgState.buttons.cross).toBe(true);

    const cont = host.sdk.haptics.createContinuous('gravel');
    cont.update({ intensity: 0.7, speed: 0.5 });
    const playingSample = host.sdk.audio.playSample('step', {
      route: 'quad',
      fallbackHaptic: { freqHz: 140, durationMs: 36, intensity: 0.35 },
    });
    expect(playingSample.active).toBe(true);
    expect(playEffect).toHaveBeenCalledTimes(1);

    // Switch focus to another window (e.g. /xbox-controller-tester): blur silences everything
    focused = false;
    winTarget.dispatchEvent(new Event('blur'));

    expect(continuousUpdate).toHaveBeenLastCalledWith({ intensity: 0, speed: 0 });
    expect(sampleStop).toHaveBeenCalledTimes(1);
    expect(resetActuator).toHaveBeenCalledTimes(1);

    // Background polling receives neutral sticks/buttons (still marked connected so HUD won't flicker)
    const bgState = host.sdk.input.getState();
    expect(bgState.connected).toBe(true);
    expect(bgState.mapping).toBe('standard');
    expect(bgState.lx).toBe(0);
    expect(bgState.ly).toBe(0);
    expect(bgState.buttons.cross).toBe(false);

    // All output attempts while unfocused are dropped
    playEffect.mockClear();
    host.sdk.haptics.pulse({ freqHz: 140, durationMs: 40, intensity: 0.5 });
    host.sdk.haptics.rumble({ weak: 0.5, strong: 0.5, durationMs: 80 });
    host.sdk.triggers.pulseImpulse({ left: 0.5, right: 0.5, durationMs: 60 });
    host.sdk.audio.playPcTone({ freqHz: 440, durationMs: 50 });
    const blockedSample = host.sdk.audio.playSample('step', {
      route: 'quad',
      fallbackHaptic: { freqHz: 140, durationMs: 36, intensity: 0.35 },
    });
    expect(blockedSample.active).toBe(false);
    expect(playEffect).not.toHaveBeenCalled();
    expect(audioSink.playPcTone).not.toHaveBeenCalled();

    // Return focus to the game window: inputs & haptics resume and capability listeners re-sync
    focused = true;
    winTarget.dispatchEvent(new Event('focus'));
    expect(host.isForeground()).toBe(true);
    expect(onCap).toHaveBeenCalledTimes(1);
    expect(host.sdk.input.getState().lx).toBeCloseTo(0.85);
    host.sdk.haptics.pulse({ freqHz: 140, durationMs: 40, intensity: 0.5 });
    expect(playEffect).toHaveBeenCalledTimes(1);

    // Switching away via visibilitychange and returning via tab strip (document.hasFocus() still false)
    // immediately reactivates foreground control so pure-gamepad play & controller auto-switching work.
    doc.hidden = true;
    focused = false;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(host.isForeground()).toBe(false);
    expect(host.sdk.input.getState().lx).toBe(0);

    doc.hidden = false;
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(host.isForeground()).toBe(true);
    expect(host.sdk.input.getState().lx).toBeCloseTo(0.85);

    // A transient tab-header blur right after visibilitychange must not lock out controller input
    winTarget.dispatchEvent(new Event('blur'));
    expect(host.isForeground()).toBe(true);
    expect(host.sdk.input.getState().lx).toBeCloseTo(0.85);

    host.dispose();
  });

  it('createGameHost yields on peer claim and reactivates immediately on peer release without a click', () => {
    const winTarget = new EventTarget();
    const docTarget = new EventTarget();
    const doc = {
      hidden: false,
      hasFocus: () => true,
      addEventListener: docTarget.addEventListener.bind(docTarget),
      removeEventListener: docTarget.removeEventListener.bind(docTarget),
    };
    vi.stubGlobal('window', {
      addEventListener: winTarget.addEventListener.bind(winTarget),
      removeEventListener: winTarget.removeEventListener.bind(winTarget),
    });
    vi.stubGlobal('document', doc);

    const channels = new Set<FakeChannel>();
    class FakeChannel extends EventTarget {
      readonly name: string;
      closed = false;
      constructor(name: string) {
        super();
        this.name = name;
        channels.add(this);
      }
      postMessage(data: unknown) {
        for (const peer of channels) {
          if (peer !== this && !peer.closed && peer.name === this.name) {
            peer.dispatchEvent(new MessageEvent('message', { data }));
          }
        }
      }
      close() {
        this.closed = true;
        channels.delete(this);
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);

    const playEffect = vi.fn(async () => 'complete');
    const resetActuator = vi.fn(async () => 'complete');
    const pad = {
      index: 0,
      id: 'Xbox Wireless Controller (Vendor: 045e Product: 0b13)',
      connected: true,
      axes: [0.9, 0.2, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: {
        effects: ['dual-rumble', 'trigger-rumble'],
        playEffect,
        reset: resetActuator,
      },
    };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });

    const host = createGameHost({
      gameId: 'vault-cracker',
      locale: 'en',
      hub: { autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });

    expect(host.isForeground()).toBe(true);
    host.sdk.haptics.pulse({ freqHz: 180, durationMs: 30, intensity: 0.4 });
    expect(playEffect).toHaveBeenCalledTimes(1);

    // Another tab (e.g. /xbox-controller-tester) claims ownership even without blur/hidden firing
    const otherTabChannel = new FakeChannel('gamepadly:active-tab');
    otherTabChannel.postMessage({ type: 'claim', tabId: 'tester-tab-other' });

    expect(host.isForeground()).toBe(false);
    expect(resetActuator).toHaveBeenCalledTimes(1);
    expect(host.sdk.input.getState().lx).toBe(0);

    playEffect.mockClear();
    host.sdk.haptics.pulse({ freqHz: 180, durationMs: 30, intensity: 0.4 });
    expect(playEffect).not.toHaveBeenCalled();

    // When the tester tab hides/closes and broadcasts 'release', the visible game tab wakes immediately
    // without requiring the player to click inside the game canvas.
    otherTabChannel.postMessage({ type: 'release', tabId: 'tester-tab-other' });
    expect(host.isForeground()).toBe(true);
    expect(host.sdk.input.getState().lx).toBeCloseTo(0.9);

    // If the game tab itself is hidden, a peer release must NOT wake it
    otherTabChannel.postMessage({ type: 'claim', tabId: 'tester-tab-other' });
    doc.hidden = true;
    otherTabChannel.postMessage({ type: 'release', tabId: 'tester-tab-other' });
    expect(host.isForeground()).toBe(false);

    otherTabChannel.close();
    host.dispose();
    expect(channels.size).toBe(0);
  });

  it('createMockGameSDK supports explicit tier overrides and returns accurate HapticRouteTier values', () => {
    const dsHid = createMockGameSDK({
      gameId: 'mock-test',
      locale: 'en',
      players: [{ brand: 'sony', tier: 'dualsense_hid_only' }],
    });
    expect(dsHid.getCapabilities().tier).toBe('dualsense_hid_only');
    expect(dsHid.input.getState().mapping).toBe('hid');
    expect(dsHid.input.getState().isDualSense).toBe(true);
    expect(dsHid.getCapabilities().hasAdaptiveTriggers).toBe(true);
    expect(dsHid.getCapabilities().has4ChHaptics).toBe(false);
    expect(dsHid.haptics.playPreset('recoil')).toBe('dual_rumble');

    const xbox = createMockGameSDK({
      gameId: 'mock-test',
      locale: 'en',
      players: [{ tier: 'xbox_impulse' }],
    });
    expect(xbox.getCapabilities().tier).toBe('xbox_impulse');
    expect(xbox.input.getState().mapping).toBe('standard');
    expect(xbox.input.getState().isDualSense).toBe(false);
    expect(xbox.getCapabilities().hasImpulseTriggers).toBe(true);
    expect(xbox.haptics.playPreset('recoil')).toBe('impulse_triggers');

    const sw = createMockGameSDK({
      gameId: 'mock-test',
      locale: 'en',
      players: [{ tier: 'switch_pro_hid' }],
    });
    expect(sw.haptics.playPreset('recoil')).toBe('hd_rumble');
  });
});
