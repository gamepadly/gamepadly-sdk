/**
 * Reference `GameSDK` host built on `createGamepadly()`.
 *
 * Use it to run Gamepadly-contract mini-games on your own page. A host app usually keeps one
 * long-lived controller manager / audio engine and creates one game host per mounted game.
 */
import {
  applyDeadzone,
  createEmptyInput,
  mergeVirtualInputState,
  type UnifiedInputState,
} from '../hid/index.js';
import type { ContinuousHapticHandle } from '../haptics/router.js';
import { stopMobileVibrate } from '../haptics/mobileVibrate.js';
import { NOOP_SAMPLE_HANDLE, type SamplePlaybackHandle } from '../haptics/samples.js';
import {
  computeCapabilities,
  createGamepadly,
  toPcBusSampleOptions,
  type CapabilitiesChangeEvent,
  type GamepadlyHub,
  type GamepadlyHubOptions,
  type PlayerHandle,
} from '../hub.js';
import { createMicBlowSensor, type MicBlowSensor } from '../mic/blow.js';
import { createTabActivityGate } from './tabActivity.js';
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
  /**
   * Neutralize controller inputs and mute haptics, triggers, lightbar and audio whenever the tab
   * is hidden, loses window focus, or yields to another same-origin tab (default `true`;
   * automatically `false` when `showcase: true`). Prevents a background or split-screen game
   * window from reading gamepad sticks/buttons and vibrating the controller while the user works
   * in another tab or window.
   */
  pauseWhenUnfocused?: boolean;
  /**
   * Same-origin `BroadcastChannel` name used to coordinate active controller ownership across tabs
   * (default `'gamepadly:active-tab'`). Pass `false` to disable cross-tab BroadcastChannel gating.
   */
  tabChannelName?: string | false;
}

export interface GameHost<TLocale extends string = string> {
  readonly sdk: GameSDK<TLocale>;
  /** The game-scoped hub (for host UI such as connect buttons; games only see `sdk`). */
  readonly hub: GamepadlyHub;
  /** Whether this game host currently owns foreground controller input & haptics. */
  isForeground(): boolean;
  /** Re-notifies `onCapabilitiesChange` subscribers after seat assignments change. */
  notifyPlayerSeatsChanged(): void;
  /** Stops mic sensors, haptics, triggers and samples started by the game, then frees listeners. */
  dispose(): void;
}

const NOOP_CONTINUOUS_HANDLE: ContinuousHapticHandle = {
  update() {},
  stop() {},
};

function neutralizeInput(st: UnifiedInputState): UnifiedInputState {
  const neutral = createEmptyInput();
  neutral.connected = st.connected;
  neutral.source = st.source;
  neutral.mapping = st.mapping;
  neutral.deviceName = st.deviceName;
  neutral.isDualSense = st.isDualSense;
  neutral.identity = st.identity;
  neutral.battery = st.battery;
  neutral.observedReportHz = st.observedReportHz;
  return neutral;
}

/** `localStorage`-backed best score with an in-memory cache (zero hot-loop storage I/O). */
export function createLocalBestScoreStorage(key: string): GameStorage {
  let cachedBest: number | null = null;

  const readBest = (): number => {
    if (cachedBest !== null) return cachedBest;
    if (typeof localStorage === 'undefined') {
      cachedBest = 0;
      return 0;
    }
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? Number(raw) : 0;
      cachedBest = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      cachedBest = 0;
    }
    return cachedBest;
  };

  return {
    getBestScore: readBest,
    saveBestScore: (score: number) => {
      if (!Number.isFinite(score)) return;
      const rounded = Math.round(score);
      const prev = readBest();
      if (rounded <= prev) return;
      cachedBest = rounded;
      if (typeof localStorage === 'undefined') return;
      try {
        localStorage.setItem(key, String(rounded));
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
  const rawActive = hub.active;
  const gateOnFocus = opts.pauseWhenUnfocused ?? !opts.showcase;
  const tabGate = createTabActivityGate({
    enabled: gateOnFocus,
    channelName: opts.tabChannelName,
  });

  let foreground = tabGate.isActive();
  let disposed = false;
  let touchedHardware = false;

  const continuousHandles = new Set<ContinuousHapticHandle>();
  const sampleHandles = new Set<SamplePlaybackHandle>();
  const capListeners = new Set<(event: CapabilitiesChangeEvent) => void>();
  const micSensors = new Set<MicBlowSensor>();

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

  const readGatedInput = (st: UnifiedInputState): UnifiedInputState => {
    const clean = sanitizeInput(st);
    return foreground ? clean : neutralizeInput(clean);
  };

  const trackSample = (raw: SamplePlaybackHandle): SamplePlaybackHandle => {
    for (const h of sampleHandles) {
      if (!h.active) sampleHandles.delete(h);
    }
    if (!raw.active) return raw;
    const wrapped: SamplePlaybackHandle = {
      get active() {
        return !disposed && raw.active;
      },
      update: (p) => {
        if (!disposed && foreground) raw.update(p);
      },
      stop: (fadeOutMs) => {
        sampleHandles.delete(wrapped);
        raw.stop(fadeOutMs);
      },
    };
    sampleHandles.add(wrapped);
    return wrapped;
  };

  const wrapPlayerHandle = (raw: PlayerHandle): PlayerHandle => ({
    getSlotId: () => raw.getSlotId(),
    getCapabilities: () => raw.getCapabilities(),
    input: {
      getState: () => readGatedInput(raw.input.getState()),
      applyDeadzone: raw.input.applyDeadzone,
    },
    triggers: {
      reset: () => {
        if (!foreground) return;
        raw.triggers.reset();
      },
      setLeft: (effect) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.triggers.setLeft(effect);
      },
      setRight: (effect) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.triggers.setRight(effect);
      },
      setBoth: (left, right) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.triggers.setBoth(left, right);
      },
      applyPreset: (presetId, side) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.triggers.applyPreset(presetId, side);
      },
      pulseImpulse: (spec) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.triggers.pulseImpulse(spec);
      },
    },
    haptics: {
      pulse: (spec) => {
        if (!foreground) return 'none';
        touchedHardware = true;
        return raw.haptics.pulse(spec);
      },
      sweep: (spec) => {
        if (!foreground) return 'none';
        touchedHardware = true;
        return raw.haptics.sweep(spec);
      },
      rumble: (o) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.haptics.rumble(o);
      },
      hdRumble: (spec) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.haptics.hdRumble(spec);
      },
      hdSequence: (steps) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.haptics.hdSequence(steps);
      },
      playPreset: (presetId, o) => {
        if (!foreground) return 'none';
        touchedHardware = true;
        return raw.haptics.playPreset(presetId, o);
      },
      createContinuous: (preset) => {
        const handle = raw.haptics.createContinuous(preset);
        const tracked: ContinuousHapticHandle = {
          update: (p) => {
            if (!foreground || disposed) return;
            if ((p.intensity ?? 0) > 0) touchedHardware = true;
            handle.update(p);
          },
          stop: () => {
            continuousHandles.delete(handle);
            handle.stop();
          },
        };
        continuousHandles.add(handle);
        if (!foreground) handle.update({ intensity: 0, speed: 0 });
        return tracked;
      },
      playComboPreset: (presetId, pan) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.haptics.playComboPreset(presetId, pan);
      },
      stop: () => raw.haptics.stop(),
    },
    audio: {
      playPcTone: (spec) => {
        if (!foreground) return;
        raw.audio.playPcTone(spec);
      },
      playPcNoise: (o) => {
        if (!foreground) return;
        raw.audio.playPcNoise(o);
      },
      playControllerSpeakerTone: (spec) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.audio.playControllerSpeakerTone(spec);
      },
      loadSample: (id, source) => raw.audio.loadSample(id, source),
      hasSample: (id) => raw.audio.hasSample(id),
      unloadSample: (id) => raw.audio.unloadSample(id),
      playSample: (id, o = {}) => {
        if (!foreground) return NOOP_SAMPLE_HANDLE;
        const route = o.route ?? 'pc';
        if (route !== 'pc') touchedHardware = true;
        return trackSample(raw.audio.playSample(id, o));
      },
    },
    lightbar: {
      setColor: (r, g, b) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.lightbar.setColor(r, g, b);
      },
      flash: (r, g, b, durationMs) => {
        if (!foreground) return;
        touchedHardware = true;
        raw.lightbar.flash(r, g, b, durationMs);
      },
    },
    createActions: (spec) => raw.createActions(spec),
  });

  const active = wrapPlayerHandle(rawActive);

  const slotHandleCache = new Map<string, PlayerHandle>();
  const getCachedSlotHandle = (slotId: string): PlayerHandle => {
    let h = slotHandleCache.get(slotId);
    if (!h) {
      h = wrapPlayerHandle(hub.player(slotId));
      slotHandleCache.set(slotId, h);
    }
    return h;
  };

  const readVirtualSnapshot = (consumeLatch: boolean) => {
    const src = hub.hid.getVirtualInputSource();
    if (!src) return null;
    if (!consumeLatch && typeof src.peekSnapshot === 'function') return src.peekSnapshot();
    return src.getSnapshot();
  };

  const unassignedHandle = hub.player('__unassigned_seat__');
  const createDynamicSeatHandle = (seatIndex: number): PlayerHandle => {
    const resolveHandle = (): PlayerHandle | null => {
      const seats = getPlayerSeats?.();
      if (!seats) return wrapPlayerHandle(hub.player(seatIndex));
      const slotId = seats[seatIndex] ?? null;
      return slotId ? getCachedSlotHandle(slotId) : null;
    };

    const resolveHapticHandle = (): PlayerHandle | null => {
      const h = resolveHandle();
      if (h) return h;
      // When no physical controller is connected, P1 (seat 0) shares the active mobile/virtual fallback path.
      if (seatIndex === 0 && hub.getSlots().length === 0) return active;
      return null;
    };

    return {
      getSlotId: () => resolveHandle()?.getSlotId() ?? null,
      getCapabilities: () => {
        const h = resolveHandle();
        if (h) return h.getCapabilities();
        if (seatIndex === 0) {
          return computeCapabilities(hub.hid, null, '__unassigned_seat__', false, false, true);
        }
        return { ...unassignedHandle.getCapabilities(), slotId: null };
      },
      input: {
        getState: () => {
          const h = resolveHandle();
          if (h) {
            const st = h.input.getState();
            if (seatIndex === 0) {
              const merged = mergeVirtualInputState(st, readVirtualSnapshot(foreground));
              return foreground ? merged : neutralizeInput(merged);
            }
            return st;
          }
          if (seatIndex === 0) {
            const merged = mergeVirtualInputState(idleDisconnectedState, readVirtualSnapshot(foreground));
            return foreground ? merged : neutralizeInput(merged);
          }
          return idleDisconnectedState;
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
        pulse: (spec) => resolveHapticHandle()?.haptics.pulse(spec) ?? 'none',
        sweep: (spec) => resolveHapticHandle()?.haptics.sweep(spec) ?? 'none',
        rumble: (o) => resolveHapticHandle()?.haptics.rumble(o),
        hdRumble: (spec) => resolveHapticHandle()?.haptics.hdRumble(spec),
        hdSequence: (steps) => resolveHapticHandle()?.haptics.hdSequence(steps),
        playPreset: (presetId, o) => resolveHapticHandle()?.haptics.playPreset(presetId, o) ?? 'none',
        createContinuous: (preset) =>
          resolveHandle()?.haptics.createContinuous(preset) ?? NOOP_CONTINUOUS_HANDLE,
        playComboPreset: (presetId, pan) => resolveHapticHandle()?.haptics.playComboPreset(presetId, pan),
        stop: () => resolveHapticHandle()?.haptics.stop(),
      },
      // PC-bus sounds stay audible for an unassigned seat (they don't belong to a controller);
      // controller outputs (speaker tone, VCM, haptics, triggers, lightbar) stay inert, except P1's
      // mobile vibration fallback when no physical controller is connected.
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
          if (seatIndex === 0 && hub.getSlots().length === 0 && (o.route === 'vcm' || o.route === 'quad')) {
            return active.audio.playSample(id, o);
          }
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

  const emitCapabilitiesChange = () => {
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
  };

  const silenceOnBackground = () => {
    for (const h of continuousHandles) {
      try {
        h.update({ intensity: 0, speed: 0 });
      } catch {
        // ignore
      }
    }
    for (const s of sampleHandles) {
      try {
        s.stop(25);
      } catch {
        // ignore
      }
    }
    sampleHandles.clear();
    if (touchedHardware) {
      touchedHardware = false;
      // resetTriggers() already stops Gamepad rumble and Switch Pro HD Rumble internally.
      hub.hid.resetTriggers().catch(() => {});
    }
    stopMobileVibrate();
  };

  const unsubGate = tabGate.subscribe((next) => {
    if (disposed || next === foreground) return;
    foreground = next;
    if (!foreground) {
      silenceOnBackground();
    } else {
      emitCapabilitiesChange();
    }
  });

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
        if (typeof indexOrSlotId === 'string') {
          return getCachedSlotHandle(indexOrSlotId);
        }
        return wrapPlayerHandle(hub.player(indexOrSlotId));
      },
    },

    input: active.input,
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

  return {
    sdk,
    hub,
    isForeground: () => foreground && !disposed,
    notifyPlayerSeatsChanged: emitCapabilitiesChange,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      unsubGate();
      tabGate.dispose();
      continuousHandles.clear();
      sampleHandles.clear();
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
