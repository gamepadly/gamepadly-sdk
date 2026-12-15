/**
 * @gamepadly/sdk/handheld — Zero-dependency, Shadow DOM Switch / Pocket Virtual Handheld Chassis.
 *
 * Wraps any web game container non-invasively via `<slot>` with 0% screen overlap:
 * - Landscape (`'switch'`): split left/right grips around a recessed center glass screen bezel.
 * - Portrait (`'pocket'`): Game Boy / Pocket vertical monoblock chassis below the screen bezel.
 * - Dual-track input: native `@gamepadly/sdk` injection + optional W3C `navigator.getGamepads()` shim.
 *
 * @module @gamepadly/sdk/handheld
 */
export {
  LINEAR_TRIGGER_DEADZONE_PX,
  LINEAR_TRIGGER_DEFAULT_TRAVEL_PX,
  computeDpadDirections,
  computeStickVector,
  createEmptyHandheldSnapshot,
  createHandheldController,
  createLinearTriggerDragState,
  isHandheldControlActive,
  resolveHandheldLayoutMode,
  stepLinearTriggerDrag,
  type DpadDirectionState,
  type HandheldAxisId,
  type HandheldControlHighlight,
  type HandheldController,
  type HandheldLabelStyle,
  type HandheldLayoutOption,
  type HandheldResolvedLayout,
  type HandheldTheme,
  type LinearTriggerDragState,
} from './math.js';

export {
  installVirtualGamepadShim,
  type VirtualGamepadShimHandle,
} from './gamepadShim.js';

export {
  defineHandheldElement,
  mountHandheld,
  type HandheldInputTarget,
  type HandheldShellHandle,
  type HandheldShellOptions,
} from './shell.js';
