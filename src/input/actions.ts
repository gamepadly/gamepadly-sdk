import { applyDeadzone, type ButtonName, type UnifiedInputState } from '../hid/index.js';
import { resolveButtonName, type ButtonInput } from './buttons.js';

export type StickDirectionBinding = 'lx+' | 'lx-' | 'ly+' | 'ly-' | 'rx+' | 'rx-' | 'ry+' | 'ry-';
export type TriggerBinding = 'l2' | 'r2';
export type MouseButtonBinding = 'MouseLeft' | 'MouseRight' | 'MouseMiddle';

/**
 * Any binding accepted in a digital action array:
 * - Controller buttons (`'cross'`, `'r1'`, `'up'`, ...) or position-based aliases (`'south'`, `'east'`, `'start'`, ...)
 * - Analog triggers (`'l2'`, `'r2'`)
 * - Stick directions (`'lx+'`, `'lx-'`, `'ly+'`, `'ly-'`, `'rx+'`, `'rx-'`, `'ry+'`, `'ry-'`)
 * - Mouse buttons (`'MouseLeft'`, `'MouseRight'`, `'MouseMiddle'`)
 * - Keyboard `KeyboardEvent.code` strings (`'Space'`, `'KeyW'`, `'ArrowUp'`, `'ShiftLeft'`, ...)
 */
export type ActionBinding =
  | ButtonInput
  | TriggerBinding
  | StickDirectionBinding
  | MouseButtonBinding
  | (string & {});

export interface AxisActionSpec {
  stick?: 'lx' | 'ly' | 'rx' | 'ry';
  deadzone?: number;
  negativeButtons?: ButtonInput[];
  positiveButtons?: ButtonInput[];
  negativeKeys?: string[];
  positiveKeys?: string[];
  invert?: boolean;
}

export interface ActionMapSpec<
  TActions extends string = string,
  TAxes extends string = string,
> {
  actions?: Record<TActions, ActionBinding[]>;
  axes?: Record<TAxes, AxisActionSpec>;
  /** Analog threshold (0..1) above which a trigger or stick direction counts as pressed. Default 0.45. */
  analogThreshold?: number;
  /** Attach window keyboard/mouse listeners automatically when `window` exists. Default true. */
  attachWindowListeners?: boolean;
  /** Optional DOM element for mouse button tracking (defaults to `window`). */
  mouseTarget?: EventTarget;
  /**
   * Call `preventDefault()` on bound navigation/scroll keys (`Space`, `Arrow*`, `Tab`) when focus
   * is not inside a form field. Default `true`.
   */
  preventDefaultKeys?: boolean;
}

export interface ActionState {
  pressed: boolean;
  justPressed: boolean;
  justReleased: boolean;
  heldMs: number;
  /** Analog intensity 0..1 (e.g. R2 pull depth, stick tilt magnitude, or 1 when digital key pressed). */
  value: number;
}

export interface ActionTracker<
  TActions extends string = string,
  TAxes extends string = string,
> {
  /** Poll once per frame with the latest `UnifiedInputState` and timestamp (ms). */
  update(input: UnifiedInputState, nowMs?: number): void;
  /** Digital + edge state for a declared action. */
  action(name: TActions): ActionState;
  /** Convenience boolean checks. */
  isPressed(name: TActions): boolean;
  justPressed(name: TActions): boolean;
  justReleased(name: TActions): boolean;
  /** Combined -1..+1 axis value fusing gamepad stick, buttons, and keyboard keys. */
  axis(name: TAxes): number;
  /** Marks a keyboard code as held or released, as a `keydown` / `keyup` would (useful in tests). */
  setKeyDown(code: string, down: boolean): void;
  setMouseButton(button: MouseButtonBinding, down: boolean): void;
  /** Clears all held states and detaches any window/DOM listeners. */
  dispose(): void;
}

const BUTTON_NAMES = new Set<string>([
  'cross',
  'circle',
  'square',
  'triangle',
  'l1',
  'r1',
  'l2Btn',
  'r2Btn',
  'l3',
  'r3',
  'up',
  'down',
  'left',
  'right',
  'create',
  'options',
  'ps',
  'touchpadClick',
]);

const SCROLL_NAV_KEYS = new Set<string>([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function evalBindingValue(
  binding: string,
  input: UnifiedInputState,
  keysDown: ReadonlySet<string>,
  mouseDown: ReadonlySet<MouseButtonBinding>,
  threshold: number
): number {
  // Ignore synthesized keyboard_mouse fallback states from DualSenseControllerManager so
  // explicit ActionMap keyboard bindings never collide with implicit fallback mappings.
  const useControllerInput = input.source !== 'keyboard_mouse';
  if (binding === 'l2') return useControllerInput ? input.l2 : 0;
  if (binding === 'r2') return useControllerInput ? input.r2 : 0;
  if (binding === 'lx+') return useControllerInput ? Math.max(0, input.lx) : 0;
  if (binding === 'lx-') return useControllerInput ? Math.max(0, -input.lx) : 0;
  if (binding === 'ly+') return useControllerInput ? Math.max(0, input.ly) : 0;
  if (binding === 'ly-') return useControllerInput ? Math.max(0, -input.ly) : 0;
  if (binding === 'rx+') return useControllerInput ? Math.max(0, input.rx) : 0;
  if (binding === 'rx-') return useControllerInput ? Math.max(0, -input.rx) : 0;
  if (binding === 'ry+') return useControllerInput ? Math.max(0, input.ry) : 0;
  if (binding === 'ry-') return useControllerInput ? Math.max(0, -input.ry) : 0;
  const button = resolveButtonName(binding);
  if (BUTTON_NAMES.has(button)) {
    return useControllerInput && input.buttons[button as ButtonName] ? 1 : 0;
  }
  if (binding === 'MouseLeft' || binding === 'MouseRight' || binding === 'MouseMiddle') {
    return mouseDown.has(binding) ? 1 : 0;
  }
  if (keysDown.has(binding)) {
    return Math.max(1, threshold);
  }
  return 0;
}

export function createActionTracker<
  TActions extends string = string,
  TAxes extends string = string,
>(spec: ActionMapSpec<TActions, TAxes>): ActionTracker<TActions, TAxes> {
  const threshold = spec.analogThreshold ?? 0.45;
  const actionsDef = (spec.actions ?? {}) as Record<string, ActionBinding[]>;
  const axesDef = (spec.axes ?? {}) as Record<string, AxisActionSpec>;
  const preventDefaultKeys = spec.preventDefaultKeys !== false;

  // Collect bound scroll/navigation keys so only keys this tracker actually uses are prevented.
  const boundPreventKeys = new Set<string>();
  for (const bindings of Object.values(actionsDef)) {
    for (const b of bindings) {
      if (SCROLL_NAV_KEYS.has(b)) boundPreventKeys.add(b);
    }
  }
  for (const def of Object.values(axesDef)) {
    for (const k of def.negativeKeys ?? []) {
      if (SCROLL_NAV_KEYS.has(k)) boundPreventKeys.add(k);
    }
    for (const k of def.positiveKeys ?? []) {
      if (SCROLL_NAV_KEYS.has(k)) boundPreventKeys.add(k);
    }
  }

  const keysDown = new Set<string>();
  const latchedKeysDown = new Set<string>();
  const mouseDown = new Set<MouseButtonBinding>();
  const latchedMouseDown = new Set<MouseButtonBinding>();

  const states = new Map<string, ActionState>();
  const pressedAt = new Map<string, number>();
  const axisValues = new Map<string, number>();

  for (const name of Object.keys(actionsDef)) {
    states.set(name, { pressed: false, justPressed: false, justReleased: false, heldMs: 0, value: 0 });
  }
  for (const name of Object.keys(axesDef)) {
    axisValues.set(name, 0);
  }

  const mapMouseButton = (button: number): MouseButtonBinding | null => {
    if (button === 0) return 'MouseLeft';
    if (button === 1) return 'MouseMiddle';
    if (button === 2) return 'MouseRight';
    return null;
  };

  const onKeyDown = (e: Event) => {
    const ke = e as KeyboardEvent;
    if (!ke.code) return;
    if (
      preventDefaultKeys &&
      boundPreventKeys.has(ke.code) &&
      !ke.ctrlKey &&
      !ke.metaKey &&
      !ke.altKey &&
      !isEditableTarget(ke.target)
    ) {
      ke.preventDefault();
    }
    if (!keysDown.has(ke.code)) {
      latchedKeysDown.add(ke.code);
    }
    keysDown.add(ke.code);
  };
  const onKeyUp = (e: Event) => {
    const ke = e as KeyboardEvent;
    if (ke.code) keysDown.delete(ke.code);
  };
  const onPointerDown = (e: Event) => {
    const pe = e as PointerEvent;
    const mapped = mapMouseButton(pe.button);
    if (mapped) {
      if (!mouseDown.has(mapped)) latchedMouseDown.add(mapped);
      mouseDown.add(mapped);
    }
  };
  const onPointerUp = (e: Event) => {
    const pe = e as PointerEvent;
    const mapped = mapMouseButton(pe.button);
    if (mapped) mouseDown.delete(mapped);
  };
  const onBlur = () => {
    keysDown.clear();
    latchedKeysDown.clear();
    mouseDown.clear();
    latchedMouseDown.clear();
  };

  const shouldAttach = spec.attachWindowListeners !== false && typeof window !== 'undefined';
  const mouseTarget: EventTarget | undefined =
    spec.mouseTarget ?? (typeof window !== 'undefined' ? window : undefined);

  if (shouldAttach) {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    mouseTarget?.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
  }

  const EMPTY_STATE: ActionState = {
    pressed: false,
    justPressed: false,
    justReleased: false,
    heldMs: 0,
    value: 0,
  };

  return {
    update(input: UnifiedInputState, nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
      const effectiveKeys =
        latchedKeysDown.size > 0 ? new Set([...keysDown, ...latchedKeysDown]) : keysDown;
      const effectiveMouse =
        latchedMouseDown.size > 0 ? new Set([...mouseDown, ...latchedMouseDown]) : mouseDown;
      latchedKeysDown.clear();
      latchedMouseDown.clear();

      for (const [name, bindings] of Object.entries(actionsDef)) {
        let maxVal = 0;
        for (const b of bindings) {
          const v = evalBindingValue(b, input, effectiveKeys, effectiveMouse, threshold);
          if (v > maxVal) maxVal = v;
        }
        const pressed = maxVal >= threshold;
        const prev = states.get(name)!;
        const justPressed = pressed && !prev.pressed;
        const justReleased = !pressed && prev.pressed;

        if (justPressed) {
          pressedAt.set(name, nowMs);
        } else if (!pressed) {
          pressedAt.delete(name);
        }

        const startAt = pressedAt.get(name);
        prev.pressed = pressed;
        prev.justPressed = justPressed;
        prev.justReleased = justReleased;
        prev.heldMs = pressed && startAt !== undefined ? Math.max(0, nowMs - startAt) : 0;
        prev.value = Math.max(0, Math.min(1, maxVal));
      }

      const useControllerInput = input.source !== 'keyboard_mouse';
      for (const [name, def] of Object.entries(axesDef)) {
        let value = 0;
        if (def.stick && useControllerInput) {
          const raw = input[def.stick];
          const dz = def.deadzone ?? 0.08;
          value = applyDeadzone(raw, dz);
        }
        let digital = 0;
        if (useControllerInput && def.negativeButtons?.some((b) => input.buttons[resolveButtonName(b)])) digital -= 1;
        if (useControllerInput && def.positiveButtons?.some((b) => input.buttons[resolveButtonName(b)])) digital += 1;
        if (def.negativeKeys?.some((k) => effectiveKeys.has(k))) digital -= 1;
        if (def.positiveKeys?.some((k) => effectiveKeys.has(k))) digital += 1;

        const combined = Math.abs(digital) > Math.abs(value) ? digital : value;
        const clamped = Math.max(-1, Math.min(1, combined));
        axisValues.set(name, def.invert ? -clamped : clamped);
      }
    },

    action(name) {
      return states.get(name) ?? EMPTY_STATE;
    },

    isPressed(name) {
      return states.get(name)?.pressed ?? false;
    },

    justPressed(name) {
      return states.get(name)?.justPressed ?? false;
    },

    justReleased(name) {
      return states.get(name)?.justReleased ?? false;
    },

    axis(name) {
      return axisValues.get(name) ?? 0;
    },

    setKeyDown(code, down) {
      if (down) {
        if (!keysDown.has(code)) latchedKeysDown.add(code);
        keysDown.add(code);
      } else {
        keysDown.delete(code);
      }
    },

    setMouseButton(button, down) {
      if (down) {
        if (!mouseDown.has(button)) latchedMouseDown.add(button);
        mouseDown.add(button);
      } else {
        mouseDown.delete(button);
      }
    },

    dispose() {
      if (shouldAttach) {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        mouseTarget?.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerup', onPointerUp);
      }
      keysDown.clear();
      latchedKeysDown.clear();
      mouseDown.clear();
      latchedMouseDown.clear();
      pressedAt.clear();
    },
  };
}
