/**
 * Non-invasive Shadow DOM Switch / Pocket Virtual Handheld Shell (`@gamepadly/sdk/handheld`).
 *
 * Wraps any game stage container via `<slot></slot>` inside an isolated Shadow Root:
 * - Zero framework dependencies (works with React, Vue, Phaser, Three.js, Godot, plain HTML).
 * - Zero overlap on the game canvas: Switch-style split left/right grips in landscape,
 *   Game Boy / Pocket monoblock chassis in portrait, and transparent zero-overhead passthrough
 *   when disabled (`setEnabled(false)`).
 * - Dual-track input injection:
 *   1. Native `@gamepadly/sdk` target (`DualSenseControllerManager` or `GamepadlyHub`)
 *   2. Optional W3C `navigator.getGamepads()` shim (`injectGamepadApi: true`) for third-party web games.
 */
import type { ButtonName, DualSenseControllerManager, VirtualInputSnapshot } from '../hid/index.js';
import type { GamepadlyHub } from '../hub.js';
import { triggerMobileUiTick } from '../haptics/mobileVibrate.js';
import { installVirtualGamepadShim, type VirtualGamepadShimHandle } from './gamepadShim.js';
import {
  computeDpadDirections,
  computeStickVector,
  createHandheldController,
  createLinearTriggerDragState,
  isHandheldControlActive,
  resolveHandheldLayoutMode,
  stepLinearTriggerDrag,
  type DpadDirectionState,
  type HandheldControlHighlight,
  type HandheldController,
  type HandheldLabelStyle,
  type HandheldLayoutOption,
  type HandheldResolvedLayout,
  type HandheldTheme,
  type LinearTriggerDragState,
} from './math.js';
import { HANDHELD_STYLES } from './styles.js';

export type HandheldInputTarget = DualSenseControllerManager | GamepadlyHub;

export interface HandheldShellOptions {
  /** Optional `@gamepadly/sdk` hub or controller manager to inject virtual inputs into natively. */
  target?: HandheldInputTarget | null;
  /** Also inject into browser standard `navigator.getGamepads()` for non-SDK / third-party games (default `false`). */
  injectGamepadApi?: boolean;
  /** Whether the handheld chassis starts enabled (default `true`). When `false`, renders transparent `<slot>` passthrough. */
  enabled?: boolean;
  /** Hardware form factor: `'auto'` (Switch in landscape, Pocket in portrait), `'switch'`, or `'pocket'` (default `'auto'`). */
  layout?: HandheldLayoutOption;
  /** Industrial shell colorway: `'graphite'` (default), `'classic'`, or `'midnight'`. */
  theme?: HandheldTheme;
  /** Button & shoulder cap legends: `'nintendo'` (`L / ZL / ZR / R` + `X / Y / A / B`; default), `'standard'` (`LT / LB / RB / RT` + `Y / X / B / A`), or `'numbered'` (`L2 / L1 / R1 / R2`). */
  labelStyle?: HandheldLabelStyle;
  /** Whether the host container is currently filling fullscreen `100vw x 100dvh` (removes outer border-radius). */
  fullscreen?: boolean;
  /** Optional active-button/axis highlighting metadata so players immediately spot the controls a game uses. */
  activeControls?: HandheldControlHighlight;
  /** Optional tactile feedback on button/stick presses: `navigator.vibrate()` on Android and WebKit Taptic tick on iOS 17.4+ (default `true`; silent no-op on desktop). */
  haptics?: boolean;
  /** Fired on first/any user gesture inside the handheld controls (useful for unlocking host Web Audio). */
  onUserGesture?: () => void;
  /** Fired when resolved layout (`'switch' | 'pocket'`) changes. */
  onLayoutChange?: (layout: HandheldResolvedLayout) => void;
}

export interface HandheldShellHandle {
  /** Underlying virtual input controller (`getSnapshot()` compatible with `VirtualInputSource`). */
  readonly controller: HandheldController;
  /** The host DOM element whose Shadow Root renders the handheld chassis around its light-DOM children. */
  readonly host: HTMLElement;
  /** Show/activate or fold into transparent passthrough without unmounting the game inside `<slot>`. */
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  setLayout(layout: HandheldLayoutOption): void;
  getLayout(): HandheldResolvedLayout;
  setTheme(theme: HandheldTheme): void;
  getTheme(): HandheldTheme;
  setLabelStyle(style: HandheldLabelStyle): void;
  setFullscreen(fullscreen: boolean): void;
  setActiveControls(highlight: HandheldControlHighlight | undefined): void;
  getSnapshot(): Readonly<VirtualInputSnapshot>;
  /** Detaches listeners, virtual input target, optional Gamepad API shim, and resets Shadow Root to `<slot>`. */
  dispose(): void;
}

function isHub(target: HandheldInputTarget): target is GamepadlyHub {
  return typeof (target as GamepadlyHub).attachVirtualInput === 'function';
}

function isIosTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
}

interface TouchHapticsEngine {
  pulse(ms?: number): void;
  dispose(): void;
}

let iosSwitchCounter = 0;

/**
 * Tactile feedback on button/stick presses:
 * - Android browsers: `navigator.vibrate(10..16ms)` (reliable spin-up across both LRA & ERM motors)
 * - iOS 17.4+/18+ Safari: best-effort native WebKit Taptic tick via light-DOM
 *   `<label for="..."><input id="..." type="checkbox" switch></label>`
 * - Desktop / unsupported environments: zero-DOM silent no-op.
 */
function createTouchHaptics(enabled: boolean): TouchHapticsEngine {
  let iosHost: HTMLDivElement | null = null;
  let iosLabel: HTMLLabelElement | null = null;
  let iosInput: HTMLInputElement | null = null;
  let lastIosPulseAt = 0;

  const ensureIosSwitch = (): HTMLLabelElement | null => {
    if (iosLabel && iosLabel.isConnected) return iosLabel;
    if (typeof document === 'undefined' || !document.body) return null;
    try {
      const hostWrap = document.createElement('div');
      hostWrap.setAttribute('aria-hidden', 'true');
      hostWrap.style.position = 'fixed';
      hostWrap.style.top = '0';
      hostWrap.style.left = '0';
      hostWrap.style.width = '1px';
      hostWrap.style.height = '1px';
      hostWrap.style.opacity = '0.001';
      hostWrap.style.pointerEvents = 'none';
      hostWrap.style.overflow = 'hidden';
      hostWrap.style.margin = '0';
      hostWrap.style.padding = '0';
      const stopBubble = (ev: Event) => {
        ev.stopPropagation();
      };
      hostWrap.addEventListener('click', stopBubble);
      hostWrap.addEventListener('input', stopBubble);
      hostWrap.addEventListener('change', stopBubble);

      const switchId = `gp-hh-ios-haptic-${++iosSwitchCounter}`;
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.setAttribute('for', switchId);
      label.htmlFor = switchId;
      const input = document.createElement('input');
      input.id = switchId;
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      input.setAttribute('aria-hidden', 'true');
      input.style.pointerEvents = 'none';
      label.appendChild(input);
      hostWrap.appendChild(label);
      document.body.appendChild(hostWrap);
      iosHost = hostWrap;
      iosLabel = label;
      iosInput = input;
      return label;
    } catch {
      return null;
    }
  };

  return {
    pulse(ms = 14) {
      if (!enabled) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        triggerMobileUiTick(ms);
        return;
      }
      if (!isIosTouchDevice()) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastIosPulseAt < 20) return;
      lastIosPulseAt = now;
      const label = ensureIosSwitch();
      if (!label) return;
      try {
        label.click();
        if (iosInput && typeof document !== 'undefined' && document.activeElement === iosInput) {
          iosInput.blur?.();
        }
      } catch {
        // Silent fallback on older iOS or restricted webviews
      }
    },
    dispose() {
      if (iosHost) {
        try {
          iosHost.remove?.();
        } catch {
          // ignore
        }
        iosHost = null;
      }
      iosLabel = null;
      iosInput = null;
    },
  };
}

function resolveHostElement(hostOrSelector: HTMLElement | string): HTMLElement {
  if (typeof hostOrSelector !== 'string') return hostOrSelector;
  if (typeof document === 'undefined') {
    throw new Error('mountHandheld(selector): document is not available in this environment');
  }
  const el = document.querySelector<HTMLElement>(hostOrSelector);
  if (!el) {
    throw new Error(`mountHandheld: element not found for selector "${hostOrSelector}"`);
  }
  return el;
}

const activeMounts = new WeakMap<HTMLElement, () => void>();

/**
 * Wraps `host` in an isolated Shadow DOM Switch / Pocket handheld chassis around `<slot></slot>`.
 * Safe to call repeatedly on the same host (automatically disposes any previous instance and reuses its open Shadow Root).
 */
export function mountHandheld(
  hostOrSelector: HTMLElement | string,
  options: HandheldShellOptions = {}
): HandheldShellHandle {
  const host = resolveHostElement(hostOrSelector);
  const priorDispose = activeMounts.get(host);
  if (priorDispose) {
    try {
      priorDispose();
    } catch {
      // ignore
    }
  }

  let enabled = options.enabled ?? true;
  let layoutOpt: HandheldLayoutOption = options.layout ?? 'auto';
  let theme: HandheldTheme = options.theme ?? 'graphite';
  let labelStyle: HandheldLabelStyle = options.labelStyle ?? 'nintendo';
  let fullscreen = Boolean(options.fullscreen);
  let activeControls = options.activeControls;
  const hapticsEnabled = options.haptics !== false;
  const touchHaptics = createTouchHaptics(hapticsEnabled);
  const pulseVibrate = (ms = 14) => touchHaptics.pulse(ms);
  let disposed = false;

  const resolveLegendSet = (style: HandheldLabelStyle) =>
    style === 'standard'
      ? {
          l1: 'LB',
          l2: 'LT',
          r1: 'RB',
          r2: 'RT',
          triangle: 'Y',
          square: 'X',
          circle: 'B',
          cross: 'A',
          brand: 'xbox' as const,
        }
      : style === 'numbered'
        ? {
            l1: 'L1',
            l2: 'L2',
            r1: 'R1',
            r2: 'R2',
            triangle: 'Y',
            square: 'X',
            circle: 'B',
            cross: 'A',
            brand: 'generic' as const,
          }
        : {
            l1: 'L',
            l2: 'ZL',
            r1: 'R',
            r2: 'ZR',
            triangle: 'X',
            square: 'Y',
            circle: 'A',
            cross: 'B',
            brand: 'nintendo' as const,
          };

  const initialLegends = resolveLegendSet(labelStyle);
  const controller = createHandheldController(options.enabled ?? true, initialLegends.brand);

  const detachTarget = options.target
    ? isHub(options.target)
      ? options.target.attachVirtualInput(controller)
      : options.target.setVirtualInputSource(controller)
    : null;

  const shim: VirtualGamepadShimHandle | null = options.injectGamepadApi
    ? installVirtualGamepadShim(controller)
    : null;
  shim?.syncConnection(enabled);

  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '';

  const styleEl = document.createElement('style');
  styleEl.textContent = HANDHELD_STYLES;
  shadow.appendChild(styleEl);

  const root = document.createElement('div');
  root.className = 'gp-hh';
  root.setAttribute('data-gp-handheld', 'true');
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-enabled', enabled ? 'true' : 'false');
  root.setAttribute('data-fullscreen', fullscreen ? 'true' : 'false');

  // --- Recessed Screen Bezel wrapping light-DOM game content via <slot> ---
  const bezel = document.createElement('div');
  bezel.className = 'gp-hh-bezel';
  const screen = document.createElement('div');
  screen.className = 'gp-hh-screen';
  const slot = document.createElement('slot');
  screen.appendChild(slot);
  bezel.appendChild(screen);

  const chin = document.createElement('div');
  chin.className = 'gp-hh-chin';
  const bezelSlot = document.createElement('slot');
  bezelSlot.name = 'bezel';
  bezelSlot.setAttribute('name', 'bezel');
  const defaultChin = document.createElement('div');
  defaultChin.className = 'gp-hh-chin-default';
  defaultChin.setAttribute('aria-hidden', 'true');
  defaultChin.innerHTML =
    '<span class="gp-hh-led-group"><span class="gp-hh-led"></span><span>HANDHELD</span></span>' +
    '<span class="gp-hh-speaker"><i></i><i></i><i></i><i></i><i></i></span>';
  bezelSlot.appendChild(defaultChin);
  chin.appendChild(bezelSlot);
  bezel.appendChild(chin);
  root.appendChild(bezel);

  const hinge = document.createElement('div');
  hinge.className = 'gp-hh-hinge';
  hinge.setAttribute('aria-hidden', 'true');
  hinge.innerHTML =
    '<span class="gp-hh-hinge-cap"></span>' +
    '<span class="gp-hh-hinge-barrel"></span>' +
    '<span class="gp-hh-hinge-cap gp-hh-hinge-cap-r"><span class="gp-hh-led"></span></span>';

  const spk = document.createElement('div');
  spk.className = 'gp-hh-spk';
  spk.setAttribute('aria-hidden', 'true');
  spk.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>';

  const cleanups: Array<() => void> = [];
  const abortHandlers: Array<() => void> = [];
  const controlElements = new Map<string, HTMLElement>();

  const nowMs = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

  const VISUAL_FLASH_MIN_MS = 115;

  interface VisualFlashHandle {
    setHeld(down: boolean): void;
    clearImmediate(): void;
  }

  const createVisualFlash = (
    el: HTMLElement,
    opts: { attr?: 'data-pressed' | 'data-engaged'; syncAriaPressed?: boolean } = {}
  ): VisualFlashHandle => {
    const attr = opts.attr ?? 'data-pressed';
    const syncAria = Boolean(opts.syncAriaPressed);
    let pressedAt: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const clearImmediate = () => {
      clearTimer();
      pressedAt = null;
      el.setAttribute(attr, 'false');
      el.setAttribute('data-flash', 'false');
      if (syncAria) el.setAttribute('aria-pressed', 'false');
    };

    cleanups.push(clearTimer);

    return {
      setHeld(down: boolean) {
        el.setAttribute(attr, down ? 'true' : 'false');
        if (syncAria) el.setAttribute('aria-pressed', down ? 'true' : 'false');
        if (down) {
          clearTimer();
          pressedAt = nowMs();
          el.setAttribute('data-flash', 'true');
          return;
        }
        const elapsed = pressedAt !== null ? nowMs() - pressedAt : VISUAL_FLASH_MIN_MS;
        const remaining = VISUAL_FLASH_MIN_MS - elapsed;
        if (remaining > 8) {
          clearTimer();
          timer = setTimeout(() => {
            timer = null;
            el.setAttribute('data-flash', 'false');
          }, Math.round(remaining));
        } else {
          clearTimer();
          el.setAttribute('data-flash', 'false');
        }
      },
      clearImmediate,
    };
  };

  interface ActivePointerBinding {
    isTouch: boolean;
    lastX: number;
    lastY: number;
    lastMoveAt: number;
    onMove?: (e: PointerEvent) => void;
    onEnd: (e: PointerEvent) => void;
  }
  const activePointerBindings = new Map<number, ActivePointerBinding>();

  const isUnpressedMouseMove = (e: PointerEvent): boolean =>
    e.pointerType === 'mouse' && typeof e.buttons === 'number' && (e.buttons & 1) === 0;

  const recordPointerMove = (e: PointerEvent) => {
    const binding = activePointerBindings.get(e.pointerId);
    if (!binding) return;
    if (Number.isFinite(e.clientX)) binding.lastX = e.clientX;
    if (Number.isFinite(e.clientY)) binding.lastY = e.clientY;
    binding.lastMoveAt = nowMs();
  };

  const releaseExistingPointer = (id: number) => {
    const existing = activePointerBindings.get(id);
    if (!existing) return;
    activePointerBindings.delete(id);
    existing.onEnd({
      pointerId: id,
      pointerType: existing.isTouch ? 'touch' : 'mouse',
      preventDefault() {},
      stopPropagation() {},
    } as unknown as PointerEvent);
  };

  const on = <K extends keyof HTMLElementEventMap>(
    el: EventTarget,
    type: K | string,
    fn: (ev: Event) => void,
    options?: AddEventListenerOptions
  ) => {
    el.addEventListener(type, fn, options);
    cleanups.push(() => el.removeEventListener(type, fn, options));
  };

  const notifyGesture = (ev: Event) => {
    ev.stopPropagation();
    options.onUserGesture?.();
  };

  // --- Helper: Linear Analog Trigger (LT / RT or L2 / R2) ---
  const buildLinearTrigger = (side: 'l2' | 'r2', label: string): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gp-hh-trig';
    btn.setAttribute('data-side', side);
    btn.setAttribute('data-gp-control', side);
    btn.setAttribute('aria-label', `${label} linear trigger`);
    btn.setAttribute('aria-pressed', 'false');

    const track = document.createElement('span');
    track.className = 'gp-hh-trig-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'gp-hh-trig-fill';
    fill.setAttribute('data-gp-trigger-bar', side);
    track.appendChild(fill);

    const meta = document.createElement('span');
    meta.className = 'gp-hh-trig-meta';
    const lbl = document.createElement('span');
    lbl.className = 'gp-hh-trig-label';
    lbl.setAttribute('data-gp-trigger-label', side);
    lbl.textContent = label;
    const pct = document.createElement('span');
    pct.className = 'gp-hh-trig-pct';
    pct.setAttribute('data-gp-trigger-readout', side);
    meta.append(lbl, pct);

    btn.append(track, meta);

    const flash = createVisualFlash(btn, { syncAriaPressed: true });
    let pointerId: number | null = null;
    let drag: LinearTriggerDragState | null = null;

    const syncVisual = (val: number, held: boolean, immediateClear = false) => {
      const p = Math.round(Math.max(0, Math.min(1, val)) * 100);
      fill.style.height = `${p}%`;
      const showCue = Boolean(activeControls?.analogTriggers);
      pct.textContent = held ? `${p}%` : showCue ? '↕' : '';
      if (immediateClear && !held) {
        flash.clearImmediate();
      } else {
        flash.setHeld(held);
      }
    };

    const release = (immediateClear = false) => {
      if (pointerId !== null) {
        activePointerBindings.delete(pointerId);
        if (btn.hasPointerCapture?.(pointerId)) {
          try {
            btn.releasePointerCapture(pointerId);
          } catch {
            // ignore
          }
        }
      }
      pointerId = null;
      drag = null;
      controller.setTrigger(side, 0);
      syncVisual(0, false, immediateClear);
    };

    const handleMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId || !drag) return;
      if (isUnpressedMouseMove(e)) {
        release();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      recordPointerMove(e);
      const next = stepLinearTriggerDrag(drag, e.clientY);
      controller.setTrigger(side, next);
      syncVisual(next, true);
    };

    const endHandler = (ev: Event) => {
      const e = ev as PointerEvent;
      if (pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      release();
    };

    on(btn, 'contextmenu', (e) => e.preventDefault());
    on(btn, 'pointerdown', (ev) => {
      const e = ev as PointerEvent;
      e.preventDefault();
      notifyGesture(e);
      releaseExistingPointer(e.pointerId);
      if (pointerId !== null) {
        release(true);
      }
      pointerId = e.pointerId;
      activePointerBindings.set(e.pointerId, {
        isTouch: e.pointerType === 'touch',
        lastX: Number.isFinite(e.clientX) ? e.clientX : 0,
        lastY: Number.isFinite(e.clientY) ? e.clientY : 0,
        lastMoveAt: 0,
        onMove: handleMove,
        onEnd: endHandler,
      });
      try {
        btn.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      const rect = btn.getBoundingClientRect();
      const travelPx = Math.max(64, Math.min(92, (rect.height || 40) * 1.7));
      drag = createLinearTriggerDragState(e.clientY, { travelPx });
      controller.setTrigger(side, drag.value);
      syncVisual(drag.value, true);
      pulseVibrate(14);
    });
    on(btn, 'pointermove', (ev) => handleMove(ev as PointerEvent));
    on(btn, 'pointerup', endHandler);
    on(btn, 'pointercancel', endHandler);

    abortHandlers.push(() => release(true));
    controlElements.set(side, btn);
    syncVisual(0, false, true);
    return btn;
  };

  interface DigitalButtonHandle {
    el: HTMLButtonElement;
    pressExternal(pointerId: number): void;
    releaseExternal(pointerId: number): void;
  }

  // --- Helper: Digital Button (L1 / R1 / A / B / X / Y / − / +) ---
  const buildDigitalButton = (
    button: ButtonName,
    label: string,
    extraClass: string,
    ariaLabel = label
  ): DigitalButtonHandle => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `gp-hh-btn ${extraClass}`;
    btn.setAttribute('data-gp-control', button);
    btn.setAttribute('aria-label', ariaLabel);
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = label;

    const flash = createVisualFlash(btn, { syncAriaPressed: true });
    let directPointerId: number | null = null;
    const externalPointers = new Set<number>();
    const isPressed = () => directPointerId !== null || externalPointers.size > 0;
    const syncPressed = (immediateClear = false) => {
      const isDown = isPressed();
      controller.setButton(button, isDown);
      if (immediateClear && !isDown) {
        flash.clearImmediate();
      } else {
        flash.setHeld(isDown);
      }
    };

    const clearDirectCapture = (id: number) => {
      activePointerBindings.delete(id);
      if (btn.hasPointerCapture?.(id)) {
        try {
          btn.releasePointerCapture(id);
        } catch {
          // ignore
        }
      }
    };

    const releaseAll = () => {
      const hadAny = isPressed();
      if (directPointerId !== null) {
        const prevId = directPointerId;
        directPointerId = null;
        clearDirectCapture(prevId);
      }
      externalPointers.clear();
      if (!hadAny) {
        flash.clearImmediate();
        return;
      }
      syncPressed(true);
    };

    const endHandler = (ev: Event) => {
      const e = ev as PointerEvent;
      if (directPointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      directPointerId = null;
      clearDirectCapture(e.pointerId);
      syncPressed();
    };

    on(btn, 'contextmenu', (e) => e.preventDefault());
    on(btn, 'pointerdown', (ev) => {
      const e = ev as PointerEvent;
      e.preventDefault();
      notifyGesture(e);
      // Release any stale binding sharing this pointerId (e.g. missed pointerup on ABXY diamond seam)
      releaseExistingPointer(e.pointerId);
      const wasDown = isPressed();
      // Evict any stale direct touch/pointer on this same button cap so a swallowed pointerup
      // during two-thumb touch gameplay can never permanently lock the button down.
      if (directPointerId !== null && directPointerId !== e.pointerId) {
        const staleId = directPointerId;
        directPointerId = null;
        clearDirectCapture(staleId);
      }
      directPointerId = e.pointerId;
      activePointerBindings.set(e.pointerId, {
        isTouch: e.pointerType === 'touch',
        lastX: Number.isFinite(e.clientX) ? e.clientX : 0,
        lastY: Number.isFinite(e.clientY) ? e.clientY : 0,
        lastMoveAt: 0,
        onEnd: endHandler,
      });
      try {
        btn.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      syncPressed();
      if (!wasDown) pulseVibrate(14);
    });
    on(btn, 'pointerup', endHandler);
    on(btn, 'pointercancel', endHandler);

    abortHandlers.push(releaseAll);
    controlElements.set(button, btn);
    return {
      el: btn,
      pressExternal(id: number) {
        const wasDown = isPressed();
        externalPointers.add(id);
        syncPressed();
        if (!wasDown) pulseVibrate(12);
      },
      releaseExternal(id: number) {
        if (!externalPointers.has(id)) return;
        externalPointers.delete(id);
        syncPressed();
      },
    };
  };

  // --- Helper: Analog Stick (Left / Right) ---
  const buildAnalogStick = (side: 'left' | 'right'): HTMLDivElement => {
    const id = side === 'left' ? 'leftStick' : 'rightStick';
    const well = document.createElement('div');
    well.className = 'gp-hh-stick';
    well.setAttribute('role', 'application');
    well.setAttribute('data-side', side);
    well.setAttribute('data-gp-control', id);
    well.setAttribute('aria-label', side === 'left' ? 'Left Analog Stick' : 'Right Analog Stick');

    for (const dir of ['n', 's', 'w', 'e']) {
      const dot = document.createElement('span');
      dot.className = `gp-hh-stick-dot ${dir}`;
      dot.setAttribute('aria-hidden', 'true');
      well.appendChild(dot);
    }

    const knob = document.createElement('div');
    knob.className = 'gp-hh-knob';
    knob.textContent = side === 'left' ? 'L' : 'R';
    well.appendChild(knob);

    const flash = createVisualFlash(well, { attr: 'data-engaged' });
    let pointerId: number | null = null;
    const setVisual = (vx: number, vy: number, engaged: boolean, immediateClear = false) => {
      const rect = well.getBoundingClientRect();
      const travel = Math.max(14, ((rect.width || 90) - (knob.offsetWidth || 50)) * 0.5);
      knob.style.transform = `translate3d(${(vx * travel).toFixed(1)}px, ${(vy * travel).toFixed(1)}px, 0)`;
      if (immediateClear && !engaged) {
        flash.clearImmediate();
      } else {
        flash.setHeld(engaged);
      }
    };

    const updateFromClient = (clientX: number, clientY: number) => {
      const rect = well.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const radius = Math.max(16, (rect.width || 90) * 0.36);
      const vec = computeStickVector(clientX - cx, clientY - cy, radius);
      controller.setStick(side, vec.x, vec.y);
      setVisual(vec.x, vec.y, true);
    };

    const release = (immediateClear = false) => {
      if (pointerId !== null) {
        activePointerBindings.delete(pointerId);
        if (well.hasPointerCapture?.(pointerId)) {
          try {
            well.releasePointerCapture(pointerId);
          } catch {
            // ignore
          }
        }
      }
      pointerId = null;
      controller.setStick(side, 0, 0);
      setVisual(0, 0, false, immediateClear);
    };

    const handleMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      if (isUnpressedMouseMove(e)) {
        release();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      recordPointerMove(e);
      updateFromClient(e.clientX, e.clientY);
    };

    const endHandler = (ev: Event) => {
      const e = ev as PointerEvent;
      if (pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      release();
    };

    on(well, 'contextmenu', (e) => e.preventDefault());
    on(well, 'pointerdown', (ev) => {
      const e = ev as PointerEvent;
      e.preventDefault();
      notifyGesture(e);
      releaseExistingPointer(e.pointerId);
      if (pointerId !== null) {
        release(true);
      }
      pointerId = e.pointerId;
      activePointerBindings.set(e.pointerId, {
        isTouch: e.pointerType === 'touch',
        lastX: Number.isFinite(e.clientX) ? e.clientX : 0,
        lastY: Number.isFinite(e.clientY) ? e.clientY : 0,
        lastMoveAt: 0,
        onMove: handleMove,
        onEnd: endHandler,
      });
      try {
        well.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      updateFromClient(e.clientX, e.clientY);
      pulseVibrate(10);
    });
    on(well, 'pointermove', (ev) => handleMove(ev as PointerEvent));
    on(well, 'pointerup', endHandler);
    on(well, 'pointercancel', endHandler);

    abortHandlers.push(() => release(true));
    controlElements.set(id, well);
    return well;
  };

  // --- Helper: Precision 8-Way D-Pad ---
  const buildDpad = (): HTMLDivElement => {
    const pad = document.createElement('div');
    pad.className = 'gp-hh-dpad-pad';
    pad.setAttribute('role', 'group');
    pad.setAttribute('data-gp-control', 'dpad');
    pad.setAttribute('aria-label', 'D-Pad');

    const armUp = document.createElement('span');
    armUp.className = 'gp-hh-dpad-arm gp-hh-dpad-u';
    armUp.setAttribute('data-gp-control', 'up');
    armUp.textContent = '▲';

    const armLeft = document.createElement('span');
    armLeft.className = 'gp-hh-dpad-arm gp-hh-dpad-l';
    armLeft.setAttribute('data-gp-control', 'left');
    armLeft.textContent = '◀';

    const center = document.createElement('span');
    center.className = 'gp-hh-dpad-c';
    center.setAttribute('aria-hidden', 'true');

    const armRight = document.createElement('span');
    armRight.className = 'gp-hh-dpad-arm gp-hh-dpad-r';
    armRight.setAttribute('data-gp-control', 'right');
    armRight.textContent = '▶';

    const armDown = document.createElement('span');
    armDown.className = 'gp-hh-dpad-arm gp-hh-dpad-d';
    armDown.setAttribute('data-gp-control', 'down');
    armDown.textContent = '▼';

    pad.append(armUp, armLeft, center, armRight, armDown);
    controlElements.set('dpad', pad);
    controlElements.set('up', armUp);
    controlElements.set('down', armDown);
    controlElements.set('left', armLeft);
    controlElements.set('right', armRight);

    const padFlash = createVisualFlash(pad);
    const upFlash = createVisualFlash(armUp);
    const downFlash = createVisualFlash(armDown);
    const leftFlash = createVisualFlash(armLeft);
    const rightFlash = createVisualFlash(armRight);

    let pointerId: number | null = null;
    let last: DpadDirectionState = { up: false, down: false, left: false, right: false };

    const applyDirs = (next: DpadDirectionState, immediateClear = false) => {
      if (
        !immediateClear &&
        last.up === next.up &&
        last.down === next.down &&
        last.left === next.left &&
        last.right === next.right
      ) {
        return;
      }
      const gained =
        (next.up && !last.up) ||
        (next.down && !last.down) ||
        (next.left && !last.left) ||
        (next.right && !last.right);
      const anyNext = next.up || next.down || next.left || next.right;
      last = next;
      controller.setButton('up', next.up);
      controller.setButton('down', next.down);
      controller.setButton('left', next.left);
      controller.setButton('right', next.right);
      if (immediateClear && !anyNext) {
        padFlash.clearImmediate();
        upFlash.clearImmediate();
        downFlash.clearImmediate();
        leftFlash.clearImmediate();
        rightFlash.clearImmediate();
      } else {
        padFlash.setHeld(anyNext);
        upFlash.setHeld(next.up);
        downFlash.setHeld(next.down);
        leftFlash.setHeld(next.left);
        rightFlash.setHeld(next.right);
      }
      if (gained) pulseVibrate(12);
    };

    const updateFromClient = (clientX: number, clientY: number) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      applyDirs(computeDpadDirections(clientX - cx, clientY - cy, 5));
    };

    const release = (immediateClear = false) => {
      if (pointerId !== null) {
        activePointerBindings.delete(pointerId);
        if (pad.hasPointerCapture?.(pointerId)) {
          try {
            pad.releasePointerCapture(pointerId);
          } catch {
            // ignore
          }
        }
      }
      pointerId = null;
      applyDirs({ up: false, down: false, left: false, right: false }, immediateClear);
    };

    const handleMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      if (isUnpressedMouseMove(e)) {
        release();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      recordPointerMove(e);
      updateFromClient(e.clientX, e.clientY);
    };

    const endHandler = (ev: Event) => {
      const e = ev as PointerEvent;
      if (pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      release();
    };

    on(pad, 'contextmenu', (e) => e.preventDefault());
    on(pad, 'pointerdown', (ev) => {
      const e = ev as PointerEvent;
      e.preventDefault();
      notifyGesture(e);
      releaseExistingPointer(e.pointerId);
      if (pointerId !== null) {
        release(true);
      }
      pointerId = e.pointerId;
      activePointerBindings.set(e.pointerId, {
        isTouch: e.pointerType === 'touch',
        lastX: Number.isFinite(e.clientX) ? e.clientX : 0,
        lastY: Number.isFinite(e.clientY) ? e.clientY : 0,
        lastMoveAt: 0,
        onMove: handleMove,
        onEnd: endHandler,
      });
      try {
        pad.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      updateFromClient(e.clientX, e.clientY);
    });
    on(pad, 'pointermove', (ev) => handleMove(ev as PointerEvent));
    on(pad, 'pointerup', endHandler);
    on(pad, 'pointercancel', endHandler);

    abortHandlers.push(() => release(true));
    return pad;
  };

  // --- Assemble Grid Zones (Single DOM tree morphs smoothly between Switch & Pocket) ---
  // Shoulder order matches ergonomic handheld layout: [L][ZL] on left, [ZR][R] on right.
  const lsh = document.createElement('div');
  lsh.className = 'gp-hh-ctrl gp-hh-lsh';
  const l1Btn = buildDigitalButton('l1', initialLegends.l1, 'gp-hh-btn-shoulder gp-hh-shoulder-l').el;
  const l2Btn = buildLinearTrigger('l2', initialLegends.l2);
  lsh.append(l1Btn, l2Btn);

  const rsh = document.createElement('div');
  rsh.className = 'gp-hh-ctrl gp-hh-rsh';
  const r2Btn = buildLinearTrigger('r2', initialLegends.r2);
  const r1Btn = buildDigitalButton('r1', initialLegends.r1, 'gp-hh-btn-shoulder gp-hh-shoulder-r').el;
  rsh.append(r2Btn, r1Btn);

  const lstk = document.createElement('div');
  lstk.className = 'gp-hh-ctrl gp-hh-lstk';
  lstk.appendChild(buildAnalogStick('left'));

  const rstk = document.createElement('div');
  rstk.className = 'gp-hh-ctrl gp-hh-rstk';
  rstk.appendChild(buildAnalogStick('right'));

  const dpadZone = document.createElement('div');
  dpadZone.className = 'gp-hh-ctrl gp-hh-dpad';
  dpadZone.appendChild(buildDpad());

  const abxyZone = document.createElement('div');
  abxyZone.className = 'gp-hh-ctrl gp-hh-abxy';
  const diamond = document.createElement('div');
  diamond.className = 'gp-hh-diamond';
  diamond.setAttribute('role', 'group');
  diamond.setAttribute('aria-label', 'Face buttons X Y A B');
  const faceButtons: Array<{ btn: 'triangle' | 'square' | 'circle' | 'cross'; handle: DigitalButtonHandle }> = [
    { btn: 'triangle', handle: buildDigitalButton('triangle', initialLegends.triangle, 'gp-hh-btn-face gp-hh-pos-n') },
    { btn: 'square', handle: buildDigitalButton('square', initialLegends.square, 'gp-hh-btn-face gp-hh-pos-w') },
    { btn: 'circle', handle: buildDigitalButton('circle', initialLegends.circle, 'gp-hh-btn-face gp-hh-pos-e') },
    { btn: 'cross', handle: buildDigitalButton('cross', initialLegends.cross, 'gp-hh-btn-face gp-hh-pos-s') },
  ];
  const faceButtonByName = new Map<ButtonName, DigitalButtonHandle>(
    faceButtons.map((entry) => [entry.btn, entry.handle])
  );
  diamond.append(...faceButtons.map((entry) => entry.handle.el));

  const applyLabelStyle = (style: HandheldLabelStyle) => {
    const labels = resolveLegendSet(style);
    controller.setBrand(labels.brand);
    const l2Lbl = l2Btn.querySelector('[data-gp-trigger-label="l2"]');
    const r2Lbl = r2Btn.querySelector('[data-gp-trigger-label="r2"]');
    if (l2Lbl) l2Lbl.textContent = labels.l2;
    if (r2Lbl) r2Lbl.textContent = labels.r2;
    l2Btn.setAttribute('aria-label', `${labels.l2} linear trigger`);
    r2Btn.setAttribute('aria-label', `${labels.r2} linear trigger`);
    l1Btn.textContent = labels.l1;
    l1Btn.setAttribute('aria-label', labels.l1);
    r1Btn.textContent = labels.r1;
    r1Btn.setAttribute('aria-label', labels.r1);
    for (const entry of faceButtons) {
      const cap = labels[entry.btn];
      entry.handle.el.textContent = cap;
      entry.handle.el.setAttribute('aria-label', cap);
    }
  };

  // Forgiving center-gap, outer-rim & thumb-slide capture on the ABXY diamond:
  // Direct button taps keep independent multi-touch; if a thumb lands in the seam or rim around
  // the 4 face caps (target === diamond), route through the same button refcount & visual flash.
  let diamondPointerId: number | null = null;
  let diamondActiveBtn: ButtonName | null = null;
  const pickNearestFaceButton = (clientX: number, clientY: number): ButtonName => {
    const rect = diamond.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? 'circle' : 'square';
    }
    return dy >= 0 ? 'cross' : 'triangle';
  };
  const setDiamondGapButton = (next: ButtonName | null, ptrId: number) => {
    if (diamondActiveBtn === next) return;
    if (diamondActiveBtn) {
      faceButtonByName.get(diamondActiveBtn)?.releaseExternal(ptrId);
    }
    diamondActiveBtn = next;
    if (next) {
      faceButtonByName.get(next)?.pressExternal(ptrId);
    }
  };
  const releaseDiamondGap = () => {
    const prevId = diamondPointerId;
    if (prevId !== null) {
      activePointerBindings.delete(prevId);
      if (diamond.hasPointerCapture?.(prevId)) {
        try {
          diamond.releasePointerCapture(prevId);
        } catch {
          // ignore
        }
      }
      setDiamondGapButton(null, prevId);
    }
    diamondPointerId = null;
  };
  const handleDiamondMove = (e: PointerEvent) => {
    if (diamondPointerId !== e.pointerId) return;
    if (isUnpressedMouseMove(e)) {
      releaseDiamondGap();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    recordPointerMove(e);
    setDiamondGapButton(pickNearestFaceButton(e.clientX, e.clientY), e.pointerId);
  };
  const endDiamondGap = (ev: Event) => {
    const e = ev as PointerEvent;
    if (diamondPointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    releaseDiamondGap();
  };
  on(diamond, 'contextmenu', (e) => e.preventDefault());
  on(diamond, 'pointerdown', (ev) => {
    const e = ev as PointerEvent;
    if (e.target !== diamond) {
      if (diamondPointerId === e.pointerId) releaseDiamondGap();
      return;
    }
    e.preventDefault();
    notifyGesture(e);
    releaseExistingPointer(e.pointerId);
    if (diamondPointerId !== null) {
      releaseDiamondGap();
    }
    diamondPointerId = e.pointerId;
    activePointerBindings.set(e.pointerId, {
      isTouch: e.pointerType === 'touch',
      lastX: Number.isFinite(e.clientX) ? e.clientX : 0,
      lastY: Number.isFinite(e.clientY) ? e.clientY : 0,
      lastMoveAt: 0,
      onMove: handleDiamondMove,
      onEnd: endDiamondGap,
    });
    try {
      diamond.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    setDiamondGapButton(pickNearestFaceButton(e.clientX, e.clientY), e.pointerId);
  });
  on(diamond, 'pointermove', (ev) => handleDiamondMove(ev as PointerEvent));
  on(diamond, 'pointerup', endDiamondGap);
  on(diamond, 'pointercancel', endDiamondGap);
  abortHandlers.push(releaseDiamondGap);
  abxyZone.appendChild(diamond);

  const sysl = document.createElement('div');
  sysl.className = 'gp-hh-ctrl gp-hh-sysl';
  sysl.appendChild(buildDigitalButton('create', '−', 'gp-hh-btn-sys', 'Select').el);

  const sysr = document.createElement('div');
  sysr.className = 'gp-hh-ctrl gp-hh-sysr';
  sysr.appendChild(buildDigitalButton('options', '+', 'gp-hh-btn-sys', 'Start').el);

  root.append(hinge, lsh, rsh, lstk, rstk, dpadZone, abxyZone, sysl, spk, sysr);
  shadow.appendChild(root);

  const syncBezelSlot = () => {
    const assigned =
      typeof bezelSlot.assignedNodes === 'function' ? bezelSlot.assignedNodes() : [];
    const hasCustomBezel = assigned.some(
      (node) => node.nodeType === 1 || (node.nodeType === 3 && Boolean(node.textContent?.trim()))
    );
    root.setAttribute('data-has-bezel', hasCustomBezel ? 'true' : 'false');
  };
  on(bezelSlot, 'slotchange', syncBezelSlot);
  syncBezelSlot();

  const syncHighlights = () => {
    const setAttr = (key: string, active: boolean) => {
      controlElements.get(key)?.setAttribute('data-active', active ? 'true' : 'false');
    };
    setAttr('l2', isHandheldControlActive(activeControls, 'axis', 'l2'));
    setAttr('r2', isHandheldControlActive(activeControls, 'axis', 'r2'));
    setAttr('leftStick', isHandheldControlActive(activeControls, 'axis', 'leftStick'));
    setAttr('rightStick', isHandheldControlActive(activeControls, 'axis', 'rightStick'));
    for (const b of ['l1', 'r1', 'cross', 'circle', 'square', 'triangle', 'up', 'down', 'left', 'right'] as ButtonName[]) {
      setAttr(b, isHandheldControlActive(activeControls, 'button', b));
    }
    const anyDpad =
      isHandheldControlActive(activeControls, 'button', 'up') ||
      isHandheldControlActive(activeControls, 'button', 'down') ||
      isHandheldControlActive(activeControls, 'button', 'left') ||
      isHandheldControlActive(activeControls, 'button', 'right');
    setAttr('dpad', anyDpad);

    // Sync idle analog cue symbol (`↕`) on triggers
    for (const side of ['l2', 'r2'] as const) {
      const el = controlElements.get(side);
      if (!el) continue;
      el.setAttribute('data-gp-analog-cue', activeControls?.analogTriggers ? 'true' : 'false');
      if (el.getAttribute('data-pressed') !== 'true') {
        const readout = el.querySelector(`[data-gp-trigger-readout="${side}"]`);
        if (readout) readout.textContent = activeControls?.analogTriggers ? '↕' : '';
      }
    }
  };
  syncHighlights();

  let currentLayout: HandheldResolvedLayout = 'pocket';
  const pendingLayoutTimers: Array<ReturnType<typeof setTimeout>> = [];
  let pendingLayoutRaf = 0;

  const clearScheduledLayoutSyncs = () => {
    if (pendingLayoutRaf && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(pendingLayoutRaf);
    }
    pendingLayoutRaf = 0;
    while (pendingLayoutTimers.length > 0) {
      clearTimeout(pendingLayoutTimers.pop()!);
    }
  };

  let touchWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  const clearTouchWatchdog = () => {
    if (touchWatchdogTimer !== null) {
      clearTimeout(touchWatchdogTimer);
      touchWatchdogTimer = null;
    }
  };
  cleanups.push(clearTouchWatchdog);

  const abortAllPointers = () => {
    clearTouchWatchdog();
    activePointerBindings.clear();
    for (const fn of abortHandlers) fn();
    controller.clearInputs();
  };

  const readLayoutDimensions = (): { w: number; h: number } => {
    if (typeof window === 'undefined') return { w: 1024, h: 768 };
    const vv = window.visualViewport;
    let vw: number;
    let vh: number;
    if (vv && Number.isFinite(vv.width) && vv.width > 0 && Number.isFinite(vv.height) && vv.height > 0) {
      const scale = Number.isFinite(vv.scale) && vv.scale > 0 ? vv.scale : 1;
      vw = Math.round(vv.width * scale);
      vh = Math.round(vv.height * scale);
    } else {
      vw = Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : 1024;
      vh = Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 768;
    }

    if (!fullscreen && typeof host.getBoundingClientRect === 'function') {
      const rect = host.getBoundingClientRect();
      if (rect && Number.isFinite(rect.width) && rect.width > 0) {
        const hostW = Math.round(rect.width);
        const hostH = Number.isFinite(rect.height) && rect.height > 0 ? Math.round(rect.height) : vh;
        if (vw <= vh) {
          return { w: Math.min(vw, hostW), h: vh };
        }
        if (hostW < 500) {
          return { w: hostW, h: Math.max(vh, hostW + 1) };
        }
        return { w: Math.min(vw, hostW), h: Math.min(vh, hostH) };
      }
    }

    return { w: vw, h: vh };
  };

  const syncLayout = () => {
    if (disposed) return;
    const { w, h } = readLayoutDimensions();
    const next = resolveHandheldLayoutMode(layoutOpt, w, h);
    const prevAttr = root.getAttribute('data-layout');
    if (next !== currentLayout || prevAttr !== next) {
      if (prevAttr !== null && prevAttr !== next) {
        abortAllPointers();
      }
      currentLayout = next;
      root.setAttribute('data-layout', next);
      options.onLayoutChange?.(next);
    }
  };

  const scheduleOrientationSync = () => {
    syncLayout();
    clearScheduledLayoutSyncs();
    if (typeof window === 'undefined') return;
    if (typeof window.requestAnimationFrame === 'function') {
      pendingLayoutRaf = window.requestAnimationFrame(() => {
        pendingLayoutRaf = 0;
        syncLayout();
      });
    }
    for (const delay of [100, 260, 460]) {
      pendingLayoutTimers.push(setTimeout(syncLayout, delay));
    }
  };
  syncLayout();

  if (typeof window !== 'undefined') {
    on(window, 'resize', syncLayout);
    on(window, 'orientationchange', scheduleOrientationSync);
    on(window, 'blur', abortAllPointers);

    // Fallback global pointer tracking so controls stay responsive even if Shadow DOM
    // `setPointerCapture` silently fails or fires spurious `lostpointercapture` on iOS WebKit.
    on(window, 'pointermove', (ev) => {
      const e = ev as PointerEvent;
      activePointerBindings.get(e.pointerId)?.onMove?.(e);
    });
    const onGlobalPointerEnd = (ev: Event) => {
      const e = ev as PointerEvent;
      activePointerBindings.get(e.pointerId)?.onEnd(e);
    };
    on(window, 'pointerup', onGlobalPointerEnd);
    on(window, 'pointercancel', onGlobalPointerEnd);

    // Touch watchdog: if iOS Safari/Chrome swallows a `pointerup`/`pointercancel` when all
    // fingers lift (`touches.length === 0`) or when one finger lifts while another stays held
    // (`activeTouchCount > touches.length`), garbage-collect leaked touch pointers cleanly.
    on(window, 'touchstart', clearTouchWatchdog, { passive: true });
    const scheduleTouchWatchdog = (ev: Event) => {
      const te = ev as TouchEvent;
      const activeTouches = [...activePointerBindings.entries()].filter(([, b]) => b.isTouch);
      if (activeTouches.length === 0) return;

      const remaining = te.touches ? Array.from(te.touches) : [];
      if (remaining.length === 0) {
        clearTouchWatchdog();
        touchWatchdogTimer = setTimeout(() => {
          touchWatchdogTimer = null;
          if (disposed) return;
          for (const [id, binding] of [...activePointerBindings.entries()]) {
            if (!binding.isTouch) continue;
            const synthetic = {
              pointerId: id,
              pointerType: 'touch',
              preventDefault() {},
              stopPropagation() {},
            } as unknown as PointerEvent;
            binding.onEnd(synthetic);
          }
        }, 36);
        return;
      }

      if (activeTouches.length <= remaining.length) return;
      const points: Array<{ x: number; y: number }> = [];
      for (const t of remaining) {
        if (!t || !Number.isFinite(t.clientX) || !Number.isFinite(t.clientY)) return;
        points.push({ x: t.clientX, y: t.clientY });
      }
      const endAt = nowMs();
      clearTouchWatchdog();
      touchWatchdogTimer = setTimeout(() => {
        touchWatchdogTimer = null;
        if (disposed) return;
        const live = [...activePointerBindings.entries()].filter(([, b]) => b.isTouch);
        if (live.length <= points.length) return;

        const kept = new Set<number>();
        // Prioritize bindings that actively received pointermove events after touchend.
        for (const [id, binding] of live) {
          if (kept.size >= points.length) break;
          if (binding.lastMoveAt > endAt) kept.add(id);
        }
        // Match remaining live touches by closest known coordinates.
        const availablePoints = [...points];
        while (kept.size < points.length && availablePoints.length > 0) {
          let bestId: number | null = null;
          let bestPointIdx = -1;
          let bestDist = Infinity;
          for (let pi = 0; pi < availablePoints.length; pi++) {
            const pt = availablePoints[pi];
            for (const [id, binding] of live) {
              if (kept.has(id)) continue;
              const d = Math.hypot(binding.lastX - pt.x, binding.lastY - pt.y);
              if (d < bestDist) {
                bestDist = d;
                bestId = id;
                bestPointIdx = pi;
              }
            }
          }
          if (bestId === null) break;
          kept.add(bestId);
          availablePoints.splice(bestPointIdx, 1);
        }
        for (const [id, binding] of live) {
          if (kept.has(id)) continue;
          const synthetic = {
            pointerId: id,
            pointerType: 'touch',
            preventDefault() {},
            stopPropagation() {},
          } as unknown as PointerEvent;
          binding.onEnd(synthetic);
        }
      }, 36);
    };
    on(window, 'touchend', scheduleTouchWatchdog, { passive: true });
    on(window, 'touchcancel', scheduleTouchWatchdog, { passive: true });

    const vv = window.visualViewport;
    if (vv && typeof vv.addEventListener === 'function') {
      on(vv, 'resize', syncLayout);
    }
    const orientMq = window.matchMedia?.('(orientation: landscape)');
    if (orientMq && typeof orientMq.addEventListener === 'function') {
      orientMq.addEventListener('change', scheduleOrientationSync);
      cleanups.push(() => orientMq.removeEventListener('change', scheduleOrientationSync));
    }
  }
  if (typeof ResizeObserver !== 'undefined') {
    try {
      const hostRo = new ResizeObserver(() => syncLayout());
      hostRo.observe(host);
      cleanups.push(() => hostRo.disconnect());
    } catch {
      // Ignore in synthetic test environments where host is not an Element
    }
  }
  if (typeof document !== 'undefined') {
    on(document, 'visibilitychange', () => {
      if (document.hidden) abortAllPointers();
    });
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    const isCurrentOwner = activeMounts.get(host) === dispose;
    if (isCurrentOwner) {
      activeMounts.delete(host);
    }
    clearScheduledLayoutSyncs();
    touchHaptics.dispose();
    abortAllPointers();
    controller.reset();
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // ignore
      }
    }
    cleanups.length = 0;
    shim?.uninstall();
    detachTarget?.();
    // Keep a clean passthrough <slot> so light-DOM children remain visible after dispose,
    // without clobbering a newer mount that already took ownership of this host.
    if (isCurrentOwner) {
      shadow.innerHTML = '<slot></slot>';
    }
  };

  activeMounts.set(host, dispose);

  return {
    controller,
    host,
    setEnabled(next) {
      if (disposed || enabled === next) return;
      enabled = next;
      root.setAttribute('data-enabled', enabled ? 'true' : 'false');
      if (!enabled) abortAllPointers();
      else syncLayout();
      controller.setActive(enabled);
      shim?.syncConnection(enabled);
    },
    isEnabled() {
      return enabled;
    },
    setLayout(next) {
      if (disposed) return;
      layoutOpt = next;
      syncLayout();
    },
    getLayout() {
      return currentLayout;
    },
    setTheme(next) {
      if (disposed) return;
      theme = next;
      root.setAttribute('data-theme', theme);
    },
    getTheme() {
      return theme;
    },
    setLabelStyle(next) {
      if (disposed) return;
      labelStyle = next;
      applyLabelStyle(next);
    },
    setFullscreen(next) {
      if (disposed) return;
      fullscreen = next;
      root.setAttribute('data-fullscreen', fullscreen ? 'true' : 'false');
      syncLayout();
    },
    setActiveControls(highlight) {
      if (disposed) return;
      activeControls = highlight;
      syncHighlights();
    },
    getSnapshot() {
      return controller.getSnapshot();
    },
    dispose,
  };
}

/**
 * Registers the `<gamepadly-handheld>` Custom Element for declarative 1-line HTML usage:
 * ```html
 * <gamepadly-handheld theme="classic" layout="auto" inject-gamepad-api>
 *   <canvas id="game"></canvas>
 * </gamepadly-handheld>
 * ```
 */
export function defineHandheldElement(tagName = 'gamepadly-handheld'): void {
  if (typeof customElements === 'undefined' || typeof HTMLElement === 'undefined') return;
  if (customElements.get(tagName)) return;

  class GamepadlyHandheldElement extends HTMLElement {
    private handle: HandheldShellHandle | null = null;
    private target: HandheldInputTarget | null = null;
    private activeControls: HandheldControlHighlight | undefined = undefined;

    static get observedAttributes(): string[] {
      return ['theme', 'layout', 'label-style', 'disabled', 'fullscreen', 'inject-gamepad-api'];
    }

    /** Attach a `@gamepadly/sdk` hub or controller manager directly to this element. */
    attachTarget(target: HandheldInputTarget | null): void {
      this.target = target;
      if (this.isConnected) {
        this.remount();
      }
    }

    get handheld(): HandheldShellHandle | null {
      return this.handle;
    }

    connectedCallback(): void {
      this.remount();
    }

    disconnectedCallback(): void {
      this.handle?.dispose();
      this.handle = null;
    }

    attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
      if (!this.handle) return;
      if (name === 'theme') {
        if (newVal === null) this.handle.setTheme('graphite');
        else if (newVal === 'graphite' || newVal === 'classic' || newVal === 'midnight') {
          this.handle.setTheme(newVal);
        }
      } else if (name === 'layout') {
        if (newVal === null) this.handle.setLayout('auto');
        else if (newVal === 'auto' || newVal === 'switch' || newVal === 'pocket') {
          this.handle.setLayout(newVal);
        }
      } else if (name === 'label-style') {
        if (newVal === null) this.handle.setLabelStyle('nintendo');
        else if (newVal === 'nintendo' || newVal === 'standard' || newVal === 'numbered') {
          this.handle.setLabelStyle(newVal);
        }
      } else if (name === 'disabled') {
        this.handle.setEnabled(newVal === null);
      } else if (name === 'fullscreen') {
        this.handle.setFullscreen(newVal !== null);
      } else if (name === 'inject-gamepad-api') {
        if ((oldVal !== null) !== (newVal !== null)) {
          this.remount();
        }
      }
    }

    private remount(): void {
      this.handle?.dispose();
      const rawTheme = this.getAttribute('theme');
      const theme: HandheldTheme =
        rawTheme === 'classic' || rawTheme === 'midnight' ? rawTheme : 'graphite';
      const rawLayout = this.getAttribute('layout');
      const layout: HandheldLayoutOption =
        rawLayout === 'switch' || rawLayout === 'pocket' ? rawLayout : 'auto';
      const rawLabelStyle = this.getAttribute('label-style');
      const labelStyle: HandheldLabelStyle =
        rawLabelStyle === 'standard' || rawLabelStyle === 'numbered' ? rawLabelStyle : 'nintendo';
      const rawHandle = mountHandheld(this, {
        target: this.target,
        injectGamepadApi: this.hasAttribute('inject-gamepad-api'),
        enabled: !this.hasAttribute('disabled'),
        layout,
        theme,
        labelStyle,
        fullscreen: this.hasAttribute('fullscreen'),
        activeControls: this.activeControls,
      });
      this.handle = {
        ...rawHandle,
        setActiveControls: (highlight) => {
          this.activeControls = highlight;
          rawHandle.setActiveControls(highlight);
        },
      };
    }
  }

  customElements.define(tagName, GamepadlyHandheldElement);
}
