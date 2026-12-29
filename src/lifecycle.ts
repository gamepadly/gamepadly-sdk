/**
 * Page-level controller lifecycle shared by `createGamepadly()` and custom hosts (e.g. a React context
 * that owns a `DualSenseControllerManager` directly): WebHID hotplug, Gamepad API connect events,
 * a light poll for Gamepad API changes, and the hardware-safety reset on page exit.
 */
import type { DualSenseControllerManager } from './hid/index.js';

/** Optional audio layer silenced on page exit (`ThreeLayerAudioEngine` satisfies it). */
export interface LifecycleAudio {
  stopAllContinuous?(): void;
  teardownDsOutput?(): Promise<void>;
}

export type ControllerLifecycleReason = 'status' | 'gamepad' | 'poll';

export interface ControllerLifecycleOptions {
  /** Listen for WebHID hotplug and Gamepad API connect/disconnect events. Default true. */
  autoHotplug?: boolean;
  /** Detach WebHID hotplug again when the returned cleanup runs. Default true. */
  detachHotplugOnCleanup?: boolean;
  /**
   * On `pagehide` / `beforeunload`: reset triggers, rumble and HD Rumble on every controller and stop
   * continuous audio haptics. Default true.
   */
  autoEmergencyReset?: boolean;
  /** Also release the DualSense 4-channel audio output on page exit. Default false. */
  teardownAudioOnExit?: boolean;
  /** Audio layer to silence on exit; a getter lets hosts swap engines at runtime. */
  audio?: LifecycleAudio | null | (() => LifecycleAudio | null);
  /** Poll interval (ms) for Gamepad API changes that fire no event. Default 250; 0 disables. */
  pollMs?: number;
  /**
   * Called when controllers may have changed: `'status'` (manager connect/disconnect/upgrade),
   * `'gamepad'` (Gamepad API event) or `'poll'`. Diff cheaply; this fires every poll tick.
   */
  onChange?: (reason: ControllerLifecycleReason) => void;
}

/** Wires the lifecycle and returns an idempotent cleanup function. Safe to call during SSR (no-op). */
export function attachControllerLifecycle(
  hid: DualSenseControllerManager,
  options: ControllerLifecycleOptions = {}
): () => void {
  const onChange = options.onChange ?? (() => {});
  const autoHotplug = options.autoHotplug !== false;
  const autoReset = options.autoEmergencyReset !== false;
  const getAudio = (): LifecycleAudio | null =>
    typeof options.audio === 'function' ? options.audio() : options.audio ?? null;

  if (autoHotplug) hid.attachHidHotplug();
  const unsubStatus = hid.onStatusChange(() => onChange('status'));

  const onGamepadEvent = (event: GamepadEvent) => {
    if (event?.type === 'gamepaddisconnected' && event.gamepad) {
      hid.invalidateGamepad?.(event.gamepad.index);
    }
    onChange('gamepad');
  };
  const onPageExit = () => {
    hid.emergencyReset();
    const audio = getAudio();
    audio?.stopAllContinuous?.();
    if (options.teardownAudioOnExit) void audio?.teardownDsOutput?.().catch(() => {});
  };

  const hasWindow = typeof window !== 'undefined';
  if (hasWindow) {
    if (autoHotplug) {
      window.addEventListener('gamepadconnected', onGamepadEvent);
      window.addEventListener('gamepaddisconnected', onGamepadEvent);
    }
    if (autoReset) {
      window.addEventListener('pagehide', onPageExit);
      window.addEventListener('beforeunload', onPageExit);
    }
  }

  const pollMs = options.pollMs ?? 250;
  let poll: ReturnType<typeof setInterval> | null =
    hasWindow && pollMs > 0 && typeof setInterval !== 'undefined' ? setInterval(() => onChange('poll'), pollMs) : null;

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    if (poll !== null) {
      clearInterval(poll);
      poll = null;
    }
    unsubStatus();
    if (hasWindow) {
      if (autoHotplug) {
        window.removeEventListener('gamepadconnected', onGamepadEvent);
        window.removeEventListener('gamepaddisconnected', onGamepadEvent);
      }
      if (autoReset) {
        window.removeEventListener('pagehide', onPageExit);
        window.removeEventListener('beforeunload', onPageExit);
      }
    }
    if (autoHotplug && options.detachHotplugOnCleanup !== false) hid.detachHidHotplug();
  };
}
