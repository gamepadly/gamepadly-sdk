import { applyDeadzone, type ButtonName, type UnifiedInputState } from '../hid/index.js';
import { BUTTON_ALIASES, resolveButtonName, type ButtonInput } from './buttons.js';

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
  /**
   * Timing for `repeated()`, for menus that keep moving while a direction is held: the first repeat
   * comes `delayMs` after the press, then one every `intervalMs`. Default `{ delayMs: 400, intervalMs: 100 }`.
   */
  repeat?: { delayMs?: number; intervalMs?: number };
  /**
   * Keep actions whose inputs are already held when the map is created released until they are let
   * go, so the button that closed a menu or started the game does not also fire a game action.
   * Default `false`.
   */
  ignoreHeldOnStart?: boolean;
}

/** The bindings of an action map, as plain JSON-safe data (for saving and restoring player remaps). */
export interface ActionBindings<TActions extends string = string, TAxes extends string = string> {
  actions: Record<TActions, ActionBinding[]>;
  axes: Record<TAxes, AxisActionSpec>;
}

export interface ActionState {
  pressed: boolean;
  justPressed: boolean;
  justReleased: boolean;
  heldMs: number;
  /** True on the press, then once per repeat interval while held (see `ActionMapSpec.repeat`). */
  repeated: boolean;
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
  /**
   * True on the update the action is pressed, then again every repeat interval while it stays held.
   * Use it to move through menus with a held direction.
   */
  repeated(name: TActions): boolean;
  /** Combined -1..+1 axis value fusing gamepad stick, buttons, and keyboard keys. */
  axis(name: TAxes): number;
  /** A copy of the current bindings, safe to `JSON.stringify()` and pass back to `setBindings()`. */
  getBindings(): ActionBindings<TActions, TAxes>;
  /**
   * Replaces the bindings of the listed actions and axes; the others keep theirs. Names the map does
   * not declare are ignored, so bindings saved by an older version of the game load safely. A rebound
   * action stays released until its inputs are released, so the press used to pick a binding does not
   * also trigger the action.
   */
  setBindings(bindings: {
    actions?: Partial<Record<TActions, ActionBinding[]>>;
    axes?: Partial<Record<TAxes, AxisActionSpec>>;
  }): void;
  /**
   * The input that went down during the latest `update()`, as a binding: a controller button
   * (position names such as `'south'` for face buttons), `'l2'` / `'r2'`, a stick direction, a
   * `KeyboardEvent.code` or a mouse button. `null` when nothing new was pressed. For "press a button
   * for Jump" screens.
   */
  lastPressed(): ActionBinding | null;
  /** Marks a keyboard code as held or released, as a `keydown` / `keyup` would (useful in tests). */
  setKeyDown(code: string, down: boolean): void;
  setMouseButton(button: MouseButtonBinding, down: boolean): void;
  /** Clears held keyboard/mouse inputs and repeat timers without detaching DOM listeners (e.g. when opening a modal). */
  clearHeld(): void;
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
  'mute',
  'fnL',
  'fnR',
  'paddleL',
  'paddleR',
  'sl',
  'sr',
  'c',
]);

/** Controller buttons in the order `lastPressed()` checks them, with the name it reports. */
const CAPTURE_BUTTONS: ReadonlyArray<[ButtonName, ActionBinding]> = [
  ['cross', 'south'],
  ['circle', 'east'],
  ['square', 'west'],
  ['triangle', 'north'],
  ['l1', 'l1'],
  ['r1', 'r1'],
  ['l3', 'l3'],
  ['r3', 'r3'],
  ['up', 'up'],
  ['down', 'down'],
  ['left', 'left'],
  ['right', 'right'],
  ['create', 'select'],
  ['options', 'start'],
  ['ps', 'home'],
  ['touchpadClick', 'touchpadClick'],
  ['mute', 'mute'],
  ['fnL', 'fnL'],
  ['fnR', 'fnR'],
  ['paddleL', 'paddleL'],
  ['paddleR', 'paddleR'],
  ['sl', 'sl'],
  ['sr', 'sr'],
  ['c', 'c'],
];
const CAPTURE_ANALOG = ['l2', 'r2', 'lx-', 'lx+', 'ly-', 'ly+', 'rx-', 'rx+', 'ry-', 'ry+'] as const;

const CONTROLLER_BINDINGS = new Set<string>([
  ...BUTTON_NAMES,
  ...Object.keys(BUTTON_ALIASES),
  ...CAPTURE_ANALOG,
]);

/**
 * Whether a binding is a controller input (a button, `'l2'` / `'r2'` or a stick direction) rather than
 * a keyboard key or mouse button. Use it to replace only the controller side of an action when a
 * player remaps it, so keyboard bindings keep working.
 */
export function isControllerBinding(binding: string): boolean {
  return CONTROLLER_BINDINGS.has(binding);
}

const SCROLL_NAV_KEYS = new Set<string>([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

function getEventTarget(ev: Event): EventTarget | null {
  if (typeof (ev as { composedPath?: () => EventTarget[] }).composedPath === 'function') {
    const path = (ev as { composedPath: () => EventTarget[] }).composedPath();
    if (path && path.length > 0) return path[0];
  }
  return ev.target;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION';
}

const MENU_LIKE_ROLES = new Set([
  'menuitem',
  'menuitemradio',
  'menuitemcheckbox',
  'tab',
  'option',
  'menu',
  'listbox',
]);

const INTERACTIVE_ROLES = new Set(['button', ...MENU_LIKE_ROLES]);

const INTERACTIVE_SELECTOR =
  'button, summary, a[href], [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="tab"], [role="option"], [role="menu"], [role="listbox"]';

function getInteractiveControlInfo(target: EventTarget | null): { kind: string; expanded: boolean } | null {
  if (!target || typeof target !== 'object') return null;
  const el = target as {
    tagName?: string;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => Element | null;
  };
  const readAttr = (node: { getAttribute?: (name: string) => string | null }, name: string) =>
    typeof node.getAttribute === 'function' ? node.getAttribute(name) : null;

  const role = (readAttr(el, 'role') || '').toLowerCase();
  const tag = (el.tagName || '').toUpperCase();
  if (INTERACTIVE_ROLES.has(role)) {
    return { kind: role, expanded: readAttr(el, 'aria-expanded') === 'true' };
  }
  if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A') {
    return { kind: tag.toLowerCase(), expanded: readAttr(el, 'aria-expanded') === 'true' };
  }
  if (typeof el.closest === 'function') {
    try {
      const hit = el.closest(INTERACTIVE_SELECTOR);
      if (hit) {
        const hitRole = (hit.getAttribute('role') || '').toLowerCase();
        const kind = INTERACTIVE_ROLES.has(hitRole) ? hitRole : hit.tagName.toLowerCase();
        return { kind, expanded: hit.getAttribute('aria-expanded') === 'true' };
      }
    } catch {
      // ignore synthetic or partial DOM implementations
    }
  }
  return null;
}

function isInteractiveControlKey(target: EventTarget | null, code: string): boolean {
  const info = getInteractiveControlInfo(target);
  if (!info) return false;
  if (code === 'Space' || code === 'Enter' || code === 'Tab') return true;
  if (info.expanded && code === 'Escape') return true;
  if (
    MENU_LIKE_ROLES.has(info.kind) &&
    (code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Home' ||
      code === 'End' ||
      code === 'Escape')
  ) {
    return true;
  }
  return false;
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
  const repeatDelayMs = spec.repeat?.delayMs ?? 400;
  const repeatIntervalMs = Math.max(1, spec.repeat?.intervalMs ?? 100);
  const copyAxis = (def: AxisActionSpec): AxisActionSpec => ({
    ...def,
    ...(def.negativeButtons ? { negativeButtons: [...def.negativeButtons] } : {}),
    ...(def.positiveButtons ? { positiveButtons: [...def.positiveButtons] } : {}),
    ...(def.negativeKeys ? { negativeKeys: [...def.negativeKeys] } : {}),
    ...(def.positiveKeys ? { positiveKeys: [...def.positiveKeys] } : {}),
  });
  // Own copies, so setBindings() never mutates the caller's spec.
  const actionsDef: Record<string, ActionBinding[]> = {};
  for (const [name, bindings] of Object.entries((spec.actions ?? {}) as Record<string, ActionBinding[]>)) {
    actionsDef[name] = [...bindings];
  }
  const axesDef: Record<string, AxisActionSpec> = {};
  for (const [name, def] of Object.entries((spec.axes ?? {}) as Record<string, AxisActionSpec>)) {
    axesDef[name] = copyAxis(def);
  }
  const preventDefaultKeys = spec.preventDefaultKeys !== false;

  // Collect bound scroll/navigation keys so only keys this tracker actually uses are prevented.
  const boundPreventKeys = new Set<string>();
  const collectPreventKeys = () => {
    boundPreventKeys.clear();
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
  };
  collectPreventKeys();

  // Actions rebound by setBindings() stay released until their inputs are released.
  const heldSinceRebind = new Set<string>(spec.ignoreHeldOnStart ? Object.keys(actionsDef) : []);
  // Actions held specifically by a controller binding across clearHeld() / blur stay suppressed
  // until their controller binding releases, without swallowing fresh keyboard presses or unrelated actions.
  const activeControllerActions = new Set<string>();
  const heldControllerOnClear = new Set<string>();
  const nextRepeatAt = new Map<string, number>();
  // For lastPressed(): controller bindings held at the previous update, and the latest new press.
  let prevControllerDown = new Set<ActionBinding>();
  let lastPressedBinding: ActionBinding | null = null;

  const keysDown = new Set<string>();
  const latchedKeysDown = new Set<string>();
  const mouseDown = new Set<MouseButtonBinding>();
  const latchedMouseDown = new Set<MouseButtonBinding>();

  const states = new Map<string, ActionState>();
  const pressedAt = new Map<string, number>();
  const axisValues = new Map<string, number>();

  for (const name of Object.keys(actionsDef)) {
    states.set(name, { pressed: false, justPressed: false, justReleased: false, heldMs: 0, repeated: false, value: 0 });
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

  const resetOutputs = () => {
    for (const st of states.values()) {
      st.pressed = false;
      st.justPressed = false;
      st.justReleased = false;
      st.heldMs = 0;
      st.repeated = false;
      st.value = 0;
    }
    for (const name of axisValues.keys()) {
      axisValues.set(name, 0);
    }
  };

  const clearHeldInputs = () => {
    keysDown.clear();
    latchedKeysDown.clear();
    mouseDown.clear();
    latchedMouseDown.clear();
    pressedAt.clear();
    nextRepeatAt.clear();
    lastPressedBinding = null;
    // Keep any controller-held actions suppressed until their physical button/trigger is released
    // so blur() or clearHeld() never causes a spurious second justPressed/repeated edge.
    for (const name of activeControllerActions) {
      heldControllerOnClear.add(name);
    }
    activeControllerActions.clear();
    resetOutputs();
  };

  const onKeyDown = (e: Event) => {
    const ke = e as KeyboardEvent;
    if (!ke.code) return;
    const target = getEventTarget(ke);
    if (isEditableTarget(target) || isInteractiveControlKey(target, ke.code)) return;
    if (
      preventDefaultKeys &&
      boundPreventKeys.has(ke.code) &&
      !ke.ctrlKey &&
      !ke.metaKey &&
      !ke.altKey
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
    if (isEditableTarget(getEventTarget(pe))) return;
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
  const onPointerCancel = () => {
    mouseDown.clear();
  };
  const onContextMenu = () => {
    mouseDown.delete('MouseRight');
  };
  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      clearHeldInputs();
    }
  };
  const onBlur = () => {
    clearHeldInputs();
  };

  const shouldAttach = spec.attachWindowListeners !== false && typeof window !== 'undefined';
  const mouseTarget: EventTarget | undefined =
    spec.mouseTarget ?? (typeof window !== 'undefined' ? window : undefined);
  const docTarget: Document | undefined = shouldAttach && typeof document !== 'undefined' ? document : undefined;

  if (shouldAttach) {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    mouseTarget?.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('contextmenu', onContextMenu);
    docTarget?.addEventListener('visibilitychange', onVisibilityChange);
  }

  const EMPTY_STATE: ActionState = {
    pressed: false,
    justPressed: false,
    justReleased: false,
    heldMs: 0,
    repeated: false,
    value: 0,
  };

  return {
    update(input: UnifiedInputState, nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
      const effectiveKeys =
        latchedKeysDown.size > 0 ? new Set([...keysDown, ...latchedKeysDown]) : keysDown;
      const effectiveMouse =
        latchedMouseDown.size > 0 ? new Set([...mouseDown, ...latchedMouseDown]) : mouseDown;
      const newKeys = [...latchedKeysDown];
      const newMouse = [...latchedMouseDown];
      latchedKeysDown.clear();
      latchedMouseDown.clear();

      const useControllerInput = input.source !== 'keyboard_mouse';
      const controllerDown = new Set<ActionBinding>();
      if (useControllerInput) {
        for (const [button, binding] of CAPTURE_BUTTONS) {
          if (input.buttons[button]) controllerDown.add(binding);
        }
        for (const binding of CAPTURE_ANALOG) {
          if (evalBindingValue(binding, input, keysDown, mouseDown, threshold) >= threshold) controllerDown.add(binding);
        }
      }
      lastPressedBinding = null;
      for (const binding of controllerDown) {
        if (!prevControllerDown.has(binding)) {
          lastPressedBinding = binding;
          break;
        }
      }
      lastPressedBinding ??= newKeys[0] ?? newMouse[0] ?? null;
      prevControllerDown = controllerDown;

      activeControllerActions.clear();
      for (const [name, bindings] of Object.entries(actionsDef)) {
        let controllerVal = 0;
        let nonControllerVal = 0;
        for (const b of bindings) {
          const v = evalBindingValue(b, input, effectiveKeys, effectiveMouse, threshold);
          if (isControllerBinding(b)) {
            if (v > controllerVal) controllerVal = v;
          } else if (v > nonControllerVal) {
            nonControllerVal = v;
          }
        }
        const controllerHeld = controllerVal >= threshold;
        if (controllerHeld) activeControllerActions.add(name);

        let effectiveControllerVal = controllerVal;
        if (heldControllerOnClear.has(name)) {
          if (controllerHeld) {
            effectiveControllerVal = 0;
          } else {
            heldControllerOnClear.delete(name);
          }
        }

        const maxVal = Math.max(effectiveControllerVal, nonControllerVal);
        let pressed = maxVal >= threshold;
        let suppressed = false;
        if (heldSinceRebind.has(name)) {
          if (pressed) {
            pressed = false;
            suppressed = true;
          } else {
            heldSinceRebind.delete(name);
          }
        }
        const prev = states.get(name)!;
        const justPressed = pressed && !prev.pressed;
        const justReleased = !pressed && prev.pressed;

        let repeated = false;
        if (justPressed) {
          pressedAt.set(name, nowMs);
          nextRepeatAt.set(name, nowMs + repeatDelayMs);
          repeated = true;
        } else if (pressed) {
          const due = nextRepeatAt.get(name);
          if (due !== undefined && nowMs >= due) {
            repeated = true;
            nextRepeatAt.set(name, nowMs + repeatIntervalMs);
          }
        } else {
          pressedAt.delete(name);
          nextRepeatAt.delete(name);
        }

        const startAt = pressedAt.get(name);
        prev.pressed = pressed;
        prev.justPressed = justPressed;
        prev.justReleased = justReleased;
        prev.repeated = repeated;
        prev.heldMs = pressed && startAt !== undefined ? Math.max(0, nowMs - startAt) : 0;
        prev.value = suppressed ? 0 : Math.max(0, Math.min(1, maxVal));
      }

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

    repeated(name) {
      return states.get(name)?.repeated ?? false;
    },

    axis(name) {
      return axisValues.get(name) ?? 0;
    },

    getBindings() {
      const actions: Record<string, ActionBinding[]> = {};
      for (const [name, bindings] of Object.entries(actionsDef)) actions[name] = [...bindings];
      const axes: Record<string, AxisActionSpec> = {};
      for (const [name, def] of Object.entries(axesDef)) axes[name] = copyAxis(def);
      return { actions, axes } as ActionBindings<TActions, TAxes>;
    },

    setBindings(bindings) {
      for (const [name, list] of Object.entries(bindings.actions ?? {}) as Array<[string, ActionBinding[] | undefined]>) {
        if (!Object.prototype.hasOwnProperty.call(actionsDef, name) || !Array.isArray(list)) continue;
        actionsDef[name] = list.filter((b): b is ActionBinding => typeof b === 'string');
        heldSinceRebind.add(name);
        heldControllerOnClear.delete(name);
      }
      for (const [name, def] of Object.entries(bindings.axes ?? {}) as Array<[string, AxisActionSpec | undefined]>) {
        if (!Object.prototype.hasOwnProperty.call(axesDef, name) || !def || typeof def !== 'object') continue;
        axesDef[name] = copyAxis(def);
      }
      collectPreventKeys();
    },

    lastPressed() {
      return lastPressedBinding;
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

    clearHeld() {
      clearHeldInputs();
    },

    dispose() {
      if (shouldAttach) {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        mouseTarget?.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('contextmenu', onContextMenu);
        docTarget?.removeEventListener('visibilitychange', onVisibilityChange);
      }
      keysDown.clear();
      latchedKeysDown.clear();
      mouseDown.clear();
      latchedMouseDown.clear();
      pressedAt.clear();
      nextRepeatAt.clear();
      heldSinceRebind.clear();
      heldControllerOnClear.clear();
      activeControllerActions.clear();
      prevControllerDown.clear();
      lastPressedBinding = null;
      resetOutputs();
    },
  };
}
