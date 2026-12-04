/**
 * @gamepadly/sdk/game — Portable mini-game contract, reference host & hardware-free mock.
 *
 * - `GameModule` / `GameSDK`: write a game once (`manifest` + `mount(container, sdk)`).
 * - `createGameHost()`: run it on your own page on top of `createGamepadly()`.
 * - `createMockGameSDK()`: mount it in unit tests or static preview renders without hardware.
 *
 * @module @gamepadly/sdk/game
 */
export {
  defineGame,
  type GameInstance,
  type GameManifestBase,
  type GameModule,
  type GameSDK,
  type GameStorage,
} from './types.js';

export {
  createGameHost,
  createLocalBestScoreStorage,
  type GameHost,
  type GameHostOptions,
} from './host.js';

export {
  createMockGameSDK,
  createMockPlayerHandle,
  type MockGameSDK,
  type MockGameSDKOptions,
  type MockPlayerHandle,
  type MockPlayerOptions,
} from './mock.js';

export {
  createInitialSeats,
  reconcileSeats,
  toggleSeatAssignment,
  type SeatSlotCandidate,
} from './seats.js';

export {
  DEFAULT_TAB_CHANNEL,
  attachTabOwnershipClaimer,
  claimControllerTab,
  createTabActivityGate,
  getControllerTabId,
  releaseControllerTab,
  type TabActivityGate,
  type TabActivityGateOptions,
} from './tabActivity.js';
