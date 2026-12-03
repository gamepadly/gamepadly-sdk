/**
 * Reference `GameSDK` host built on `createGamepadly()`.
 *
 * Use it to run Gamepadly-contract mini-games on your own page. A host app usually keeps one
 * long-lived controller manager / audio engine and creates one game host per mounted game.
 */
import {
  applyDeadzone,
  createEmptyInput,
  type UnifiedInputState,
} from '../hid/index.js';
import type { ContinuousHapticHandle } from '../haptics/router.js';
import { NOOP_SAMPLE_HANDLE } from '../haptics/samples.js';
import {
  createGamepadly,
  toPcBusSampleOptions,
  type CapabilitiesChangeEvent,
  type GamepadlyHub,
  type GamepadlyHubOptions,
  type PlayerHandle,
} from '../hub.js';
import { createMicBlowSensor, type MicBlowSensor } from '../mic/blow.js';
import type { GameSDK, GameStorage } from './types.js';

export interface GameHostOptions<TLocale extends string = string> {
  gameId: string;
  locale: TLocale;
  /**
   * Options for the game-scoped hub. Pass a shared `hid` (and `audio` / `samples`) from your app and
   * set `autoHotplug: false` / `autoEmergencyReset: false` if the app already manages those.
   */
  hub?: GamepadlyHubOptions;
  /**
   * Optional live multiplayer seat map (`[slotIdForP1, slotIdForP2, ...]`). When provided,
   * `sdk.players.get(seatIndex)` follows `seats[seatIndex]` (an idle handle while it is `null`).
   */
  getPlayerSeats?: () => ReadonlyArray<string | null>;
  /** Best-score storage. Defaults to `localStorage` under `${storageKeyPrefix}${gameId}`. */
  storage?: GameStorage;
  /** Key prefix for the default `localStorage` storage. Default `'gamepadly:best:'`. */
  storageKeyPrefix?: string;
  /**
   * Hide the manager's synthesized keyboard-fallback state from games (default `true`), so each
   * game's own `createActions()` keyboard bindings stay the single source of keyboard input.
   */
  isolateKeyboardFallback?: boolean;
  /** Mark the SDK as a static preview render (`sdk.showcase`). */
  showcase?: boolean;
}

export interface GameHost<TLocale extends string = string> {
  readonly sdk: GameSDK<TLocale>;
  /** The game-scoped hub (for host UI such as connect buttons; games only see `sdk`). */
  readonly hub: GamepadlyHub;
  /** Re-notifies `onCapabilitiesChange` subscribers after seat assignments change. */
  notifyPlayerSeatsChanged(): void;
  /** Stops mic sensors, haptics, triggers and samples started by the game, then frees listeners. */
  dispose(): void;
}

const NOOP_CONTINUOUS_HANDLE: ContinuousHapticHandle = {
  update() {},
  stop() {},
};

/** `localStorage`-backed best score that silently degrades when storage is unavailable. */
export function createLocalBestScoreStorage(key: string): GameStorage {
  return {
    getBestScore: () => {
      if (typeof localStorage === 'undefined') return 0;
      try {
        const raw = localStorage.getItem(key);
        return raw ? Number(raw) || 0 : 0;
      } catch {
        return 0;
      }
    },
    saveBestScore: (score: number) => {
      if (typeof localStorage === 'undefined') return;
      try {
        const prev = Number(localStorage.getItem(key) || 0);
        if (score > prev) localStorage.setItem(key, String(Math.round(score)));
      } catch {
        // ignore storage errors (private mode, quota, blocked site data)
      }
    },
  };
}

export function createGameHost<TLocale extends string = string>(
  opts: GameHostOptions<TLocale>
): GameHost<TLocale> {
  const { gameId, locale, getPlayerSeats } = opts;
  const hub = createGamepadly(opts.hub);
  const active = hub.active;

  const idleKeyboardState = createEmptyInput();
  idleKeyboardState.source = 'keyboard_mouse';
  idleKeyboardState.deviceName = 'Keyboard & Mouse';
  idleKeyboardState.identity = {
    brand: 'none',
    model: 'none',
    displayName: 'Keyboard & Mouse',
    rawId: '',
    transport: 'disconnected',
    source: 'keyboard_mouse',
  };
  const idleDisconnectedState = createEmptyInput();

  const sanitizeInput =
    opts.isolateKeyboardFallback === false
      ? (st: UnifiedInputState) => st
      : (st: UnifiedInputState): UnifiedInputState =>
          st.source === 'keyboard_mouse' ? idleKeyboardState : st;

  const slotHandleCache = new Map<string, PlayerHandle>();
  const getCachedSlotHandle = (slotId: string): PlayerHandle => {
    let h = slotHandleCache.get(slotId);
    if (!h) {
      h = hub.player(slotId);
      slotHandleCache.set(slotId, h);
    }
    return h;
  };

  const unassignedHandle = hub.player('__unassigned_seat__');
  const createDynamicSeatHandle = (seatIndex: number): PlayerHandle => {
    const resolveHandle = (): PlayerHandle | null => {
      const seats = getPlayerSeats?.();
      if (!seats) return hub.player(seatIndex);
      const slotId = seats[seatIndex] ?? null;
      return slotId ? getCachedSlotHandle(slotId) : null;
    };

    return {
      getSlotId: () => resolveHandle()?.getSlotId() ?? null,
      getCapabilities: () => {
        const h = resolveHandle();
        if (h) return h.getCapabilities();
        return { ...unassignedHandle.getCapabilities(), slotId: null };
      },
      input: {
        getState: () => {
          const h = resolveHandle();
          return h ? sanitizeInput(h.input.getState()) : idleDisconnectedState;
        },
        applyDeadzone,
      },
      triggers: {
        reset: () => resolveHandle()?.triggers.reset(),
        setLeft: (effect) => resolveHandle()?.triggers.setLeft(effect),
        setRight: (effect) => resolveHandle()?.triggers.setRight(effect),
        setBoth: (left, right) => resolveHandle()?.triggers.setBoth(left, right),
        applyPreset: (presetId, side) => resolveHandle()?.triggers.applyPreset(presetId, side),
        pulseImpulse: (spec) => resolveHandle()?.triggers.pulseImpulse(spec),
      },
      haptics: {
        pulse: (spec) => resolveHandle()?.haptics.pulse(spec),
        sweep: (spec) => resolveHandle()?.haptics.sweep(spec),
        rumble: (o) => resolveHandle()?.haptics.rumble(o),
        hdRumble: (spec) => resolveHandle()?.haptics.hdRumble(spec),
        hdSequence: (steps) => resolveHandle()?.haptics.hdSequence(steps),
        playPreset: (presetId, o) => resolveHandle()?.haptics.playPreset(presetId, o),
        createContinuous: (preset) =>
          resolveHandle()?.haptics.createContinuous(preset) ?? NOOP_CONTINUOUS_HANDLE,
        playComboPreset: (presetId, pan) => resolveHandle()?.haptics.playComboPreset(presetId, pan),
        stop: () => resolveHandle()?.haptics.stop(),
      },
      // PC-bus sounds stay audible for an unassigned seat (they don't belong to a controller);
      // controller outputs (speaker tone, VCM, haptics, triggers, lightbar) stay inert.
      audio: {
        playPcTone: (spec) => (resolveHandle() ?? active).audio.playPcTone(spec),
        playPcNoise: (o) => (resolveHandle() ?? active).audio.playPcNoise(o),
        playControllerSpeakerTone: (spec) => resolveHandle()?.audio.playControllerSpeakerTone(spec),
        loadSample: (id, source) => active.audio.loadSample(id, source),
        hasSample: (id) => active.audio.hasSample(id),
        unloadSample: (id) => active.audio.unloadSample(id),
        playSample: (id, o = {}) => {
          const h = resolveHandle();
          if (h) return h.audio.playSample(id, o);
          if (o.route === 'vcm') return NOOP_SAMPLE_HANDLE;
          return active.audio.playSample(id, toPcBusSampleOptions(o));
        },
      },
      lightbar: {
        setColor: (r, g, b) => resolveHandle()?.lightbar.setColor(r, g, b),
        flash: (r, g, b, durationMs) => resolveHandle()?.lightbar.flash(r, g, b, durationMs),
      },
      createActions: (spec) => (resolveHandle() ?? active).createActions(spec),
    };
  };

  const capListeners = new Set<(event: CapabilitiesChangeEvent) => void>();
  const micSensors = new Set<MicBlowSensor>();

  const sdk: GameSDK<TLocale> = {
    gameId,
    locale,
    showcase: opts.showcase,
    getCapabilities: () => active.getCapabilities(),
    onCapabilitiesChange: (listener) => {
      capListeners.add(listener);
      const unsubHub = hub.onCapabilitiesChange(listener);
      return () => {
        capListeners.delete(listener);
        unsubHub();
      };
    },

    players: {
      getSlots: () => hub.getSlots(),
      get: (indexOrSlotId) => {
        if (typeof indexOrSlotId === 'number' && getPlayerSeats) {
          return createDynamicSeatHandle(indexOrSlotId);
        }
        return typeof indexOrSlotId === 'string'
          ? getCachedSlotHandle(indexOrSlotId)
          : hub.player(indexOrSlotId);
      },
    },

    input: {
      getState: () => sanitizeInput(active.input.getState()),
      applyDeadzone: active.input.applyDeadzone,
    },
    triggers: active.triggers,
    haptics: active.haptics,
    audio: active.audio,
    lightbar: active.lightbar,
    createActions: (spec) => active.createActions(spec),
    createMicBlowSensor: (o) => {
      const sensor = createMicBlowSensor(o);
      micSensors.add(sensor);
      return {
        start: () => sensor.start(),
        sample: (nowMs) => sensor.sample(nowMs),
        getState: () => sensor.getState(),
        stop: () => sensor.stop(),
        dispose: () => {
          micSensors.delete(sensor);
          sensor.dispose();
        },
      };
    },

    storage: opts.storage ?? createLocalBestScoreStorage(`${opts.storageKeyPrefix ?? 'gamepadly:best:'}${gameId}`),
  };

  let disposed = false;
  return {
    sdk,
    hub,
    notifyPlayerSeatsChanged: () => {
      if (disposed) return;
      const event: CapabilitiesChangeEvent = {
        slots: hub.getSlots(),
        active: active.getCapabilities(),
      };
      for (const fn of capListeners) {
        try {
          fn(event);
        } catch {
          // isolate subscriber errors
        }
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const m of micSensors) {
        try {
          m.dispose();
        } catch {
          // ignore
        }
      }
      micSensors.clear();
      capListeners.clear();
      slotHandleCache.clear();
      hub.dispose();
    },
  };
}
