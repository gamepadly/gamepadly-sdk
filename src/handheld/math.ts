/**
 * Pure, DOM-free math, layout resolution, and state primitives for `@gamepadly/sdk/handheld`.
 */
import type { ButtonName, ControllerBrand, VirtualInputSnapshot, VirtualInputSource } from '../hid/index.js';

export type HandheldAxisId = 'leftStick' | 'rightStick' | 'l2' | 'r2';
export type HandheldLayoutOption = 'auto' | 'switch' | 'pocket';
export type HandheldResolvedLayout = 'switch' | 'pocket';
export type HandheldTheme = 'graphite' | 'classic' | 'midnight';
export type HandheldLabelStyle = 'nintendo' | 'standard' | 'numbered';

export interface HandheldControlHighlight {
  /** Digital buttons actively used by the game (rendered at high contrast; unused buttons stay usable but subdued). */
  activeButtons?: readonly ButtonName[];
  /** Analog sticks/triggers actively used by the game. */
  activeAxes?: readonly HandheldAxisId[];
  /** Show subtle vertical linear-slide cue on L2/R2 for precision analog trigger games. */
  analogTriggers?: boolean;
}

export interface HandheldController extends VirtualInputSource {
  setActive(active: boolean): void;
  setBrand(brand: ControllerBrand): void;
  setStick(side: 'left' | 'right', x: number, y: number): void;
  setTrigger(side: 'l2' | 'r2', value: number): void;
  setButton(button: ButtonName, pressed: boolean): void;
  /** Zeroes all sticks, triggers, and buttons while preserving `active`. */
  clearInputs(): void;
  /** Disables `active` and clears all inputs. */
  reset(): void;
  getSnapshot(): Readonly<VirtualInputSnapshot>;
}

function clampAxis(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

function clampTrigger(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

export function createEmptyHandheldSnapshot(
  active = false,
  brand: ControllerBrand = 'nintendo'
): VirtualInputSnapshot {
  return {
    active,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    l2: 0,
    r2: 0,
    buttons: {},
    brand,
  };
}

const FAST_TAP_SAFETY_TTL_MS = 160;
const FAST_TAP_FRAME_WINDOW_MS = 12;

function readNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function createHandheldController(
  initialActive = false,
  initialBrand: ControllerBrand = 'nintendo'
): HandheldController {
  const state: VirtualInputSnapshot = createEmptyHandheldSnapshot(initialActive, initialBrand);
  const physicalButtons = new Set<ButtonName>();
  const observedButtons = new Set<ButtonName>();
  const latchedButtons = new Map<ButtonName, { releasedAt: number; seenAt: number | null }>();

  const triggerLatches: Record<
    'l2' | 'r2',
    {
      physical: number;
      peakUnobserved: number;
      latched: { value: number; releasedAt: number; seenAt: number | null } | null;
    }
  > = {
    l2: { physical: 0, peakUnobserved: 0, latched: null },
    r2: { physical: 0, peakUnobserved: 0, latched: null },
  };

  const applyTriggerState = (side: 'l2' | 'r2', value: number) => {
    if (side === 'l2') {
      state.l2 = value;
      state.buttons.l2Btn = value > 0.5;
    } else {
      state.r2 = value;
      state.buttons.r2Btn = value > 0.5;
    }
  };

  const clearInputs = () => {
    state.lx = 0;
    state.ly = 0;
    state.rx = 0;
    state.ry = 0;
    state.l2 = 0;
    state.r2 = 0;
    state.buttons = {};
    physicalButtons.clear();
    observedButtons.clear();
    latchedButtons.clear();
    triggerLatches.l2 = { physical: 0, peakUnobserved: 0, latched: null };
    triggerLatches.r2 = { physical: 0, peakUnobserved: 0, latched: null };
  };

  return {
    setActive(active) {
      state.active = active;
      if (!active) clearInputs();
    },
    setBrand(brand) {
      state.brand = brand;
    },
    setStick(side, x, y) {
      const cx = clampAxis(x);
      const cy = clampAxis(y);
      if (side === 'left') {
        state.lx = cx;
        state.ly = cy;
      } else {
        state.rx = cx;
        state.ry = cy;
      }
    },
    setTrigger(side, value) {
      const v = clampTrigger(value);
      const tracker = triggerLatches[side];
      tracker.physical = v;
      if (v > 0.1) {
        tracker.peakUnobserved = Math.max(tracker.peakUnobserved, v);
        tracker.latched = null;
        applyTriggerState(side, v);
        return;
      }
      // If a quick tap on ZL/ZR finished before any rAF frame polled `getSnapshot()`,
      // keep the peak press latched for one frame so 30fps/low-power iOS never drops it.
      if (tracker.peakUnobserved > 0.1) {
        const latchedVal = tracker.peakUnobserved;
        tracker.peakUnobserved = 0;
        tracker.latched = { value: latchedVal, releasedAt: readNowMs(), seenAt: null };
        applyTriggerState(side, latchedVal);
        return;
      }
      tracker.latched = null;
      applyTriggerState(side, v);
    },
    setButton(button, pressed) {
      if (pressed) {
        physicalButtons.add(button);
        observedButtons.delete(button);
        latchedButtons.delete(button);
        state.buttons[button] = true;
        return;
      }
      physicalButtons.delete(button);
      if (observedButtons.has(button)) {
        observedButtons.delete(button);
        latchedButtons.delete(button);
        delete state.buttons[button];
        return;
      }
      // Fast tap released before a single poll read it: hold until observed once.
      if (state.buttons[button] === true) {
        latchedButtons.set(button, { releasedAt: readNowMs(), seenAt: null });
        return;
      }
      latchedButtons.delete(button);
      delete state.buttons[button];
    },
    clearInputs,
    reset() {
      state.active = false;
      clearInputs();
    },
    getSnapshot() {
      const now = readNowMs();
      for (const btn of physicalButtons) {
        observedButtons.add(btn);
      }
      for (const [btn, entry] of latchedButtons) {
        if (entry.seenAt === null) {
          if (now - entry.releasedAt > FAST_TAP_SAFETY_TTL_MS) {
            latchedButtons.delete(btn);
            if (!physicalButtons.has(btn)) delete state.buttons[btn];
          } else {
            entry.seenAt = now;
          }
        } else if (now - entry.seenAt >= FAST_TAP_FRAME_WINDOW_MS) {
          latchedButtons.delete(btn);
          if (!physicalButtons.has(btn)) delete state.buttons[btn];
        }
      }
      for (const side of ['l2', 'r2'] as const) {
        const tracker = triggerLatches[side];
        if (tracker.physical > 0.1) {
          tracker.peakUnobserved = 0;
        } else if (tracker.latched) {
          if (tracker.latched.seenAt === null) {
            if (now - tracker.latched.releasedAt > FAST_TAP_SAFETY_TTL_MS) {
              tracker.latched = null;
              applyTriggerState(side, tracker.physical);
            } else {
              tracker.latched.seenAt = now;
            }
          } else if (now - tracker.latched.seenAt >= FAST_TAP_FRAME_WINDOW_MS) {
            tracker.latched = null;
            applyTriggerState(side, tracker.physical);
          }
        }
      }
      return state;
    },
  };
}

/** Deadzone (px) before vertical thumb drag switches L2/R2 from tap-to-full into linear modulation. */
export const LINEAR_TRIGGER_DEADZONE_PX = 6;
/** Default vertical drag span (px) mapping `1.00 -> 0.00` linear trigger travel. */
export const LINEAR_TRIGGER_DEFAULT_TRAVEL_PX = 72;

export interface LinearTriggerDragState {
  readonly startY: number;
  readonly travelPx: number;
  readonly deadzonePx: number;
  engaged: boolean;
  anchorTopY: number;
  value: number;
}

/**
 * Starts a virtual L2/R2 trigger press in "tap-to-full (`1.0`)" mode.
 * Dragging vertically past `deadzonePx` transitions smoothly into continuous `0.00..1.00`
 * linear modulation (sliding down lowers pull, sliding up raises pull, with zero overshoot deadband).
 */
export function createLinearTriggerDragState(
  startY: number,
  opts?: { travelPx?: number; deadzonePx?: number }
): LinearTriggerDragState {
  const safeStartY = Number.isFinite(startY) ? startY : 0;
  const travelPx = Math.max(
    24,
    Number.isFinite(opts?.travelPx) ? opts!.travelPx! : LINEAR_TRIGGER_DEFAULT_TRAVEL_PX
  );
  const deadzonePx = Math.max(
    0,
    Number.isFinite(opts?.deadzonePx) ? opts!.deadzonePx! : LINEAR_TRIGGER_DEADZONE_PX
  );
  return {
    startY: safeStartY,
    travelPx,
    deadzonePx,
    engaged: false,
    anchorTopY: safeStartY,
    value: 1,
  };
}

export function stepLinearTriggerDrag(state: LinearTriggerDragState, clientY: number): number {
  if (!Number.isFinite(clientY)) return state.value;
  if (!state.engaged) {
    const delta = clientY - state.startY;
    if (delta >= state.deadzonePx) {
      state.engaged = true;
      state.anchorTopY = state.startY + state.deadzonePx;
    } else if (-delta >= state.deadzonePx) {
      state.engaged = true;
      state.anchorTopY = clientY;
    } else {
      state.value = 1;
      return 1;
    }
  }
  if (clientY < state.anchorTopY) {
    state.anchorTopY = clientY;
  } else if (clientY > state.anchorTopY + state.travelPx) {
    state.anchorTopY = clientY - state.travelPx;
  }
  const next = clampTrigger(1 - (clientY - state.anchorTopY) / state.travelPx);
  state.value = next;
  return next;
}

/** Projects a pointer offset `(dx, dy)` relative to stick center onto the unit circle (`|v| <= 1`). */
export function computeStickVector(dx: number, dy: number, maxRadius: number): { x: number; y: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(maxRadius) || maxRadius <= 0) {
    return { x: 0, y: 0 };
  }
  const nx = dx / maxRadius;
  const ny = dy / maxRadius;
  const mag = Math.hypot(nx, ny);
  if (mag <= 1) return { x: nx, y: ny };
  return { x: nx / mag, y: ny / mag };
}

export interface DpadDirectionState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

/** Resolves 8-way cardinal/diagonal D-pad directions from pointer offset `(dx, dy)` relative to center. */
export function computeDpadDirections(dx: number, dy: number, deadzonePx = 8): DpadDirectionState {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < deadzonePx) {
    return { up: false, down: false, left: false, right: false };
  }
  const angle = Math.atan2(dy, dx);
  const deg = ((angle * 180) / Math.PI + 360) % 360;
  return {
    right: deg <= 67.5 || deg >= 292.5,
    down: deg >= 22.5 && deg <= 157.5,
    left: deg >= 112.5 && deg <= 247.5,
    up: deg >= 202.5 && deg <= 337.5,
  };
}

/** Returns whether a control should be highlighted at full contrast based on `activeControls`. */
export function isHandheldControlActive(
  highlight: HandheldControlHighlight | undefined,
  kind: 'button' | 'axis',
  id: ButtonName | HandheldAxisId
): boolean {
  if (!highlight) return true;
  const buttons = highlight.activeButtons;
  const axes = highlight.activeAxes;
  if ((!buttons || buttons.length === 0) && (!axes || axes.length === 0)) {
    return true;
  }
  if (kind === 'axis') {
    if (axes?.includes(id as HandheldAxisId)) return true;
    if (id === 'l2' && buttons?.includes('l2Btn')) return true;
    if (id === 'r2' && buttons?.includes('r2Btn')) return true;
    return false;
  }
  if (buttons?.includes(id as ButtonName)) return true;
  if (id === 'l2Btn' && axes?.includes('l2')) return true;
  if (id === 'r2Btn' && axes?.includes('r2')) return true;
  return false;
}

/**
 * Resolves `'auto'` layout into `'switch'` (landscape split-grip handheld) or
 * `'pocket'` (portrait Game Boy monoblock handheld) based on viewport / host dimensions.
 */
export function resolveHandheldLayoutMode(
  layout: HandheldLayoutOption,
  viewportWidth: number,
  viewportHeight: number
): HandheldResolvedLayout {
  if (layout === 'switch' || layout === 'pocket') return layout;
  // Wide or rotated landscape viewports use Switch-style split left/right grips with zero screen overlap;
  // portrait viewports use Game Boy / Pocket vertical monoblock layout.
  if (viewportWidth > viewportHeight && (viewportWidth >= 500 || viewportHeight <= 500)) {
    return 'switch';
  }
  return 'pocket';
}
