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

/** Internal symbol matching `@gamepadly/sdk` core HID so physical polling reads base gamepads without consuming virtual latches. */
const BASE_GAMEPADS_SYMBOL = Symbol.for('gamepadly.getBaseGamepads');

interface NavigatorShimEntry {
  source: VirtualInputSource;
  announcedConnected: boolean;
  lastIndex: number | null;
}

interface NavigatorShimState {
  hadOwn: boolean;
  prevDescriptor: PropertyDescriptor | undefined;
  readBasePads: () => (Gamepad | null)[];
  entries: Set<NavigatorShimEntry>;
  shimmedFn: (() => (Gamepad | null)[]) & { [BASE_GAMEPADS_SYMBOL]?: () => (Gamepad | null)[] };
}

const navShimRegistry = new WeakMap<object, NavigatorShimState>();

function findSlotIndex(base: (Gamepad | null)[], reserved?: ReadonlySet<number>): number {
  const limit = Math.max(4, base.length);
  for (let i = 0; i < limit; i++) {
    if (reserved?.has(i)) continue;
    if (!base[i] || !base[i]!.connected) return i;
  }
  let idx = limit;
  while (reserved?.has(idx)) idx++;
  return idx;
}

/**
 * Installs a reversible `navigator.getGamepads()` shim backed by `source`.
 * Physical gamepads keep their original slots; the virtual handheld fills the first free slot
 * (`0..3`) whenever `source.getSnapshot().active` is `true`.
 *
 * Multiple shims may be installed and uninstalled in any order on the same `navigator`.
 */
export function installVirtualGamepadShim(source: VirtualInputSource): VirtualGamepadShimHandle {
  if (typeof navigator === 'undefined') {
    return { syncConnection() {}, uninstall() {} };
  }

  const nav = navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
  let state = navShimRegistry.get(nav);

  if (!state) {
    const hadOwn = Object.prototype.hasOwnProperty.call(nav, 'getGamepads');
    const prevDescriptor = hadOwn ? Object.getOwnPropertyDescriptor(nav, 'getGamepads') : undefined;
    const origGetGamepads = typeof nav.getGamepads === 'function' ? nav.getGamepads.bind(nav) : () => [];

    const readBasePads = (): (Gamepad | null)[] => {
      try {
        const raw = origGetGamepads();
        return raw ? Array.from(raw) : [];
      } catch {
        return [];
      }
    };

    const entries = new Set<NavigatorShimEntry>();
    const shimmedFn = (() => {
      const base = readBasePads();
      for (const entry of entries) {
        const snap = entry.source.getSnapshot();
        if (!snap.active) continue;
        const idx = findSlotIndex(base);
        entry.lastIndex = idx;
        while (base.length <= idx) base.push(null);
        base[idx] = buildStandardGamepad(snap, idx);
      }
      return base;
    }) as (() => (Gamepad | null)[]) & { [BASE_GAMEPADS_SYMBOL]?: () => (Gamepad | null)[] };

    Object.defineProperty(shimmedFn, BASE_GAMEPADS_SYMBOL, {
      value: readBasePads,
      configurable: true,
    });

    try {
      Object.defineProperty(nav, 'getGamepads', {
        configurable: true,
        writable: true,
        value: shimmedFn,
      });
    } catch {
      return { syncConnection() {}, uninstall() {} };
    }

    state = {
      hadOwn,
      prevDescriptor,
      readBasePads,
      entries,
      shimmedFn,
    };
    navShimRegistry.set(nav, state);
  }

  const entry: NavigatorShimEntry = {
    source,
    announcedConnected: false,
    lastIndex: null,
  };
  state.entries.add(entry);
  let installed = true;

  const peekSnap = () => (typeof source.peekSnapshot === 'function' ? source.peekSnapshot() : source.getSnapshot());

  const syncConnection = (active: boolean) => {
    if (!installed || active === entry.announcedConnected) return;
    entry.announcedConnected = active;
    const snap = peekSnap();
    if (active) {
      const reserved = new Set<number>();
      for (const other of state!.entries) {
        if (other !== entry && other.announcedConnected && other.lastIndex !== null) {
          reserved.add(other.lastIndex);
        }
      }
      const idx = findSlotIndex(state!.readBasePads(), reserved);
      entry.lastIndex = idx;
      dispatchGamepadEvent('gamepadconnected', buildStandardGamepad(snap, idx));
    } else {
      const prevIdx = entry.lastIndex;
      entry.lastIndex = null;
      if (prevIdx === null) return;
      const base = state!.readBasePads();
      // Never emit a colliding disconnect for a slot currently owned by a live physical controller.
      if (base[prevIdx] && base[prevIdx]!.connected) return;
      const disconnected = {
        ...buildStandardGamepad(snap, prevIdx),
        connected: false,
      } as unknown as Gamepad;
      dispatchGamepadEvent('gamepaddisconnected', disconnected);
    }
  };

  return {
    syncConnection,
    uninstall() {
      if (!installed) return;
      if (entry.announcedConnected) {
        syncConnection(false);
      }
      installed = false;
      state!.entries.delete(entry);
      if (state!.entries.size === 0) {
        navShimRegistry.delete(nav);
        try {
          if (nav.getGamepads === state!.shimmedFn) {
            if (state!.hadOwn && state!.prevDescriptor) {
              Object.defineProperty(nav, 'getGamepads', state!.prevDescriptor);
            } else {
              delete (nav as { getGamepads?: unknown }).getGamepads;
            }
          }
        } catch {
          // Ignore non-configurable environments
        }
      }
    },
  };
}
