import { attachControllerLifecycle } from './lifecycle.js';
import { reconcileSeats, type SeatSlotCandidate } from './game/seats.js';
import {
  DualSenseControllerManager,
  applyDeadzone,
  mergeVirtualInputState,
  type CapabilityId,
  type ConnectWebHidOptions,
  type GamepadMappingRule,
  type CapabilityStatus,
  type ControllerIdentity,
  type ControllerSlotInfo,
  type SwitchHdRumbleSpec,
  type TriggerEffectSpec,
  type UnifiedInputState,
  type VirtualInputSource,
} from './hid/index.js';
import {
  TRIGGER_PRESETS,
  type TactilePresetId,
  type TriggerPresetId,
} from './haptics/presets.js';
import {
  routeHapticPulse,
  routeHapticSweep,
  routeTactilePreset,
  type ComboPresetId,
  type ContinuousHapticHandle,
  type ContinuousPreset,
  type HapticAudioSink,
  type HapticPulseSpec,
  type HapticRouteTier,
  type HapticSweepSpec,
  type ImpulseTriggerSpec,
  type NoiseBurstSpec,
  type SampleAudioSink,
  type ToneSpec,
} from './haptics/router.js';
import { stopMobileVibrate, triggerMobileVibratePulse } from './haptics/mobileVibrate.js';
import {
  createActionTracker,
  type ActionMapSpec,
  type ActionTracker,
} from './input/actions.js';
import {
  NOOP_SAMPLE_HANDLE,
  type PlaySampleOptions,
  type SamplePlaybackHandle,
  type SampleSource,
} from './haptics/samples.js';

export type HardwareTier =
  | 'dualsense_full_4ch'
  | 'dualsense_hid_only'
  | 'switch_pro_hid'
  | 'xbox_impulse'
  | 'standard_gamepad'
  | 'keyboard_mouse';

export interface PlayerCapabilities {
  slotId: string | null;
  tier: HardwareTier;
  identity: ControllerIdentity;
  matrix: Record<CapabilityId, CapabilityStatus>;
  has(cap: CapabilityId): boolean;
  hasAdaptiveTriggers: boolean;
  hasImpulseTriggers: boolean;
  hasHdRumble: boolean;
  hasDualRumble: boolean;
  has4ChHaptics: boolean;
  hasControllerSpeaker: boolean;
  hasGyro: boolean;
  hasTouchpad: boolean;
}

export interface PlayerHandle {
  /** Resolves the current physical slot ID bound to this handle, or `null` if disconnected. */
  getSlotId(): string | null;
  getCapabilities(): PlayerCapabilities;

  readonly input: {
    getState(): UnifiedInputState;
    applyDeadzone(value: number, threshold?: number): number;
  };

  readonly triggers: {
    reset(): void;
    setLeft(effect: TriggerEffectSpec): void;
    setRight(effect: TriggerEffectSpec): void;
    setBoth(left: TriggerEffectSpec, right: TriggerEffectSpec): void;
    applyPreset(presetId: TriggerPresetId, side?: 'left' | 'right' | 'both'): void;
    pulseImpulse(spec: ImpulseTriggerSpec): void;
  };

  readonly haptics: {
    pulse(spec: HapticPulseSpec): HapticRouteTier;
    sweep(spec: HapticSweepSpec): HapticRouteTier;
    rumble(opts: { weak: number; strong: number; durationMs: number }): void;
    hdRumble(spec: SwitchHdRumbleSpec): void;
    hdSequence(steps: Array<SwitchHdRumbleSpec & { delayMs: number }>): void;
    playPreset(presetId: TactilePresetId, opts?: { pan?: number; intensity?: number }): HapticRouteTier;
    createContinuous(preset: ContinuousPreset): ContinuousHapticHandle;
    playComboPreset(presetId: ComboPresetId, pan?: number): void;
    stop(): void;
  };

  readonly audio: {
    playPcTone(spec: ToneSpec): void;
    playPcNoise(opts: NoiseBurstSpec): void;
    playControllerSpeakerTone(spec: ToneSpec): void;
    loadSample(id: string, source: SampleSource): Promise<boolean>;
    hasSample(id: string): boolean;
    unloadSample(id: string): void;
    playSample(id: string, options?: PlaySampleOptions): SamplePlaybackHandle;
  };

  readonly lightbar: {
    setColor(r: number, g: number, b: number): void;
    flash(r: number, g: number, b: number, durationMs?: number): void;
  };

  /** Creates a semantic Action Map tracker scoped to this hub's disposal lifecycle. */
  createActions<TActions extends string = string, TAxes extends string = string>(
    spec: ActionMapSpec<TActions, TAxes>
  ): ActionTracker<TActions, TAxes>;
}

export interface GamepadlyHubOptions {
  /** Reuse an existing controller manager (e.g. from a host app context). */
  hid?: DualSenseControllerManager;
  /**
   * Custom layouts for controllers the browser exposes with a non-standard Gamepad API mapping
   * (check `player.input.getState().mapping === 'nonstandard'`). First matching rule wins.
   */
  gamepadMappings?: GamepadMappingRule[];
  /** Optional 3-layer audio / 4ch Link engine (from `@gamepadly/sdk/link`). */
  audio?: HapticAudioSink | null;
  /**
   * Optional 4-channel sample bank (`createSampleBank(provider)` from `@gamepadly/sdk/audio`).
   * Not needed when `audio` is created via `createLinkAudio()`, which already bundles a sample bank.
   * Controller-routed samples (`'speaker'` / `'vcm'` / `'quad'`) only reach the DualSense when
   * `audio` reports a bound 4-channel device for this player.
   */
  samples?: SampleAudioSink | null;
  /** Automatically listen for WebHID hotplug & Gamepad API connect/disconnect events. Default true. */
  autoHotplug?: boolean;
  /** Automatically attach keyboard fallback on the underlying manager when owned. Default false. */
  attachKeyboardFallback?: boolean;
  /**
   * On `pagehide` / `beforeunload`: reset triggers, rumble and HD Rumble on every controller and stop
   * continuous audio haptics. Default true.
   */
  autoEmergencyReset?: boolean;
  /** Also release the DualSense 4-channel audio output on page exit. Default false. */
  teardownAudioOnExit?: boolean;
  /** Poll interval (ms) for detecting Gamepad API capability changes. Default 250. Set 0 to disable. */
  capabilityPollMs?: number;
}

export interface CapabilitiesChangeEvent {
  slots: ControllerSlotInfo[];
  active: PlayerCapabilities;
}

export interface GamepadlyHub {
  readonly hid: DualSenseControllerManager;
  /** Connects a DualSense / Switch Pro controller via browser WebHID picker (must be called in a user gesture). */
  connectWebHID(options?: ConnectWebHidOptions): Promise<boolean>;
  /**
   * Disconnects a WebHID controller (default: the active one). With `forget: true` the browser
   * permission is revoked too, so it will not silently reconnect on the next visit.
   */
  disconnectWebHID(slotId?: string, options?: { forget?: boolean }): Promise<void>;
  /** Re-attaches previously authorized WebHID controllers with zero prompts. */
  reconnectAuthorized(): Promise<boolean>;
  /** Attaches or detaches a 3-layer audio / Link engine at runtime. */
  attachAudio(audio: HapticAudioSink | null): void;
  /** Attaches or detaches a virtual controller input source (e.g. `@gamepadly/sdk/handheld`). */
  attachVirtualInput(source: VirtualInputSource | null): () => void;
  /** Lists all deduplicated connected controllers (P1..P4). */
  getSlots(): ControllerSlotInfo[];
  /** Gets the currently active player handle (single-player convenience). */
  get active(): PlayerHandle;
  /**
   * Returns a player handle by 0-based player index (`0` = P1, `1` = P2, ... up to `3`) or explicit `slotId`.
   * If `target` is omitted or `'active'`, follows the manager's active slot.
   *
   * A numbered player keeps its controller: when another controller disconnects, connects or is
   * upgraded to WebHID, `player(1)` still reads P2's controller. When P2's controller disconnects,
   * `player(1)` reads an idle state and `getSlotId()` returns `null` until a newly connected
   * controller takes the free seat (the lowest free player number first).
   */
  player(target?: number | string): PlayerHandle;
  /** Subscribes to controller connect/disconnect, WebHID upgrade, slot switch, or 4ch audio changes. */
  onCapabilitiesChange(listener: (event: CapabilitiesChangeEvent) => void): () => void;
  /** Manually checks and emits capability changes if anything changed (useful in tests or custom loops). */
  syncCapabilities(): void;
  /** Stops all active haptics/rumble/continuous audio, resets triggers & lightbar, and frees listeners. */
  dispose(): void;
}

const NOOP_CONTINUOUS: ContinuousHapticHandle = {
  update() {},
  stop() {},
};

/** @internal shared by the hub and `createGameHost()`. */
export function computeCapabilities(
  hid: DualSenseControllerManager,
  audio: HapticAudioSink | null,
  slotId: string | undefined,
  allow4ChAudio: boolean,
  connected = true,
  includeVirtual = false
): PlayerCapabilities {
  const has4Ch = connected && allow4ChAudio && Boolean(audio && audio.dsMode !== 'none' && audio.dsMaxChannelCount >= 4);
  const hasSpk = connected && allow4ChAudio && Boolean(audio && audio.dsMode !== 'none');
  const peekVirtual = () => {
    const src = hid.getVirtualInputSource();
    if (!src) return null;
    return typeof src.peekSnapshot === 'function' ? src.peekSnapshot() : src.getSnapshot();
  };
  const baseInput = typeof hid.peekInputState === 'function' ? hid.peekInputState(slotId) : hid.getInputState(slotId);
  const input = slotId !== undefined && includeVirtual ? mergeVirtualInputState(baseInput, peekVirtual()) : baseInput;
  const matrix = hid.getCapabilityMatrixForSlot(slotId, {
    has4ChAudio: has4Ch,
    hasControllerSpeaker: hasSpk,
    includeVirtual,
  });
  const has = (cap: CapabilityId) => matrix[cap]?.availability === 'ready';

  let tier: HardwareTier = 'keyboard_mouse';
  if (has('adaptive_triggers') && has4Ch) tier = 'dualsense_full_4ch';
  else if (has('adaptive_triggers')) tier = 'dualsense_hid_only';
  else if (has('hd_rumble')) tier = 'switch_pro_hid';
  else if (has('impulse_triggers')) tier = 'xbox_impulse';
  else if (input.source === 'gamepad') tier = 'standard_gamepad';

  return {
    slotId: connected ? (slotId ?? hid.getActiveSlotId()) : null,
    tier,
    identity: input.identity,
    matrix,
    has,
    hasAdaptiveTriggers: has('adaptive_triggers'),
    hasImpulseTriggers: has('impulse_triggers'),
    hasHdRumble: has('hd_rumble'),
    hasDualRumble: has('dual_motor_rumble'),
    has4ChHaptics: has4Ch,
    hasControllerSpeaker: hasSpk,
    hasGyro: has('gyro'),
    hasTouchpad: has('touchpad'),
  };
}

function buildCapabilitySignature(slots: ControllerSlotInfo[], active: PlayerCapabilities): string {
  const slotSig = slots
    .map((s) => `${s.id}:${s.source}:${s.identity.model}:${s.identity.displayName}:${s.identity.transport}`)
    .join(',');
  return [
    slotSig,
    active.slotId ?? '',
    active.tier,
    active.identity.brand,
    active.identity.rawId,
    active.hasAdaptiveTriggers ? 1 : 0,
    active.hasImpulseTriggers ? 1 : 0,
    active.hasHdRumble ? 1 : 0,
    active.has4ChHaptics ? 1 : 0,
    active.hasControllerSpeaker ? 1 : 0,
    active.hasGyro ? 1 : 0,
  ].join('|');
}

/**
 * Options that move a controller-routed sample (`'speaker'` / `'quad'`) onto the PC bus at a reduced
 * gain, for players that do not own the bound DualSense audio device. `'pc'` passes through unchanged;
 * callers drop `'vcm'` (voice-coil only) samples themselves.
 * @internal shared by the hub and `createGameHost()`.
 */
export function toPcBusSampleOptions(opts: PlaySampleOptions): PlaySampleOptions {
  const route = opts.route ?? 'pc';
  if (route === 'pc') return opts;
  return { ...opts, route: 'pc', gain: (opts.gain ?? 0.85) * (route === 'speaker' ? 0.45 : 0.5) };
}

/** Numbered player handles (`hub.player(0)` .. `hub.player(3)`). */
const MAX_PLAYERS = 4;

export function createGamepadly(options: GamepadlyHubOptions = {}): GamepadlyHub {
  const ownsHid = !options.hid;
  const hid = options.hid ?? new DualSenseControllerManager({ gamepadMappings: options.gamepadMappings });
  if (options.hid && options.gamepadMappings) options.hid.setGamepadMappings(options.gamepadMappings);
  let audio: HapticAudioSink | null = options.audio ?? null;
  const samples: SampleAudioSink | null = options.samples ?? null;
  let disposed = false;

  const continuousHandles = new Set<ContinuousHapticHandle>();
  const sampleHandles = new Set<SamplePlaybackHandle>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const trackers = new Set<ActionTracker<string, string>>();
  const capListeners = new Set<(event: CapabilitiesChangeEvent) => void>();

  if (options.attachKeyboardFallback && ownsHid) {
    hid.attachKeyboardFallback();
  }

  // Numbered players keep their controller while others connect, disconnect or upgrade to WebHID:
  // `player(1)` stays P2's controller when P1 unplugs, and P1's seat is refilled by the next
  // controller that connects. Seats follow a controller across a Gamepad API -> WebHID upgrade.
  let seats: Array<string | null> = [];
  let seatSlots: SeatSlotCandidate[] = [];
  let seatSig: string | null = null;
  const syncSeats = (slots = hid.getConnectedControllers()): ReadonlyArray<string | null> => {
    const sig = slots.map((s) => s.id).join('|');
    if (sig !== seatSig) {
      const next = slots.map((s) => ({ id: s.id, brand: s.identity.brand }));
      seats = reconcileSeats(seats, seatSlots, next, MAX_PLAYERS);
      seatSlots = next;
      seatSig = sig;
    }
    return seats;
  };
  syncSeats();

  let lastCapSig = '';
  const syncCapabilities = () => {
    if (disposed) return;
    const slots = hid.getConnectedControllers();
    syncSeats(slots);
    const active = computeCapabilities(hid, audio, undefined, true);
    const nextSig = buildCapabilitySignature(slots, active);
    if (nextSig === lastCapSig) return;
    lastCapSig = nextSig;
    for (const fn of capListeners) {
      try {
        fn({ slots, active });
      } catch {
        // isolate subscriber errors
      }
    }
  };

  // Seed initial signature so future diffs fire cleanly
  lastCapSig = buildCapabilitySignature(
    hid.getConnectedControllers(),
    computeCapabilities(hid, audio, undefined, true)
  );

  const detachLifecycle = attachControllerLifecycle(hid, {
    autoHotplug: options.autoHotplug,
    detachHotplugOnCleanup: ownsHid,
    autoEmergencyReset: options.autoEmergencyReset,
    teardownAudioOnExit: options.teardownAudioOnExit,
    audio: () => audio,
    pollMs: options.capabilityPollMs ?? 250,
    onChange: syncCapabilities,
  });

  const createPlayerHandle = (target: number | string | 'active'): PlayerHandle => {
    const isPrimarySeat = target === 0;
    let lastLightbarColor: [number, number, number] = [23, 23, 23];
    let lastLightbarSentAt = 0;
    let activeFlashTimer: ReturnType<typeof setTimeout> | null = null;

    const resolveTarget = (): { slotId: string | undefined; connected: boolean; isPrimary: boolean } => {
      if (target === 'active') {
        return { slotId: undefined, connected: true, isPrimary: true };
      }
      if (typeof target === 'number') {
        const slotId = syncSeats()[target] ?? null;
        if (!slotId) return { slotId: `__unassigned_${target}`, connected: false, isPrimary: false };
        const activeId = hid.getActiveSlotId();
        return { slotId, connected: true, isPrimary: slotId === activeId || target === 0 };
      }
      const activeId = hid.getActiveSlotId();
      return { slotId: target, connected: true, isPrimary: target === activeId };
    };

    const canTargetDualSenseAudio = (r: { slotId: string | undefined; connected: boolean; isPrimary: boolean }): boolean =>
      r.connected && r.isPrimary;

    const canTargetMobileVibrate = (r: { slotId: string | undefined; connected: boolean; isPrimary: boolean }): boolean => {
      if (hid.getConnectedControllers().length > 0) return false;
      return target === 'active' || isPrimarySeat;
    };

    const getRouteCtx = () => {
      const r = resolveTarget();
      return {
        hid,
        audio,
        slotId: r.slotId,
        allow4ChAudio: canTargetDualSenseAudio(r),
        allowMobileVibrate: canTargetMobileVibrate(r),
      };
    };

    return {
      getSlotId() {
        const r = resolveTarget();
        if (r.slotId === undefined) return hid.getActiveSlotId();
        return r.connected ? r.slotId : null;
      },

      getCapabilities() {
        const r = resolveTarget();
        return computeCapabilities(hid, audio, r.slotId, canTargetDualSenseAudio(r), r.connected, isPrimarySeat);
      },

      input: {
        getState: () => {
          const r = resolveTarget();
          const state = hid.getInputState(r.slotId);
          if (isPrimarySeat) {
            return mergeVirtualInputState(state, hid.getVirtualInputSource()?.getSnapshot());
          }
          return state;
        },
        applyDeadzone,
      },

      triggers: {
        reset: () => {
          if (disposed) return;
          const r = resolveTarget();
          hid.resetTriggers(r.slotId).catch(() => {});
        },
        setLeft: (effect) => {
          if (disposed) return;
          const r = resolveTarget();
          hid.setTriggers(effect, undefined, r.slotId).catch(() => {});
        },
        setRight: (effect) => {
          if (disposed) return;
          const r = resolveTarget();
          hid.setTriggers(undefined, effect, r.slotId).catch(() => {});
        },
        setBoth: (left, right) => {
          if (disposed) return;
          const r = resolveTarget();
          hid.setTriggers(left, right, r.slotId).catch(() => {});
        },
        applyPreset: (presetId, side = 'both') => {
          if (disposed) return;
          const effect = TRIGGER_PRESETS[presetId];
          if (!effect) return;
          const r = resolveTarget();
          if (side === 'left') hid.setTriggers(effect, undefined, r.slotId).catch(() => {});
          else if (side === 'right') hid.setTriggers(undefined, effect, r.slotId).catch(() => {});
          else hid.setTriggers(effect, effect, r.slotId).catch(() => {});
        },
        pulseImpulse: (spec) => {
          if (disposed) return;
          const r = resolveTarget();
          void hid.playTriggerRumble(
            spec.left ?? 0,
            spec.right ?? 0,
            spec.durationMs ?? 80,
            spec.weakGrip ?? 0,
            spec.strongGrip ?? 0,
            r.slotId
          );
        },
      },

      haptics: {
        pulse: (spec) => {
          if (disposed) return 'none';
          return routeHapticPulse(getRouteCtx(), spec);
        },
        sweep: (spec) => {
          if (disposed) return 'none';
          return routeHapticSweep(getRouteCtx(), spec);
        },
        rumble: (opts) => {
          if (disposed) return;
          const r = resolveTarget();
          const matrix = hid.getCapabilityMatrixForSlot(r.slotId);
          if (matrix.dual_motor_rumble?.availability === 'ready' || hid.getConnectedControllers().length > 0) {
            hid.triggerGamepadRumbleFallback(opts.weak, opts.strong, opts.durationMs, r.slotId);
            return;
          }
          if (canTargetMobileVibrate(r)) {
            const intensity = Math.max(opts.strong ?? 0, (opts.weak ?? 0) * 0.75);
            triggerMobileVibratePulse({ intensity, durationMs: opts.durationMs });
          }
        },
        hdRumble: (spec) => {
          if (disposed) return;
          const r = resolveTarget();
          void hid.playSwitchHdRumble(spec, r.slotId);
        },
        hdSequence: (steps) => {
          if (disposed) return;
          const r = resolveTarget();
          void hid.playSwitchHdRumbleSequence(steps, r.slotId);
        },
        playPreset: (presetId, opts) => {
          if (disposed) return 'none';
          return routeTactilePreset(getRouteCtx(), presetId, opts);
        },
        createContinuous: (preset) => {
          if (disposed || !audio) return NOOP_CONTINUOUS;
          const r = resolveTarget();
          if (!r.connected) return NOOP_CONTINUOUS;
          if (audio.dsMode !== 'none' && !canTargetDualSenseAudio(r)) return NOOP_CONTINUOUS;
          const handle = audio.createContinuous(preset);
          continuousHandles.add(handle);
          return {
            update: (p) => {
              if (!disposed) handle.update(p);
            },
            stop: () => {
              continuousHandles.delete(handle);
              handle.stop();
            },
          };
        },
        playComboPreset: (presetId, pan = 0) => {
          if (disposed) return;
          const r = resolveTarget();
          const allowMobile = canTargetMobileVibrate(r);
          if (!r.connected && !allowMobile) return;
          const ownsDsAudio = Boolean(audio && canTargetDualSenseAudio(r) && audio.dsMode !== 'none');
          const has4Ch = Boolean(ownsDsAudio && audio && audio.dsMaxChannelCount >= 4);
          if (audio && (ownsDsAudio || audio.dsMode === 'none')) {
            audio.playComboPreset(presetId, pan);
          }
          if (!has4Ch) {
            const strong = presetId === 'shotgun' || presetId === 'thunder' ? 0.85 : 0.4;
            const dur = presetId === 'ratchet_tick' ? 30 : 120;
            routeHapticPulse(getRouteCtx(), {
              pan,
              freqHz: presetId === 'ratchet_tick' ? 190 : 95,
              durationMs: dur,
              intensity: strong,
            });
          }
        },
        stop: () => {
          const r = resolveTarget();
          hid.stopGamepadRumble(r.slotId);
          // Safe O(1) no-op when mobile vibration was never started; cancels cleanly even if a
          // physical controller connected mid-vibration.
          stopMobileVibrate();
        },
      },

      audio: {
        playPcTone: (spec) => {
          if (!disposed) audio?.playPcTone(spec);
        },
        playPcNoise: (noiseOpts) => {
          if (!disposed) audio?.playPcNoiseBurst(noiseOpts);
        },
        playControllerSpeakerTone: (spec) => {
          if (disposed || !audio) return;
          const r = resolveTarget();
          if (!r.connected) return;
          if (canTargetDualSenseAudio(r) || audio.dsMode === 'none') {
            audio.playControllerSpeakerTone(spec);
          } else {
            audio.playPcTone({ ...spec, intensity: (spec.intensity ?? 0.5) * 0.45 });
          }
        },
        loadSample: (id, source) => {
          const sink = samples ?? audio;
          if (disposed || !sink?.loadSample) return Promise.resolve(false);
          return sink.loadSample(id, source);
        },
        hasSample: (id) => {
          const sink = samples ?? audio;
          if (disposed || !sink?.hasSample) return false;
          return sink.hasSample(id);
        },
        unloadSample: (id) => {
          const sink = samples ?? audio;
          if (!disposed) sink?.unloadSample?.(id);
        },
        playSample: (id, opts = {}) => {
          if (disposed) return NOOP_SAMPLE_HANDLE;
          // Drop handles whose samples already finished so long sessions don't accumulate them.
          for (const h of sampleHandles) {
            if (!h.active) sampleHandles.delete(h);
          }

          const r = resolveTarget();
          const route = opts.route ?? 'pc';
          const ownsControllerAudio = Boolean(audio && canTargetDualSenseAudio(r) && audio.dsMode !== 'none');
          const can4Ch = Boolean(ownsControllerAudio && audio && audio.dsMaxChannelCount >= 4);

          // Cross-brand fallback haptics when a game plays a VCM/Quad sample on Switch Pro / Xbox / standard pad / mobile
          if ((r.connected || canTargetMobileVibrate(r)) && (route === 'vcm' || route === 'quad') && !can4Ch) {
            const fb = opts.fallbackHaptic;
            routeHapticPulse(getRouteCtx(), {
              pan: opts.pan ?? 0,
              freqHz: fb?.freqHz ?? 145,
              durationMs: fb?.durationMs ?? (opts.loop ? 90 : 65),
              intensity: fb?.intensity ?? Math.min(1, (opts.gain ?? 0.85) * 0.72),
            });
          }

          const sink = samples ?? audio;
          if (!sink?.playSample) return NOOP_SAMPLE_HANDLE;

          // The bound DualSense audio device belongs to the primary player only. Never let another
          // player's controller-routed sample reach it: VCM-only samples are skipped (fallback
          // haptics above already fired) and speaker/quad samples are played on the PC bus instead.
          let sinkOpts: PlaySampleOptions = opts;
          if (route !== 'pc' && !ownsControllerAudio) {
            if (route === 'vcm') return NOOP_SAMPLE_HANDLE;
            sinkOpts = toPcBusSampleOptions(opts);
          }

          const rawHandle = sink.playSample(id, sinkOpts);
          if (!rawHandle.active) return rawHandle;

          const tracked: SamplePlaybackHandle = {
            get active() {
              return !disposed && rawHandle.active;
            },
            update: (p) => {
              if (!disposed) rawHandle.update(p);
            },
            stop: (fadeOutMs) => {
              sampleHandles.delete(tracked);
              rawHandle.stop(fadeOutMs);
            },
          };
          sampleHandles.add(tracked);
          return tracked;
        },
      },

      lightbar: {
        setColor: (rCol, gCol, bCol) => {
          if (disposed) return;
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (
            lastLightbarColor[0] === rCol &&
            lastLightbarColor[1] === gCol &&
            lastLightbarColor[2] === bCol
          ) {
            return;
          }
          if (activeFlashTimer !== null) {
            // Remember latest desired steady color; the active flash callback will restore it.
            lastLightbarColor = [rCol, gCol, bCol];
            return;
          }
          if (now - lastLightbarSentAt < 30) return;
          lastLightbarSentAt = now;
          lastLightbarColor = [rCol, gCol, bCol];
          const r = resolveTarget();
          hid.setLightbar(rCol, gCol, bCol, r.slotId).catch(() => {});
        },
        flash: (rCol, gCol, bCol, durationMs = 240) => {
          if (disposed) return;
          if (activeFlashTimer !== null) {
            clearTimeout(activeFlashTimer);
            timers.delete(activeFlashTimer);
            activeFlashTimer = null;
          }
          const r = resolveTarget();
          hid.setLightbar(rCol, gCol, bCol, r.slotId).catch(() => {});
          const t = setTimeout(() => {
            timers.delete(t);
            if (activeFlashTimer === t) activeFlashTimer = null;
            if (!disposed) {
              const latest = lastLightbarColor;
              hid.setLightbar(latest[0], latest[1], latest[2], r.slotId).catch(() => {});
            }
          }, durationMs);
          activeFlashTimer = t;
          timers.add(t);
        },
      },

      createActions<TActions extends string = string, TAxes extends string = string>(
        spec: ActionMapSpec<TActions, TAxes>
      ) {
        const tracker = createActionTracker(spec);
        trackers.add(tracker as ActionTracker<string, string>);
        return {
          ...tracker,
          dispose() {
            trackers.delete(tracker as ActionTracker<string, string>);
            tracker.dispose();
          },
        };
      },
    };
  };

  const activePlayer = createPlayerHandle('active');

  return {
    hid,

    async connectWebHID(connectOptions) {
      const ok = await hid.connect(connectOptions);
      syncCapabilities();
      return ok;
    },

    async disconnectWebHID(slotId, opts) {
      await hid.disconnect(slotId, opts);
      syncCapabilities();
    },

    async reconnectAuthorized() {
      const ok = await hid.reconnectAuthorized();
      syncCapabilities();
      return ok;
    },

    attachAudio(nextAudio) {
      audio = nextAudio;
      syncCapabilities();
    },

    attachVirtualInput(source) {
      const detach = hid.setVirtualInputSource(source);
      syncCapabilities();
      return () => {
        detach();
        syncCapabilities();
      };
    },

    getSlots() {
      return hid.getConnectedControllers();
    },

    get active() {
      return activePlayer;
    },

    player(target?: number | string) {
      if (target === undefined || target === 'active') return activePlayer;
      return createPlayerHandle(target);
    },

    onCapabilitiesChange(listener) {
      capListeners.add(listener);
      return () => {
        capListeners.delete(listener);
      };
    },

    syncCapabilities,

    dispose() {
      if (disposed) return;
      disposed = true;
      detachLifecycle();
      capListeners.clear();

      for (const t of timers) clearTimeout(t);
      timers.clear();

      for (const tr of trackers) {
        try {
          tr.dispose();
        } catch {
          // ignore
        }
      }
      trackers.clear();

      for (const h of continuousHandles) {
        try {
          h.stop();
        } catch {
          // ignore
        }
      }
      continuousHandles.clear();

      for (const s of sampleHandles) {
        try {
          s.stop();
        } catch {
          // ignore
        }
      }
      sampleHandles.clear();

      // Always silence ALL actuators across every controller (triggers, lightbar, mute LED, HD Rumble & rumble)
      hid.emergencyReset();
      stopMobileVibrate();

      if (ownsHid && options.attachKeyboardFallback) hid.detachKeyboardFallback();
    },
  };
}
