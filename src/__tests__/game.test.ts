import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGameHost,
  createMockGameSDK,
  defineGame,
  type GameManifestBase,
} from '../game/index.js';
import { createMotionTracker } from '../index.js';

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
});
