/**
 * Public mini-game contract: a game is a module with a `manifest` and a `mount(container, sdk)`.
 *
 * Games written against these types run on any host that implements `GameSDK`: your own page via
 * `createGameHost()`, unit tests via `createMockGameSDK()`, or gamepadly.com's `/mini-games` host.
 */
import type {
  CapabilityId,
  ControllerSlotInfo,
} from '../hid/index.js';
import type {
  ActionMapSpec,
  ActionTracker,
} from '../input/actions.js';
import type {
  CapabilitiesChangeEvent,
  PlayerCapabilities,
  PlayerHandle,
} from '../hub.js';
import type { MicBlowOptions, MicBlowSensor } from '../mic/blow.js';

/** Per-game persistent best score. Hosts decide where it lives (localStorage, server, memory). */
export interface GameStorage {
  getBestScore(): number;
  /** Persists `score` only if it beats the stored best. */
  saveBestScore(score: number): void;
}

/**
 * Everything a game may touch. Games never open WebHID, `AudioContext`, sinks or sockets themselves:
 * the host owns hardware, permissions and cleanup, so the same game runs on any host.
 *
 * Pure helpers (`createMotionTracker`, `createTouchpadGestures`, `createTactileBuffer`, `applyDeadzone`)
 * are imported directly from `@gamepadly/sdk` and fed with `player.input.getState()`.
 */
export interface GameSDK<TLocale extends string = string> {
  readonly gameId: string;
  readonly locale: TLocale;
  /**
   * True when the host renders a static preview (e.g. cover capture). Games should jump to a
   * deterministic mid-action frame and must not drive hardware.
   */
  readonly showcase?: boolean;

  /** Capabilities of the active (P1) controller. */
  getCapabilities(): PlayerCapabilities;
  /** Fires on connect/disconnect, WebHID upgrade, active-slot switch, 4ch audio or seat changes. */
  onCapabilitiesChange(listener: (event: CapabilitiesChangeEvent) => void): () => void;

  /**
   * Local multiplayer (P1–P4): `get(0)` is P1; a string targets an explicit slot ID.
   * When the host passes a seat map and a seat is empty, that handle reads an idle disconnected
   * input and its controller outputs (triggers, haptics, lightbar, controller speaker, VCM samples)
   * are no-ops; PC-bus sounds (`playPcTone`, `playPcNoise`, samples downmixed to `'pc'`) still play.
   */
  readonly players: {
    getSlots(): ControllerSlotInfo[];
    get(indexOrSlotId: number | string): PlayerHandle;
  };

  /** Shortcuts to the active player's handle. */
  readonly input: PlayerHandle['input'];
  readonly triggers: PlayerHandle['triggers'];
  readonly haptics: PlayerHandle['haptics'];
  readonly audio: PlayerHandle['audio'];
  readonly lightbar: PlayerHandle['lightbar'];

  /** Semantic Action Map fusing controller + keyboard + mouse, disposed with the game. */
  createActions<TActions extends string = string, TAxes extends string = string>(
    spec: ActionMapSpec<TActions, TAxes>
  ): ActionTracker<TActions, TAxes>;

  /**
   * Microphone blow sensor (prefers a DualSense mic). `start()` must run in a user gesture;
   * the host stops every sensor when the game unmounts.
   */
  createMicBlowSensor(options?: MicBlowOptions): MicBlowSensor;

  readonly storage: GameStorage;
}

export interface GameInstance {
  /** Stop loops, remove listeners and release everything the game created. */
  unmount(): void;
  /** Optional soft-reset hook: restarts the round/session in place without recreating the canvas/WebGL context. */
  reset?(): void;
  onResize?(width: number, height: number): void;
}

/**
 * Host-agnostic manifest fields. Hosts extend this with their own catalog/SEO metadata
 * (gamepadly.com adds bilingual copy, cover images, audio breakdowns, etc.).
 */
export interface GameManifestBase {
  /** Stable kebab-case ID, also used as the default storage key suffix. */
  id: string;
  /**
   * Maximum simultaneous local players (`1` default). Hosts may pass a seat map so
   * `players.get(n)` follows P1..P<maxPlayers> assignments.
   */
  maxPlayers?: 1 | 2 | 3 | 4;
  /** Capabilities the game needs to be playable vs. ones it merely enhances with. */
  capabilities?: {
    required: CapabilityId[];
    enhanced: CapabilityId[];
  };
}

export interface GameModule<
  TManifest extends GameManifestBase = GameManifestBase,
  TLocale extends string = string,
> {
  manifest: TManifest;
  mount(container: HTMLElement, sdk: GameSDK<TLocale>): GameInstance | Promise<GameInstance>;
}

/** Identity helper that type-checks a game module without widening its manifest type. */
export function defineGame<TManifest extends GameManifestBase, TLocale extends string = string>(
  game: GameModule<TManifest, TLocale>
): GameModule<TManifest, TLocale> {
  return game;
}
