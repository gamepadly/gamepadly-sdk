/**
 * Hardware-free `GameSDK` for unit tests, Storybook-style previews and static cover rendering.
 * Every output call is a no-op; input comes from each mock player's mutable `state`.
 */
import {
  applyDeadzone,
  createEmptyInput,
  type CapabilityId,
  type CapabilityStatus,
  type ControllerBrand,
  type ControllerModel,
  type ControllerSlotInfo,
  type UnifiedInputState,
} from '../hid/index.js';
import { NOOP_SAMPLE_HANDLE } from '../haptics/samples.js';
import { createActionTracker } from '../input/actions.js';
import type { HardwareTier, PlayerCapabilities, PlayerHandle } from '../hub.js';
import type { MicBlowSensor, MicBlowState } from '../mic/blow.js';
import type { GameSDK, GameStorage } from './types.js';

export interface MockPlayerOptions {
  /** Slot ID. Defaults to `gp-<index>`. */
  slotId?: string;
  /** Drives the reported capabilities. Default `'generic'` (standard gamepad, dual rumble). */
  brand?: ControllerBrand;
  /** Optional explicit hardware tier override (e.g. `'dualsense_hid_only'` without 4ch audio). */
  tier?: HardwareTier;
  displayName?: string;
}

export interface MockPlayerHandle extends PlayerHandle {
  /** Mutable input state returned by `input.getState()`; edit it to simulate presses and sticks. */
  readonly state: UnifiedInputState;
}

export interface MockGameSDKOptions<TLocale extends string = string> {
  gameId: string;
  locale: TLocale;
  showcase?: boolean;
  /** Connected players, P1 first. Default: one generic gamepad. Pass `[]` for keyboard-only. */
  players?: MockPlayerOptions[];
  /** Initial best score (in-memory storage). Default `0`. */
  bestScore?: number;
}

export interface MockGameSDK<TLocale extends string = string> extends GameSDK<TLocale> {
  readonly mockPlayers: ReadonlyArray<MockPlayerHandle>;
}

const ALL_CAPABILITIES: CapabilityId[] = [
  'standard_input',
  'analog_triggers',
  'dual_motor_rumble',
  'impulse_triggers',
  'hd_rumble',
  'adaptive_triggers',
  'audio_haptics',
  'controller_speaker',
  'gyro',
  'accelerometer',
  'touchpad',
  'lightbar',
  'battery',
];

const BRAND_PROFILES: Record<
  ControllerBrand,
  { model: ControllerModel; displayName: string; tier: HardwareTier; caps: CapabilityId[] }
> = {
  sony: {
    model: 'dualsense',
    displayName: 'DualSense Wireless Controller',
    tier: 'dualsense_full_4ch',
    caps: [
      'standard_input',
      'analog_triggers',
      'dual_motor_rumble',
      'adaptive_triggers',
      'audio_haptics',
      'controller_speaker',
      'gyro',
      'accelerometer',
      'touchpad',
      'lightbar',
      'battery',
    ],
  },
  nintendo: {
    model: 'switch_pro',
    displayName: 'Switch Pro Controller',
    tier: 'switch_pro_hid',
    caps: ['standard_input', 'hd_rumble', 'gyro', 'accelerometer', 'battery'],
  },
  xbox: {
    model: 'xbox_series',
    displayName: 'Xbox Wireless Controller',
    tier: 'xbox_impulse',
    caps: ['standard_input', 'analog_triggers', 'dual_motor_rumble', 'impulse_triggers'],
  },
  generic: {
    model: 'generic',
    displayName: 'Standard Gamepad',
    tier: 'standard_gamepad',
    caps: ['standard_input', 'analog_triggers', 'dual_motor_rumble'],
  },
  none: {
    model: 'none',
    displayName: 'Keyboard & Mouse',
    tier: 'keyboard_mouse',
    caps: [],
  },
};

function buildCapabilities(
  slotId: string | null,
  state: UnifiedInputState,
  tier: HardwareTier,
  ready: ReadonlySet<CapabilityId>
): PlayerCapabilities {
  const matrix = {} as Record<CapabilityId, CapabilityStatus>;
  for (const id of ALL_CAPABILITIES) {
    matrix[id] = { inherent: ready.has(id), availability: ready.has(id) ? 'ready' : 'unsupported' };
  }
  const has = (cap: CapabilityId) => ready.has(cap);
  return {
    slotId,
    tier,
    identity: state.identity,
    matrix,
    has,
    hasAdaptiveTriggers: has('adaptive_triggers'),
    hasImpulseTriggers: has('impulse_triggers'),
    hasHdRumble: has('hd_rumble'),
    hasDualRumble: has('dual_motor_rumble'),
    has4ChHaptics: has('audio_haptics'),
    hasControllerSpeaker: has('controller_speaker'),
    hasGyro: has('gyro'),
    hasTouchpad: has('touchpad'),
  };
}

const noop = () => {};

const TIER_DEFAULT_BRAND: Record<HardwareTier, ControllerBrand> = {
  dualsense_full_4ch: 'sony',
  dualsense_hid_only: 'sony',
  switch_pro_hid: 'nintendo',
  xbox_impulse: 'xbox',
  standard_gamepad: 'generic',
  keyboard_mouse: 'none',
};

/** Creates a no-op `PlayerHandle` whose input is the returned handle's mutable `state`. */
export function createMockPlayerHandle(options: MockPlayerOptions = {}, index = 0): MockPlayerHandle {
  const brand = options.brand ?? (options.tier ? TIER_DEFAULT_BRAND[options.tier] : 'generic');
  const profile = BRAND_PROFILES[brand] ?? BRAND_PROFILES.generic;
  const effectiveTier = options.tier ?? profile.tier;
  const slotId = options.slotId ?? `gp-${index}`;
  const connected = brand !== 'none' && effectiveTier !== 'keyboard_mouse';

  const state = createEmptyInput();
  const isHidTier =
    effectiveTier === 'dualsense_full_4ch' ||
    effectiveTier === 'dualsense_hid_only' ||
    effectiveTier === 'switch_pro_hid';
  state.connected = connected;
  state.source = connected ? 'gamepad' : 'keyboard_mouse';
  state.mapping = !connected ? 'none' : isHidTier ? 'hid' : 'standard';
  state.isDualSense = connected && (profile.model === 'dualsense' || profile.model === 'dualsense_edge');
  state.deviceName = options.displayName ?? profile.displayName;
  state.identity = {
    ...state.identity,
    brand,
    model: profile.model,
    displayName: options.displayName ?? profile.displayName,
    transport: connected ? 'usb' : 'disconnected',
    source: connected ? 'gamepad' : 'keyboard_mouse',
  };

  const ready = new Set<CapabilityId>(profile.caps);
  if (effectiveTier === 'dualsense_hid_only') {
    ready.delete('audio_haptics');
    ready.delete('controller_speaker');
  } else if (effectiveTier === 'keyboard_mouse') {
    ready.clear();
  }
  const routeTier = (): '4ch_vcm' | 'hd_rumble' | 'impulse_triggers' | 'dual_rumble' | 'none' =>
    !connected
      ? 'none'
      : effectiveTier === 'dualsense_full_4ch'
        ? '4ch_vcm'
        : effectiveTier === 'switch_pro_hid'
          ? 'hd_rumble'
          : effectiveTier === 'xbox_impulse'
            ? 'impulse_triggers'
            : 'dual_rumble';

  return {
    state,
    getSlotId: () => (connected ? slotId : null),
    getCapabilities: () => buildCapabilities(connected ? slotId : null, state, effectiveTier, ready),
    input: {
      getState: () => state,
      applyDeadzone,
    },
    triggers: {
      reset: noop,
      setLeft: noop,
      setRight: noop,
      setBoth: noop,
      applyPreset: noop,
      pulseImpulse: noop,
    },
    haptics: {
      pulse: routeTier,
      sweep: routeTier,
      rumble: noop,
      hdRumble: noop,
      hdSequence: noop,
      playPreset: routeTier,
      createContinuous: () => ({ update: noop, stop: noop }),
      playComboPreset: noop,
      stop: noop,
    },
    audio: {
      playPcTone: noop,
      playPcNoise: noop,
      playControllerSpeakerTone: noop,
      loadSample: async () => false,
      hasSample: () => false,
      unloadSample: noop,
      playSample: () => NOOP_SAMPLE_HANDLE,
    },
    lightbar: {
      setColor: noop,
      flash: noop,
    },
    createActions: (spec) => createActionTracker(spec),
  };
}

const IDLE_MIC_STATE: MicBlowState = {
  status: 'idle',
  intensity: 0,
  blowing: false,
  sustainedMs: 0,
  peakIntensity: 0,
  rms: 0,
  flatness: 0,
  deviceLabel: '',
  usingControllerMic: false,
};

function createIdleMicSensor(): MicBlowSensor {
  return {
    start: async () => false,
    stop: noop,
    sample: () => ({ ...IDLE_MIC_STATE }),
    getState: () => ({ ...IDLE_MIC_STATE }),
    dispose: noop,
  };
}

/** Creates a hardware-free `GameSDK` (in-memory best score, no-op outputs, idle mic). */
export function createMockGameSDK<TLocale extends string = string>(
  options: MockGameSDKOptions<TLocale>
): MockGameSDK<TLocale> {
  const playerOptions = options.players ?? [{}];
  const mockPlayers = playerOptions.map((p, i) => createMockPlayerHandle(p, i));
  const keyboard = createMockPlayerHandle({ brand: 'none', slotId: '__keyboard__' });
  const p1 = mockPlayers[0] ?? keyboard;

  const slots: ControllerSlotInfo[] = mockPlayers
    .filter((p) => p.state.connected)
    .map((p, i) => ({
      id: p.getSlotId() ?? `gp-${i}`,
      playerNumber: i + 1,
      source: 'gamepad',
      identity: p.state.identity,
      battery: { percent: 100, charging: false, full: false, known: false },
      observedReportHz: null,
      lastActivityAt: 0,
    }));

  let best = options.bestScore ?? 0;
  const storage: GameStorage = {
    getBestScore: () => best,
    saveBestScore: (score) => {
      if (score > best) best = Math.round(score);
    },
  };

  return {
    gameId: options.gameId,
    locale: options.locale,
    showcase: options.showcase,
    mockPlayers,
    getCapabilities: () => p1.getCapabilities(),
    onCapabilitiesChange: () => () => {},
    players: {
      getSlots: () => slots.map((s) => ({ ...s })),
      get: (indexOrSlotId) => {
        if (typeof indexOrSlotId === 'number') return mockPlayers[indexOrSlotId] ?? keyboard;
        return mockPlayers.find((p) => p.getSlotId() === indexOrSlotId) ?? keyboard;
      },
    },
    input: p1.input,
    triggers: p1.triggers,
    haptics: p1.haptics,
    audio: p1.audio,
    lightbar: p1.lightbar,
    createActions: (spec) => createActionTracker(spec),
    createMicBlowSensor: () => createIdleMicSensor(),
    storage,
  };
}
