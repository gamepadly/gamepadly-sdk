/**
 * Optional W3C `navigator.getGamepads()` injector so ANY standard Gamepad API web game
 * (Phaser, Three.js, Unity WebGL, Godot HTML5, EmulatorJS, plain Canvas) can consume the
 * `@gamepadly/sdk/handheld` shell without even importing `createGamepadly()`.
 *
 * Uses `VIRTUAL_GAMEPAD_ID_PREFIX` so `DualSenseControllerManager` skips it and never
 * double-counts the virtual shell as a physical controller.
 */
import {
  VIRTUAL_GAMEPAD_ID_PREFIX,
  type ButtonName,
  type VirtualInputSnapshot,
  type VirtualInputSource,
} from '../hid/index.js';

const STANDARD_BUTTON_ORDER: ReadonlyArray<ButtonName> = [
  'cross',
  'circle',
  'square',
  'triangle',
  'l1',
  'r1',
  'l2Btn',
  'r2Btn',
  'create',
  'options',
  'l3',
  'r3',
  'up',
  'down',
  'left',
  'right',
  'ps',
];

export interface VirtualGamepadShimHandle {
  /** Dispatches `gamepadconnected` / `gamepaddisconnected` when virtual active state flips. */
  syncConnection(active: boolean): void;
  /** Restores the original `navigator.getGamepads` implementation cleanly. */
  uninstall(): void;
}

function buildStandardGamepad(snap: Readonly<VirtualInputSnapshot>, index: number): Gamepad {
  const buttons: GamepadButton[] = STANDARD_BUTTON_ORDER.map((name) => {
    if (name === 'l2Btn') {
      const value = Math.max(0, Math.min(1, snap.l2));
      return { pressed: value > 0.1 || Boolean(snap.buttons.l2Btn), touched: value > 0.02, value };
    }
    if (name === 'r2Btn') {
      const value = Math.max(0, Math.min(1, snap.r2));
      return { pressed: value > 0.1 || Boolean(snap.buttons.r2Btn), touched: value > 0.02, value };
    }
    const pressed = Boolean(snap.buttons[name]);
    return { pressed, touched: pressed, value: pressed ? 1 : 0 };
  });

  return {
    id: `${VIRTUAL_GAMEPAD_ID_PREFIX} (STANDARD GAMEPAD)`,
    index,
    connected: true,
    mapping: 'standard',
    axes: [snap.lx, snap.ly, snap.rx, snap.ry],
    buttons,
    timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    hapticActuators: [],
    vibrationActuator: null,
  } as unknown as Gamepad;
}

function dispatchGamepadEvent(type: 'gamepadconnected' | 'gamepaddisconnected', gamepad: Gamepad): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    const ev =
      typeof GamepadEvent === 'function'
        ? new GamepadEvent(type, { gamepad })
        : Object.assign(new Event(type), { gamepad });
    window.dispatchEvent(ev);
  } catch {
    // Ignore in restricted environments
  }
}

/**
 * Installs a reversible `navigator.getGamepads()` shim backed by `source`.
 * Physical gamepads keep their original slots; the virtual handheld fills the first free slot
 * (`0..3`) whenever `source.getSnapshot().active` is `true`.
 */
export function installVirtualGamepadShim(source: VirtualInputSource): VirtualGamepadShimHandle {
  if (typeof navigator === 'undefined') {
    return { syncConnection() {}, uninstall() {} };
  }

  const nav = navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
  const hadOwn = Object.prototype.hasOwnProperty.call(nav, 'getGamepads');
  const prevDescriptor = hadOwn ? Object.getOwnPropertyDescriptor(nav, 'getGamepads') : undefined;
  const origGetGamepads = typeof nav.getGamepads === 'function' ? nav.getGamepads.bind(nav) : () => [];

  let installed = true;
  let announcedConnected = false;
  let lastIndex = 0;

  const readBasePads = (): (Gamepad | null)[] => {
    try {
      const raw = origGetGamepads();
      return raw ? Array.from(raw) : [];
    } catch {
      return [];
    }
  };

  const findSlotIndex = (base: (Gamepad | null)[]): number => {
    for (let i = 0; i < Math.max(4, base.length); i++) {
      if (!base[i] || !base[i]!.connected) return i;
    }
    return base.length;
  };

  const shimmedGetGamepads = (): (Gamepad | null)[] => {
    const base = readBasePads();
    const snap = source.getSnapshot();
    if (!snap.active) return base;
    const idx = findSlotIndex(base);
    lastIndex = idx;
    while (base.length <= idx) base.push(null);
    base[idx] = buildStandardGamepad(snap, idx);
    return base;
  };

  try {
    Object.defineProperty(nav, 'getGamepads', {
      configurable: true,
      writable: true,
      value: shimmedGetGamepads,
    });
  } catch {
    return { syncConnection() {}, uninstall() {} };
  }

  const syncConnection = (active: boolean) => {
    if (!installed || active === announcedConnected) return;
    announcedConnected = active;
    const snap = source.getSnapshot();
    if (active) {
      const idx = findSlotIndex(readBasePads());
      lastIndex = idx;
      dispatchGamepadEvent('gamepadconnected', buildStandardGamepad(snap, idx));
    } else {
      const disconnected = {
        ...buildStandardGamepad(snap, lastIndex),
        connected: false,
      } as unknown as Gamepad;
      dispatchGamepadEvent('gamepaddisconnected', disconnected);
    }
  };

  return {
    syncConnection,
    uninstall() {
      if (!installed) return;
      if (announcedConnected) {
        syncConnection(false);
      }
      installed = false;
      try {
        if (hadOwn && prevDescriptor) {
          Object.defineProperty(nav, 'getGamepads', prevDescriptor);
        } else {
          delete (nav as { getGamepads?: unknown }).getGamepads;
        }
      } catch {
        // Ignore non-configurable environments
      }
    },
  };
}
