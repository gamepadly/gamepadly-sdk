import { describe, expect, it, vi } from 'vitest';
import {
  DualSenseControllerManager,
  VIRTUAL_GAMEPAD_ID_PREFIX,
  createEmptyInput,
  createGamepadly,
  mergeVirtualInputState,
  type UnifiedInputState,
} from '../index.js';
import { createGameHost } from '../game/index.js';
import {
  computeDpadDirections,
  computeStickVector,
  createHandheldController,
  createLinearTriggerDragState,
  installVirtualGamepadShim,
  isHandheldControlActive,
  mountHandheld,
  resolveHandheldLayoutMode,
  stepLinearTriggerDrag,
} from '../handheld/index.js';

function makeFakeShadowDomEnv() {
  const winListeners = new Map<string, Set<EventListener>>();

  class FakeEl {
    tagName: string;
    className = '';
    textContent = '';
    innerHTML = '';
    type = '';
    style: Record<string, string> = {};
    offsetWidth = 34;
    attrs = new Map<string, string>();
    children: FakeEl[] = [];
    parentNode: FakeEl | null = null;
    shadowRoot: FakeEl | null = null;
    listeners = new Map<string, Set<EventListener>>();
    captured = new Set<number>();

    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    attachShadow() {
      this.shadowRoot = new FakeEl('shadow-root');
      return this.shadowRoot;
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }
    appendChild(child: FakeEl) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes: FakeEl[]) {
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(type: string, fn: EventListener) {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(fn);
    }
    removeEventListener(type: string, fn: EventListener) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev: Event) {
      const set = this.listeners.get(ev.type);
      if (set) for (const fn of set) fn(ev);
      return true;
    }
    setPointerCapture(id: number) {
      this.captured.add(id);
    }
    hasPointerCapture(id: number) {
      return this.captured.has(id);
    }
    releasePointerCapture(id: number) {
      this.captured.delete(id);
    }
    getBoundingClientRect() {
      return { left: 100, top: 100, width: 80, height: 40 };
    }
    querySelector(sel: string): FakeEl | null {
      const matchAttr = /^(?:([a-z-]+))?\[([^=\]]+)="([^"]+)"\]$/i.exec(sel);
      const matchClass = /^\.([a-z0-9_-]+)$/i.exec(sel);
      const walk = (node: FakeEl): FakeEl | null => {
        if (
          matchAttr &&
          (!matchAttr[1] || node.tagName === matchAttr[1].toUpperCase()) &&
          node.getAttribute(matchAttr[2]) === matchAttr[3]
        ) {
          return node;
        }
        if (matchClass && node.className.split(/\s+/).includes(matchClass[1])) return node;
        for (const c of node.children) {
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this);
    }
    collectText(): string {
      return [this.textContent, ...this.children.map((c) => c.collectText())].join(' ');
    }
  }

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const fakeWin = {
    innerWidth: 844,
    innerHeight: 390,
    addEventListener(type: string, fn: EventListener) {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: Event) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of set) fn(ev);
      return true;
    },
  };

  globalThis.document = {
    hidden: false,
    createElement: (tag: string) => new FakeEl(tag),
    addEventListener: fakeWin.addEventListener,
    removeEventListener: fakeWin.removeEventListener,
  } as unknown as Document;
  globalThis.window = fakeWin as unknown as Window & typeof globalThis;

  return {
    host: new FakeEl('div'),
    fakeWin,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    },
  };
}

describe('@gamepadly/sdk/handheld core virtual input fusion', () => {
  it('fuses virtual handheld state into DualSenseControllerManager, GamepadlyHub, and createGameHost without polluting physical slots', () => {
    const hid = new DualSenseControllerManager();
    const ctrl = createHandheldController(true);
    const hub = createGamepadly({ hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 });
    const detach = hub.attachVirtualInput(ctrl);

    const gameHost = createGameHost({
      gameId: 'handheld-fusion-test',
      locale: 'en',
      pauseWhenUnfocused: false,
      hub: { hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });

    try {
      // Physical controller registry remains strictly truthful (0 physical controllers)
      expect(hid.getConnectedControllers()).toEqual([]);

      ctrl.setStick('left', -0.75, 0.25);
      ctrl.setStick('right', 0.6, -0.4);
      ctrl.setTrigger('l2', 0.3);
      ctrl.setTrigger('r2', 0.88);
      ctrl.setButton('cross', true);
      ctrl.setButton('l1', true);

      const st = gameHost.sdk.input.getState();
      expect(st.connected).toBe(true);
      expect(st.source).toBe('gamepad');
      expect(st.mapping).toBe('standard');
      expect(st.identity.brand).toBe('nintendo');
      expect(gameHost.sdk.getCapabilities().matrix.analog_triggers.availability).toBe('ready');
      expect(gameHost.sdk.getCapabilities().matrix.hd_rumble.availability).toBe('unsupported');
      expect(st.lx).toBeCloseTo(-0.75, 5);
      expect(st.ly).toBeCloseTo(0.25, 5);
      expect(st.rx).toBeCloseTo(0.6, 5);
      expect(st.ry).toBeCloseTo(-0.4, 5);
      expect(st.l2).toBeCloseTo(0.3, 5);
      expect(st.r2).toBeCloseTo(0.88, 5);
      expect(st.buttons.cross).toBe(true);
      expect(st.buttons.l1).toBe(true);
      expect(st.buttons.l2Btn).toBe(false);
      expect(st.buttons.r2Btn).toBe(true);

      // P1 seat (`players.get(0)`) receives virtual handheld input; P2 stays idle
      expect(gameHost.sdk.players.get(0).input.getState().r2).toBeCloseTo(0.88, 5);
      expect(gameHost.sdk.players.get(1).input.getState().connected).toBe(false);

      // Standard ActionTracker consumes virtual inputs with zero game changes
      const actions = gameHost.sdk.createActions({
        attachWindowListeners: false,
        actions: { gas: ['r2'], drift: ['cross'] },
        axes: { steer: { stick: 'lx', deadzone: 0.08 } },
      });
      actions.update(gameHost.sdk.input.getState(), 100);
      expect(actions.isPressed('gas')).toBe(true);
      expect(actions.action('gas').value).toBeCloseTo(0.88, 5);
      expect(actions.isPressed('drift')).toBe(true);
      expect(actions.axis('steer')).toBeLessThan(-0.7);
      actions.dispose();

      // Folding / disabling handheld cleanly restores disconnected state
      ctrl.setActive(false);
      expect(gameHost.sdk.input.getState().connected).toBe(false);
    } finally {
      detach();
      gameHost.dispose();
      hub.dispose();
    }
  });

  it('preserves connected physical controller metadata and sensors while blending virtual overrides', () => {
    const physical: UnifiedInputState = createEmptyInput();
    physical.connected = true;
    physical.source = 'webhid';
    physical.mapping = 'hid';
    physical.isDualSense = true;
    physical.identity = {
      brand: 'sony',
      model: 'dualsense',
      displayName: 'PS5 DualSense',
      rawId: '054c:0ce6',
      transport: 'usb',
      source: 'webhid',
    };
    physical.lx = 0.4;
    physical.l2 = 0.2;
    physical.buttons.square = true;
    physical.gyro = { x: 0.5, y: 0.1, z: -0.2 };

    const ctrl = createHandheldController(true);
    ctrl.setStick('left', 0.1, 0); // physical 0.4 wins
    ctrl.setStick('right', -0.9, 0.2); // virtual wins
    ctrl.setTrigger('r2', 0.7);
    ctrl.setButton('circle', true);

    const merged = mergeVirtualInputState(physical, ctrl.getSnapshot());
    expect(merged.source).toBe('webhid');
    expect(merged.identity.brand).toBe('sony');
    expect(merged.gyro).toEqual({ x: 0.5, y: 0.1, z: -0.2 });
    expect(merged.lx).toBeCloseTo(0.4, 5);
    expect(merged.rx).toBeCloseTo(-0.9, 5);
    expect(merged.l2).toBeCloseTo(0.2, 5);
    expect(merged.r2).toBeCloseTo(0.7, 5);
    expect(merged.buttons.square).toBe(true);
    expect(merged.buttons.circle).toBe(true);
    expect(physical.buttons.circle).toBe(false);
  });
});

describe('@gamepadly/sdk/handheld linear L2/R2, stick, dpad & layout math', () => {
  it('supports tap-to-full 1.0, smooth 0..100% linear vertical drag, and zero overshoot deadband', () => {
    const drag = createLinearTriggerDragState(200, { travelPx: 80, deadzonePx: 6 });
    expect(drag.value).toBe(1);
    expect(stepLinearTriggerDrag(drag, 204)).toBe(1);
    expect(drag.engaged).toBe(false);

    expect(stepLinearTriggerDrag(drag, 206)).toBeCloseTo(1, 5);
    expect(stepLinearTriggerDrag(drag, 246)).toBeCloseTo(0.5, 5);
    expect(stepLinearTriggerDrag(drag, 286)).toBeCloseTo(0, 5);
    // Overshoot past bottom and reverse immediately
    expect(stepLinearTriggerDrag(drag, 340)).toBe(0);
    expect(stepLinearTriggerDrag(drag, 320)).toBeCloseTo(0.25, 5);
    expect(stepLinearTriggerDrag(drag, 260)).toBeCloseTo(1, 5);
  });

  it('clamps stick vectors, resolves 8-way D-pad, highlights active controls, and resolves Switch vs Pocket layouts', () => {
    const diag = computeStickVector(80, 80, 40);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 5);

    expect(computeDpadDirections(0, -20, 8)).toEqual({ up: true, down: false, left: false, right: false });
    expect(computeDpadDirections(20, 20, 8)).toEqual({ up: false, down: true, left: false, right: true });

    expect(isHandheldControlActive({ activeButtons: ['cross'], activeAxes: ['r2'] }, 'button', 'r2Btn')).toBe(true);
    expect(isHandheldControlActive({ activeButtons: ['cross'], activeAxes: ['r2'] }, 'button', 'square')).toBe(false);

    expect(resolveHandheldLayoutMode('auto', 844, 390)).toBe('switch');
    expect(resolveHandheldLayoutMode('auto', 568, 320)).toBe('switch');
    expect(resolveHandheldLayoutMode('auto', 390, 844)).toBe('pocket');
    expect(resolveHandheldLayoutMode('switch', 390, 844)).toBe('switch');
    expect(resolveHandheldLayoutMode('pocket', 1280, 800)).toBe('pocket');
  });
});

describe('@gamepadly/sdk/handheld optional navigator.getGamepads() shim', () => {
  it('exposes a standard W3C Gamepad to third-party web games while core HID ignores it as physical hardware', () => {
    const ctrl = createHandheldController(true);
    ctrl.setStick('left', 0.5, -0.25);
    ctrl.setTrigger('r2', 0.65);
    ctrl.setButton('cross', true);

    const shim = installVirtualGamepadShim(ctrl);
    const hid = new DualSenseControllerManager();
    try {
      const pads = navigator.getGamepads();
      expect(pads[0]?.connected).toBe(true);
      expect(pads[0]?.id.startsWith(VIRTUAL_GAMEPAD_ID_PREFIX)).toBe(true);
      expect(pads[0]?.mapping).toBe('standard');
      expect(pads[0]?.axes[0]).toBeCloseTo(0.5, 5);
      expect(pads[0]?.axes[1]).toBeCloseTo(-0.25, 5);
      expect(pads[0]?.buttons[0]?.pressed).toBe(true);
      expect(pads[0]?.buttons[7]?.value).toBeCloseTo(0.65, 5);

      // Core manager must NOT count our own virtual shim as a physical controller
      expect(hid.getConnectedControllers()).toEqual([]);

      // Disabling virtual controller removes it from navigator.getGamepads()
      ctrl.setActive(false);
      expect(navigator.getGamepads().filter(Boolean)).toHaveLength(0);
    } finally {
      shim.uninstall();
    }
  });
});

describe('@gamepadly/sdk/handheld Shadow DOM shell & multi-finger pointer isolation', () => {
  it('mounts Switch/Pocket Shadow DOM shell with zero Sony symbols, handles 3-finger concurrency and linear R2 slide cleanly', () => {
    const env = makeFakeShadowDomEnv();
    const hid = new DualSenseControllerManager();
    let gestureCount = 0;

    try {
      const handle = mountHandheld(env.host as unknown as HTMLElement, {
        target: hid,
        layout: 'auto',
        theme: 'graphite',
        activeControls: {
          activeButtons: ['cross', 'l1', 'r1'],
          activeAxes: ['leftStick', 'l2', 'r2'],
          analogTriggers: true,
        },
        onUserGesture: () => {
          gestureCount++;
        },
      });

      const shadow = env.host.shadowRoot!;
      expect(handle.getLayout()).toBe('switch'); // 844x390 landscape -> Switch split-grip!
      expect(handle.getTheme()).toBe('graphite');
      handle.setTheme('classic');
      expect(handle.getTheme()).toBe('classic');
      handle.setTheme('graphite');
      expect(shadow.querySelector('slot[name="bezel"]')).not.toBeNull();
      expect(shadow.querySelector('.gp-hh-hinge')).not.toBeNull();
      expect(shadow.querySelector('.gp-hh-spk')).not.toBeNull();
      // Default caps match Nintendo layout: L / ZL / ZR / R + X / Y / A / B and brand: 'nintendo'
      expect(shadow.querySelector('[data-gp-trigger-label="l2"]')?.textContent).toBe('ZL');
      expect(shadow.querySelector('[data-gp-trigger-label="r2"]')?.textContent).toBe('ZR');
      expect(shadow.querySelector('[data-gp-control="l1"]')?.textContent).toBe('L');
      expect(shadow.querySelector('[data-gp-control="r1"]')?.textContent).toBe('R');
      expect(shadow.querySelector('[data-gp-control="triangle"]')?.textContent).toBe('X');
      expect(shadow.querySelector('[data-gp-control="square"]')?.textContent).toBe('Y');
      expect(shadow.querySelector('[data-gp-control="circle"]')?.textContent).toBe('A');
      expect(shadow.querySelector('[data-gp-control="cross"]')?.textContent).toBe('B');
      expect(hid.getInputState().identity.brand).toBe('nintendo');
      handle.setLabelStyle('numbered');
      expect(shadow.querySelector('[data-gp-trigger-label="r2"]')?.textContent).toBe('R2');
      expect(shadow.querySelector('[data-gp-control="l1"]')?.textContent).toBe('L1');
      handle.setLabelStyle('standard');
      expect(shadow.querySelector('[data-gp-trigger-label="r2"]')?.textContent).toBe('RT');
      expect(shadow.querySelector('[data-gp-control="cross"]')?.textContent).toBe('A');
      expect(hid.getInputState().identity.brand).toBe('xbox');
      expect(hid.getCapabilityMatrixForSlot().impulse_triggers.inherent).toBe(false);
      handle.setLabelStyle('nintendo');
      expect(shadow.querySelector('[data-gp-trigger-label="r2"]')?.textContent).toBe('ZR');
      expect(shadow.querySelector('[data-gp-control="cross"]')?.textContent).toBe('B');
      expect(hid.getInputState().identity.brand).toBe('nintendo');
      const allText = shadow.collectText();
      for (const forbidden of ['△', '○', '×', '□']) {
        expect(allText).not.toContain(forbidden);
      }

      // Rotating viewport to 390x844 automatically switches to Pocket, and back to 844x390 restores Switch
      env.fakeWin.innerWidth = 390;
      env.fakeWin.innerHeight = 844;
      env.fakeWin.dispatchEvent(new Event('resize'));
      expect(handle.getLayout()).toBe('pocket');
      env.fakeWin.innerWidth = 844;
      env.fakeWin.innerHeight = 390;
      env.fakeWin.dispatchEvent(new Event('orientationchange'));
      expect(handle.getLayout()).toBe('switch');
      env.fakeWin.innerWidth = 390;
      env.fakeWin.innerHeight = 844;
      env.fakeWin.dispatchEvent(new Event('resize'));
      expect(handle.getLayout()).toBe('pocket');

      // Independent 3-finger concurrency: Left Stick (id 11) + Linear R2 (id 12) + A button (id 13)
      const leftStick = shadow.querySelector('[data-gp-control="leftStick"]')!;
      const r2 = shadow.querySelector('[data-gp-control="r2"]')!;
      const r2Readout = shadow.querySelector('[data-gp-trigger-readout="r2"]')!;
      const aBtn = shadow.querySelector('[data-gp-control="cross"]')!;

      const ptr = (type: string, pointerId: number, clientX: number, clientY: number) =>
        Object.assign(new Event(type), {
          pointerId,
          clientX,
          clientY,
          preventDefault() {},
          stopPropagation() {},
        });

      // Finger 1 pushes Left Stick right (center is x=140, y=120)
      leftStick.dispatchEvent(ptr('pointerdown', 11, 174, 120));
      // Finger 2 taps R2 -> immediately 100%
      r2.dispatchEvent(ptr('pointerdown', 12, 140, 120));
      expect(r2Readout.textContent).toBe('100%');
      // Finger 3 presses A button
      aBtn.dispatchEvent(ptr('pointerdown', 13, 140, 120));
      expect(gestureCount).toBe(3);

      // Slide Finger 2 down 40px -> smooth linear modulation (~50%), while Finger 1 & 3 stay held!
      r2.dispatchEvent(ptr('pointermove', 12, 140, 160));
      const midState = hid.getInputState();
      expect(midState.lx).toBeGreaterThan(0.9);
      expect(midState.r2).toBeGreaterThan(0.35);
      expect(midState.r2).toBeLessThan(0.7);
      expect(midState.buttons.cross).toBe(true);

      // Slide Finger 2 all the way down (+95px) -> stays "0%" while held (NOT "↕")
      r2.dispatchEvent(ptr('pointermove', 12, 140, 215));
      expect(r2Readout.textContent).toBe('0%');
      expect(hid.getInputState().r2).toBe(0);

      // Release Finger 3 (A) -> Stick (11) & R2 (12) remain independently active
      aBtn.dispatchEvent(ptr('pointerup', 13, 140, 120));
      expect(hid.getInputState().buttons.cross).toBe(false);
      expect(hid.getInputState().lx).toBeGreaterThan(0.9);

      // Release Finger 2 (R2) -> readout reverts to analog cue "↕"
      r2.dispatchEvent(ptr('pointerup', 12, 140, 215));
      expect(r2Readout.textContent).toBe('↕');

      // Forgiving ABXY diamond gap capture + thumb-slide:
      // Landing slightly off-cap inside the diamond routes to nearest button (bottom -> A),
      // sliding right seamlessly rolls to B, and lifting releases cleanly.
      const diamond = shadow.querySelector('.gp-hh-diamond')!;
      const ptrTarget = (type: string, pointerId: number, clientX: number, clientY: number) => {
        const ev = ptr(type, pointerId, clientX, clientY);
        Object.defineProperty(ev, 'target', { value: diamond });
        return ev;
      };
      diamond.dispatchEvent(ptrTarget('pointerdown', 21, 140, 134));
      expect(hid.getInputState().buttons.cross).toBe(true);
      diamond.dispatchEvent(ptrTarget('pointermove', 21, 168, 120));
      expect(hid.getInputState().buttons.cross).toBe(false);
      expect(hid.getInputState().buttons.circle).toBe(true);
      diamond.dispatchEvent(ptrTarget('pointerup', 21, 168, 120));
      expect(hid.getInputState().buttons.circle).toBe(false);

      // Disabling handheld switches to transparent passthrough and clears remaining held stick
      handle.setEnabled(false);
      expect(hid.getInputState().connected).toBe(false);

      handle.dispose();
      expect(hid.getVirtualInputSource()).toBeNull();
    } finally {
      env.restore();
    }
  });

  it('latches fast sub-frame button & trigger taps, ignores spurious lostpointercapture, tracks window fallback, and flashes visuals', () => {
    vi.useFakeTimers();
    const env = makeFakeShadowDomEnv();
    const hid = new DualSenseControllerManager();

    try {
      const handle = mountHandheld(env.host as unknown as HTMLElement, {
        target: hid,
        layout: 'auto',
        theme: 'graphite',
      });
      const shadow = env.host.shadowRoot!;
      const bBtn = shadow.querySelector('[data-gp-control="cross"]')!;
      const r2 = shadow.querySelector('[data-gp-control="r2"]')!;
      const dpad = shadow.querySelector('[data-gp-control="dpad"]')!;

      const ptr = (type: string, pointerId: number, clientX: number, clientY: number, pointerType = 'touch') =>
        Object.assign(new Event(type), {
          pointerId,
          pointerType,
          clientX,
          clientY,
          preventDefault() {},
          stopPropagation() {},
        });

      // 1. Sub-frame fast tap (down + up before ANY getInputState() poll) stays latched for 1 frame
      //    and keeps data-flash="true" visible for >= 115ms even after pointerup.
      bBtn.dispatchEvent(ptr('pointerdown', 31, 140, 120));
      vi.advanceTimersByTime(10);
      bBtn.dispatchEvent(ptr('pointerup', 31, 140, 120));
      expect(bBtn.getAttribute('data-pressed')).toBe('false');
      expect(bBtn.getAttribute('data-flash')).toBe('true');
      // First frame poll observes the fast tap (and a second read in the same tick agrees)
      expect(hid.getInputState().buttons.cross).toBe(true);
      expect(hid.getInputState().buttons.cross).toBe(true);
      // Next frame (>= 12ms later) cleanly releases input; visual flash finishes after 115ms total
      vi.advanceTimersByTime(16);
      expect(hid.getInputState().buttons.cross).toBe(false);
      expect(bBtn.getAttribute('data-flash')).toBe('true');
      vi.advanceTimersByTime(110);
      expect(bBtn.getAttribute('data-flash')).toBe('false');

      // 2. Fast linear trigger tap (down + up before poll) also latches for 1 frame
      r2.dispatchEvent(ptr('pointerdown', 32, 140, 120));
      r2.dispatchEvent(ptr('pointerup', 32, 140, 120));
      expect(hid.getInputState().r2).toBe(1);
      expect(hid.getInputState().buttons.r2Btn).toBe(true);
      vi.advanceTimersByTime(16);
      expect(hid.getInputState().r2).toBe(0);
      expect(hid.getInputState().buttons.r2Btn).toBe(false);

      // 3. Spurious iOS WebKit `lostpointercapture` mid-hold does NOT drop the press;
      //    releasing via global `window` pointerup cleans up seamlessly.
      bBtn.dispatchEvent(ptr('pointerdown', 33, 140, 120));
      bBtn.dispatchEvent(ptr('lostpointercapture', 33, 140, 120));
      expect(hid.getInputState().buttons.cross).toBe(true);
      env.fakeWin.dispatchEvent(ptr('pointerup', 33, 140, 120));
      expect(hid.getInputState().buttons.cross).toBe(false);

      // 4. Stale pointer takeover on single-thumb controls (e.g. swallowed pointercancel on iOS)
      dpad.dispatchEvent(ptr('pointerdown', 34, 140, 102)); // up
      expect(hid.getInputState().buttons.up).toBe(true);
      // Without pointerup on 34, a fresh tap on D-pad down (35) takes over immediately
      dpad.dispatchEvent(ptr('pointerdown', 35, 140, 138));
      expect(hid.getInputState().buttons.up).toBe(false);
      expect(hid.getInputState().buttons.down).toBe(true);
      // Zero-touch watchdog cleans up any leaked touch pointer after all fingers lift
      env.fakeWin.dispatchEvent(Object.assign(new Event('touchend'), { touches: [] }));
      vi.advanceTimersByTime(40);
      expect(hid.getInputState().buttons.down).toBe(false);

      handle.dispose();
    } finally {
      env.restore();
      vi.useRealTimers();
    }
  });
});
