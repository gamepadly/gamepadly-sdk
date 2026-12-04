/**
 * @gamepadly/sdk/bridge — Declarative Key/Mouse Adapter for Open-Source H5 Games
 *
 * Turns existing keyboard/mouse HTML5 games into controller-ready experiences with
 * zero or minimal game code changes, while still exposing `triggerHaptic()` so you can
 * layer rich source-level tactile feedback on hits, shots, boosts, and collisions.
 *
 * @module @gamepadly/sdk/bridge
 */
import { applyDeadzone, type ButtonName, type TriggerEffectSpec, type UnifiedInputState } from '../hid/index.js';
import { TRIGGER_PRESETS, type TactilePresetId, type TriggerPresetId } from '../haptics/presets.js';
import type { HapticPulseSpec, HapticRouteTier } from '../haptics/router.js';
import { resolveButtonName } from '../input/buttons.js';
import type { GamepadlyHub, PlayerHandle } from '../hub.js';
import {
  BUILTIN_BRIDGE_PROFILES,
  type BridgeProfile,
  type BridgeSourceInput,
  type BuiltinBridgeProfileId,
  type KeyMappingRule,
  type VirtualPointerConfig,
} from './profiles.js';

export {
  BUILTIN_BRIDGE_PROFILES,
  type BridgeProfile,
  type BridgeSourceInput,
  type BuiltinBridgeProfileId,
  type KeyMappingRule,
  type VirtualPointerConfig,
};

export interface VirtualCursorState {
  x: number; // CSS px relative to pointerTarget
  y: number;
  down: boolean;
  secondaryDown: boolean;
  visible: boolean;
}

export interface KeyMouseBridgeOptions {
  /** Gamepadly hub or a specific PlayerHandle to read input & emit haptics from. */
  player: PlayerHandle | GamepadlyHub;
  /** Built-in profile name or custom `BridgeProfile`. */
  profile: BuiltinBridgeProfileId | BridgeProfile;
  /**
   * Target the synthetic `KeyboardEvent`s are dispatched on. Defaults to `document` (or `window` where there is
   * no document): the events bubble from there, so games listening on `document` or `window` both receive them.
   * Pass the element when the game listens on one, such as a focused canvas.
   */
  keyTarget?: EventTarget;
  /** Element receiving synthetic `PointerEvent`/`MouseEvent`s for virtual cursor (defaults to `document.body`). */
  pointerTarget?: HTMLElement | null;
  /** Optional callback fired every tick when virtual pointer state updates (for rendering a custom cursor). */
  onCursorUpdate?: (cursor: VirtualCursorState) => void;
  /** Automatically drive polling via `requestAnimationFrame` on `start()`. Default true. */
  autoRaf?: boolean;
}

export interface KeyMouseBridge {
  /** Starts polling controller input and dispatching bridged events (+ applies profile trigger presets). */
  start(): void;
  /** Stops polling and cleanly releases all currently held synthetic keys & pointer buttons. */
  stop(): void;
  /** Manually advance one tick (useful when integrating into an existing loop or unit tests). */
  tick(dtSec?: number, nowMs?: number): void;
  /** Hot-swaps the active profile at runtime, releasing stale keys and updating triggers. */
  setProfile(profile: BuiltinBridgeProfileId | BridgeProfile): void;
  /** Returns the current virtual cursor coordinates and button state. */
  getCursor(): VirtualCursorState;
  /**
   * Source-level haptic upgrade hook: call this from inside an adapted game on hit, explosion,
   * score, or collision to fire cross-brand haptics across DualSense / Switch Pro / Xbox / standard pads.
   */
  triggerHaptic(presetOrSpec: TactilePresetId | HapticPulseSpec, opts?: { pan?: number; intensity?: number }): HapticRouteTier;
  /** Stops the bridge, releases synthetic inputs, and resets triggers. */
  dispose(): void;
}

const KEY_CODE_TABLE: Record<string, { key: string; keyCode: number }> = {
  Space: { key: ' ', keyCode: 32 },
  Enter: { key: 'Enter', keyCode: 13 },
  Escape: { key: 'Escape', keyCode: 27 },
  Tab: { key: 'Tab', keyCode: 9 },
  Backspace: { key: 'Backspace', keyCode: 8 },
  ArrowLeft: { key: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { key: 'ArrowUp', keyCode: 38 },
  ArrowRight: { key: 'ArrowRight', keyCode: 39 },
  ArrowDown: { key: 'ArrowDown', keyCode: 40 },
  ShiftLeft: { key: 'Shift', keyCode: 16 },
  ShiftRight: { key: 'Shift', keyCode: 16 },
  ControlLeft: { key: 'Control', keyCode: 17 },
  AltLeft: { key: 'Alt', keyCode: 18 },
};

function inferKeyMeta(rule: KeyMappingRule): { code: string; key: string; keyCode: number } {
  const known = KEY_CODE_TABLE[rule.code];
  if (known) {
    return {
      code: rule.code,
      key: rule.key ?? known.key,
      keyCode: rule.keyCode ?? known.keyCode,
    };
  }
  if (/^Key[A-Z]$/.test(rule.code)) {
    const ch = rule.code.slice(3);
    return {
      code: rule.code,
      key: rule.key ?? ch.toLowerCase(),
      keyCode: rule.keyCode ?? ch.charCodeAt(0),
    };
  }
  if (/^Digit[0-9]$/.test(rule.code)) {
    const ch = rule.code.slice(5);
    return {
      code: rule.code,
      key: rule.key ?? ch,
      keyCode: rule.keyCode ?? ch.charCodeAt(0),
    };
  }
  return {
    code: rule.code,
    key: rule.key ?? rule.code,
    keyCode: rule.keyCode ?? 0,
  };
}

function normalizeRules(
  entry: string | KeyMappingRule | Array<string | KeyMappingRule>
): KeyMappingRule[] {
  const arr = Array.isArray(entry) ? entry : [entry];
  return arr.map((item) => (typeof item === 'string' ? { code: item } : item));
}

function readSourceValue(source: BridgeSourceInput, input: UnifiedInputState): number {
  if (source === 'l2') return input.l2;
  if (source === 'r2') return input.r2;
  if (source === 'lx+') return Math.max(0, input.lx);
  if (source === 'lx-') return Math.max(0, -input.lx);
  if (source === 'ly+') return Math.max(0, input.ly);
  if (source === 'ly-') return Math.max(0, -input.ly);
  if (source === 'rx+') return Math.max(0, input.rx);
  if (source === 'rx-') return Math.max(0, -input.rx);
  if (source === 'ry+') return Math.max(0, input.ry);
  if (source === 'ry-') return Math.max(0, -input.ry);
  return input.buttons[resolveButtonName(source) as ButtonName] ? 1 : 0;
}

function resolveTriggerSpec(val: TriggerPresetId | TriggerEffectSpec | undefined): TriggerEffectSpec | undefined {
  if (!val) return undefined;
  return typeof val === 'string' ? TRIGGER_PRESETS[val] : val;
}

function isHub(p: PlayerHandle | GamepadlyHub): p is GamepadlyHub {
  return 'active' in p && 'getSlots' in p;
}

function dispatchSyntheticKey(
  target: EventTarget,
  type: 'keydown' | 'keyup',
  meta: { code: string; key: string; keyCode: number },
  repeat = false
): void {
  if (typeof KeyboardEvent !== 'undefined') {
    const evt = new KeyboardEvent(type, {
      key: meta.key,
      code: meta.code,
      bubbles: true,
      cancelable: true,
      repeat,
    });
    // Populate deprecated keyCode/which for older open-source H5 games that inspect e.keyCode
    try {
      Object.defineProperty(evt, 'keyCode', { value: meta.keyCode });
      Object.defineProperty(evt, 'which', { value: meta.keyCode });
    } catch {
      // ignore if non-configurable
    }
    target.dispatchEvent(evt);
    return;
  }
  if (typeof Event !== 'undefined') {
    const evt = new Event(type, { bubbles: true, cancelable: true }) as Event & {
      key: string;
      code: string;
      keyCode: number;
      which: number;
      repeat: boolean;
    };
    evt.key = meta.key;
    evt.code = meta.code;
    evt.keyCode = meta.keyCode;
    evt.which = meta.keyCode;
    evt.repeat = repeat;
    target.dispatchEvent(evt);
  }
}

function dispatchSyntheticPointer(
  target: HTMLElement,
  type: 'pointermove' | 'pointerdown' | 'pointerup',
  clientX: number,
  clientY: number,
  button: number,
  buttons: number
): void {
  const init: PointerEventInit = {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button,
    buttons,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  };
  if (typeof PointerEvent !== 'undefined') {
    target.dispatchEvent(new PointerEvent(type, init));
  }
  const mouseType = type.replace('pointer', 'mouse');
  if (typeof MouseEvent !== 'undefined') {
    target.dispatchEvent(new MouseEvent(mouseType, init));
  }
}

export function createKeyMouseBridge(options: KeyMouseBridgeOptions): KeyMouseBridge {
  const hub = isHub(options.player) ? options.player : null;
  const player: PlayerHandle = hub ? hub.active : (options.player as PlayerHandle);
  const keyTarget: EventTarget | undefined =
    options.keyTarget ??
    (typeof document !== 'undefined' ? document : typeof window !== 'undefined' ? window : undefined);
  const pointerTarget: HTMLElement | null =
    options.pointerTarget !== undefined
      ? options.pointerTarget
      : typeof document !== 'undefined'
        ? document.body
        : null;

  let profile: BridgeProfile =
    typeof options.profile === 'string'
      ? BUILTIN_BRIDGE_PROFILES[options.profile]
      : options.profile;

  let running = false;
  let rafId = 0;
  let lastFrameAt = 0;

  // Key tracking: code -> metadata + next repeat timestamp
  const heldKeys = new Map<
    string,
    { meta: { code: string; key: string; keyCode: number }; nextRepeatAt: number }
  >();
  // Track per-source-rule previous pressed state for haptic-on-press
  const prevRulePressed = new Map<string, boolean>();

  const cursor: VirtualCursorState = {
    x: 0,
    y: 0,
    down: false,
    secondaryDown: false,
    visible: false,
  };
  let cursorInitialized = false;

  const fireHaptic = (
    presetOrSpec: TactilePresetId | HapticPulseSpec,
    opts?: { pan?: number; intensity?: number }
  ): HapticRouteTier => {
    if (typeof presetOrSpec === 'string') {
      return player.haptics.playPreset(presetOrSpec, opts);
    }
    return player.haptics.pulse({
      ...presetOrSpec,
      pan: opts?.pan ?? presetOrSpec.pan,
      intensity: (opts?.intensity ?? 1) * presetOrSpec.intensity,
    });
  };

  const applyProfileTriggers = () => {
    const left = resolveTriggerSpec(profile.triggers?.left);
    const right = resolveTriggerSpec(profile.triggers?.right);
    if (left && right) player.triggers.setBoth(left, right);
    else if (left) player.triggers.setLeft(left);
    else if (right) player.triggers.setRight(right);
    else player.triggers.reset();
  };

  const unsubCaps = hub
    ? hub.onCapabilitiesChange(() => {
        if (running) applyProfileTriggers();
      })
    : null;

  const releaseAllHeld = () => {
    if (keyTarget) {
      for (const { meta } of heldKeys.values()) {
        dispatchSyntheticKey(keyTarget, 'keyup', meta, false);
      }
    }
    heldKeys.clear();
    prevRulePressed.clear();

    if (pointerTarget && (cursor.down || cursor.secondaryDown)) {
      const rect = pointerTarget.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      if (cursor.down) {
        dispatchSyntheticPointer(pointerTarget, 'pointerup', rect.left + cursor.x, rect.top + cursor.y, 0, 0);
      }
      if (cursor.secondaryDown) {
        dispatchSyntheticPointer(pointerTarget, 'pointerup', rect.left + cursor.x, rect.top + cursor.y, 2, 0);
      }
    }
    cursor.down = false;
    cursor.secondaryDown = false;
  };

  const tick = (
    dtSec?: number,
    nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  ) => {
    const dt =
      dtSec !== undefined
        ? Math.max(0, Math.min(0.1, dtSec))
        : lastFrameAt > 0
          ? Math.max(0, Math.min(0.1, (nowMs - lastFrameAt) / 1000))
          : 1 / 60;
    lastFrameAt = nowMs;

    const input = player.input.getState();
    // Never generate synthetic keyboard events from our own keyboard fallback
    if (!input.connected || input.source === 'keyboard_mouse') {
      if (heldKeys.size > 0 || cursor.down || cursor.secondaryDown) {
        releaseAllHeld();
      }
      return;
    }

    // 1. Evaluate keyboard mappings (multiple controller inputs may map to the same key code)
    const activeCodes = new Map<
      string,
      { meta: { code: string; key: string; keyCode: number }; repeatMs?: number; repeatDelayMs: number }
    >();

    for (const [sourceKey, rawEntry] of Object.entries(profile.keys)) {
      if (!rawEntry) continue;
      const source = sourceKey as BridgeSourceInput;
      const val = readSourceValue(source, input);
      const rules = normalizeRules(rawEntry);

      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        const threshold = rule.threshold ?? 0.45;
        const pressed = val >= threshold;
        const ruleKey = `${source}:${rule.code}:${i}`;
        const wasPressed = prevRulePressed.get(ruleKey) ?? false;
        prevRulePressed.set(ruleKey, pressed);

        if (pressed) {
          const meta = inferKeyMeta(rule);
          if (!activeCodes.has(meta.code)) {
            activeCodes.set(meta.code, {
              meta,
              repeatMs: rule.repeatMs,
              repeatDelayMs: rule.repeatDelayMs ?? 220,
            });
          }
          if (!wasPressed && rule.hapticOnPress) {
            fireHaptic(rule.hapticOnPress, { pan: rule.hapticPan });
          }
        }
      }
    }

    if (keyTarget) {
      // Release keys no longer active
      for (const [code, held] of heldKeys.entries()) {
        if (!activeCodes.has(code)) {
          dispatchSyntheticKey(keyTarget, 'keyup', held.meta, false);
          heldKeys.delete(code);
        }
      }

      // Press new keys or emit configured repeats
      for (const [code, info] of activeCodes.entries()) {
        const existing = heldKeys.get(code);
        if (!existing) {
          dispatchSyntheticKey(keyTarget, 'keydown', info.meta, false);
          heldKeys.set(code, {
            meta: info.meta,
            nextRepeatAt: info.repeatMs ? nowMs + info.repeatDelayMs : Number.POSITIVE_INFINITY,
          });
        } else if (info.repeatMs && nowMs >= existing.nextRepeatAt) {
          dispatchSyntheticKey(keyTarget, 'keydown', info.meta, true);
          existing.nextRepeatAt = nowMs + info.repeatMs;
        }
      }
    }

    // 2. Evaluate optional virtual pointer
    if (profile.pointer && pointerTarget) {
      const cfg = profile.pointer;
      const rect = pointerTarget.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 800, height: 600 };
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      if (!cursorInitialized) {
        cursor.x = w / 2;
        cursor.y = h / 2;
        cursorInitialized = true;
      }

      const dz = cfg.deadzone ?? 0.14;
      const sx = applyDeadzone(cfg.stick === 'left' ? input.lx : input.rx, dz);
      const sy = applyDeadzone(cfg.stick === 'left' ? input.ly : input.ry, dz);
      const speed = cfg.speedPxPerSec ?? 680;
      const moved = sx !== 0 || sy !== 0;

      if (moved) {
        cursor.x = Math.max(0, Math.min(w, cursor.x + sx * speed * dt));
        cursor.y = Math.max(0, Math.min(h, cursor.y + sy * speed * dt));
        cursor.visible = true;
      }

      const clickSrc = cfg.clickButton ?? 'r2';
      const secSrc = cfg.secondaryClickButton ?? 'l2';
      const nextDown = readSourceValue(clickSrc, input) >= 0.45;
      const nextSecDown = readSourceValue(secSrc, input) >= 0.45;
      const buttonsMask = (nextDown ? 1 : 0) | (nextSecDown ? 2 : 0);
      const cx = rect.left + cursor.x;
      const cy = rect.top + cursor.y;

      if (moved) {
        dispatchSyntheticPointer(pointerTarget, 'pointermove', cx, cy, -1, buttonsMask);
      }
      if (nextDown !== cursor.down) {
        cursor.down = nextDown;
        cursor.visible = true;
        dispatchSyntheticPointer(pointerTarget, nextDown ? 'pointerdown' : 'pointerup', cx, cy, 0, buttonsMask);
        if (nextDown && cfg.hapticOnClick) {
          fireHaptic(cfg.hapticOnClick);
        }
      }
      if (nextSecDown !== cursor.secondaryDown) {
        cursor.secondaryDown = nextSecDown;
        cursor.visible = true;
        dispatchSyntheticPointer(pointerTarget, nextSecDown ? 'pointerdown' : 'pointerup', cx, cy, 2, buttonsMask);
      }
      options.onCursorUpdate?.({ ...cursor });
    }
  };

  const loop = (now: number) => {
    if (!running) return;
    tick(undefined, now);
    rafId = requestAnimationFrame(loop);
  };

  return {
    start() {
      if (running) return;
      running = true;
      lastFrameAt = 0;
      applyProfileTriggers();
      if (options.autoRaf !== false && typeof requestAnimationFrame !== 'undefined') {
        rafId = requestAnimationFrame(loop);
      }
    },

    stop() {
      if (!running) return;
      running = false;
      if (rafId && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      rafId = 0;
      releaseAllHeld();
    },

    tick,

    setProfile(next) {
      releaseAllHeld();
      profile = typeof next === 'string' ? BUILTIN_BRIDGE_PROFILES[next] : next;
      if (running) applyProfileTriggers();
    },

    getCursor() {
      return { ...cursor };
    },

    triggerHaptic: fireHaptic,

    dispose() {
      this.stop();
      unsubCaps?.();
      player.triggers.reset();
    },
  };
}
