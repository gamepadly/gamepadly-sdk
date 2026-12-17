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
  defineHandheldElement,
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
    private _innerHTML = '';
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
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(v: string) {
      this._innerHTML = v;
      this.children.length = 0;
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

  const host = new FakeEl('div');
  let customHostRect: { left: number; top: number; width: number; height: number } | null = null;
  host.getBoundingClientRect = () =>
    customHostRect ?? { left: 0, top: 0, width: fakeWin.innerWidth, height: fakeWin.innerHeight };

  return {
    host,
    fakeWin,
    winListeners,
    setHostRect(rect: { left: number; top: number; width: number; height: number } | null) {
      customHostRect = rect;
    },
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
    // Position-based aliases (south/east/west/north/start/select) resolve to base button names seamlessly
    expect(isHandheldControlActive({ activeButtons: ['south', 'start'] }, 'button', 'cross')).toBe(true);
    expect(isHandheldControlActive({ activeButtons: ['south', 'start'] }, 'button', 'options')).toBe(true);
    expect(isHandheldControlActive({ activeButtons: ['cross'] }, 'button', 'south')).toBe(true);
    expect(isHandheldControlActive({ activeButtons: ['south'] }, 'button', 'east')).toBe(false);

    const aliasCtrl = createHandheldController(true);
    aliasCtrl.setButton('south', true);
    aliasCtrl.setButton('start', true);
    expect(aliasCtrl.getSnapshot().buttons.cross).toBe(true);
    expect(aliasCtrl.getSnapshot().buttons.options).toBe(true);
    aliasCtrl.setButton('south', false);
    expect(aliasCtrl.getSnapshot().buttons.cross).toBeUndefined();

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
      // Position aliases highlight the matching Shadow DOM gameplay controls
      handle.setActiveControls({ activeButtons: ['south', 'west'] });
      expect(shadow.querySelector('[data-gp-control="cross"]')?.getAttribute('data-active')).toBe('true');
      expect(shadow.querySelector('[data-gp-control="square"]')?.getAttribute('data-active')).toBe('true');
      expect(shadow.querySelector('[data-gp-control="circle"]')?.getAttribute('data-active')).toBe('false');
      expect(shadow.querySelector('[data-gp-control="triangle"]')?.getAttribute('data-active')).toBe('false');
      handle.setActiveControls({
        activeButtons: ['cross', 'l1', 'r1'],
        activeAxes: ['leftStick', 'l2', 'r2'],
        analogTriggers: true,
      });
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

  it('[SDK-1] preserves fast-tap latches across capability polls and prevents linear trigger 0% snap-back spikes', () => {
    vi.useFakeTimers();
    const ctrl = createHandheldController(true);
    const hid = new DualSenseControllerManager();
    const hub = createGamepadly({ hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 });
    const detach = hub.attachVirtualInput(ctrl);
    const shim = installVirtualGamepadShim(ctrl);

    try {
      // 1. Fast sub-frame button & trigger taps must NOT be consumed by capability polls or HID slot polls
      ctrl.setButton('cross', true);
      ctrl.setButton('cross', false);
      ctrl.setTrigger('r2', 0.9);
      ctrl.setTrigger('r2', 0);

      hub.syncCapabilities();
      expect(hub.active.getCapabilities().tier).toBe('standard_gamepad');
      expect(hid.getCapabilityMatrixForSlot().analog_triggers.availability).toBe('ready');
      expect(hid.getConnectedControllers()).toEqual([]);

      // Even > 12ms later (past the post-observation window), the game's FIRST input read still sees both taps
      vi.advanceTimersByTime(25);
      const firstGameFrame = hub.active.input.getState();
      expect(firstGameFrame.buttons.cross).toBe(true);
      expect(firstGameFrame.r2).toBeCloseTo(0.9, 5);
      expect(firstGameFrame.buttons.r2Btn).toBe(true);

      // Next frame (>= 12ms after game observed it) cleanly releases
      vi.advanceTimersByTime(16);
      const nextGameFrame = hub.active.input.getState();
      expect(nextGameFrame.buttons.cross).toBe(false);
      expect(nextGameFrame.r2).toBe(0);
      expect(nextGameFrame.buttons.r2Btn).toBe(false);

      // 2. Dragging an already-observed multi-frame hold on ZL/ZR down to <= 0.1 must NOT spike back up
      ctrl.setTrigger('r2', 1.0);
      expect(ctrl.getSnapshot().r2).toBe(1.0); // Frame 1 observes the hold
      // Between Frame 1 and Frame 2, thumb drags linearly from 0.6 -> 0.05 -> 0
      ctrl.setTrigger('r2', 0.6);
      ctrl.setTrigger('r2', 0.05);
      const lowDrag = ctrl.getSnapshot();
      expect(lowDrag.r2).toBeCloseTo(0.05, 5);
      expect(lowDrag.buttons.r2Btn).toBe(false);
      ctrl.setTrigger('r2', 0);
      expect(ctrl.getSnapshot().r2).toBe(0);
    } finally {
      shim.uninstall();
      detach();
      hub.dispose();
      vi.useRealTimers();
    }
  });

  it('[SDK-2] prevents stuck digital buttons in two-thumb touch play and blocks ABXY diamond hover-press leaks', () => {
    vi.useFakeTimers();
    const env = makeFakeShadowDomEnv();
    const hid = new DualSenseControllerManager();

    try {
      const handle = mountHandheld(env.host as unknown as HTMLElement, {
        target: hid,
        layout: 'switch',
      });
      const shadow = env.host.shadowRoot!;
      const leftStick = shadow.querySelector('[data-gp-control="leftStick"]')!;
      const crossBtn = shadow.querySelector('[data-gp-control="cross"]')!;
      const diamond = shadow.querySelector('.gp-hh-diamond')!;

      const ptr = (
        type: string,
        pointerId: number,
        clientX: number,
        clientY: number,
        extra: Record<string, unknown> = {}
      ) =>
        Object.assign(new Event(type), {
          pointerId,
          pointerType: 'touch',
          clientX,
          clientY,
          preventDefault() {},
          stopPropagation() {},
          ...extra,
        });

      // 1. Two-thumb touch: Left Stick held (id=11) + right thumb taps cross (id=12) whose pointerup is swallowed.
      //    Re-tapping cross (id=13) and releasing 13 must evict stale 12 so cross releases cleanly.
      leftStick.dispatchEvent(ptr('pointerdown', 11, 174, 120));
      crossBtn.dispatchEvent(ptr('pointerdown', 12, 600, 200));
      expect(hid.getInputState().buttons.cross).toBe(true);
      crossBtn.dispatchEvent(ptr('pointerdown', 13, 600, 200));
      crossBtn.dispatchEvent(ptr('pointerup', 13, 600, 200));
      expect(hid.getInputState().buttons.cross).toBe(false);
      expect(hid.getInputState().lx).toBeGreaterThan(0.9);

      // 2. Two-thumb multi-touch watchdog: swallowed pointerup on cross (id=14) while left thumb stays on stick (id=11)
      crossBtn.dispatchEvent(ptr('pointerdown', 14, 600, 200));
      expect(hid.getInputState().buttons.cross).toBe(true);
      env.fakeWin.dispatchEvent(
        Object.assign(new Event('touchend'), { touches: [{ clientX: 174, clientY: 120 }] })
      );
      vi.advanceTimersByTime(40);
      expect(hid.getInputState().buttons.cross).toBe(false);
      expect(hid.getInputState().lx).toBeGreaterThan(0.9);
      leftStick.dispatchEvent(ptr('pointerup', 11, 174, 120));

      // 3. ABXY diamond missed pointerup + mouse hover with buttons: 0 must release and never press buttons
      const diamondEv = (type: string, clientX: number, clientY: number, buttons: number) => {
        const ev = ptr(type, 1, clientX, clientY, { pointerType: 'mouse', buttons });
        Object.defineProperty(ev, 'target', { value: diamond });
        return ev;
      };
      diamond.dispatchEvent(diamondEv('pointerdown', 140, 134, 1));
      expect(hid.getInputState().buttons.cross).toBe(true);
      // Mouse button released off-window (missed pointerup), then cursor hovers over diamond with buttons=0
      diamond.dispatchEvent(diamondEv('pointermove', 168, 120, 0));
      expect(hid.getInputState().buttons.cross).toBe(false);
      expect(hid.getInputState().buttons.circle).toBe(false);
      // Further hovers never press anything
      diamond.dispatchEvent(diamondEv('pointermove', 140, 102, 0));
      expect(hid.getInputState().buttons.triangle).toBe(false);

      // 4. Missed pointerup on diamond (id=1) followed by direct click on face cap <button> (id=1) releases cleanly
      diamond.dispatchEvent(diamondEv('pointerdown', 168, 120, 1));
      expect(hid.getInputState().buttons.circle).toBe(true);
      crossBtn.dispatchEvent(ptr('pointerdown', 1, 140, 134, { pointerType: 'mouse', buttons: 1 }));
      expect(hid.getInputState().buttons.circle).toBe(false);
      expect(hid.getInputState().buttons.cross).toBe(true);
      crossBtn.dispatchEvent(ptr('pointerup', 1, 140, 134, { pointerType: 'mouse', buttons: 0 }));
      expect(hid.getInputState().buttons.cross).toBe(false);
      diamond.dispatchEvent(diamondEv('pointermove', 168, 120, 0));
      expect(hid.getInputState().buttons.circle).toBe(false);

      handle.dispose();
    } finally {
      env.restore();
      vi.useRealTimers();
    }
  });

  it('[SDK-3] filters virtual shim in getGamepadForSlot(), fuses hub.player(0) & createGameHost().sdk.players.get(0), and notifies capability listeners without polling', () => {
    const winTarget = new EventTarget();
    const docTarget = new EventTarget();
    let focused = true;
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    globalThis.window = {
      addEventListener: winTarget.addEventListener.bind(winTarget),
      removeEventListener: winTarget.removeEventListener.bind(winTarget),
      dispatchEvent: winTarget.dispatchEvent.bind(winTarget),
    } as unknown as Window & typeof globalThis;
    globalThis.document = {
      hidden: false,
      hasFocus: () => focused,
      addEventListener: docTarget.addEventListener.bind(docTarget),
      removeEventListener: docTarget.removeEventListener.bind(docTarget),
    } as unknown as Document;

    const ctrl = createHandheldController(true);
    const shim = installVirtualGamepadShim(ctrl);
    const hid = new DualSenseControllerManager();
    const hub = createGamepadly({ hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 });
    const capEvents: Array<{ tier: string; brand: string }> = [];
    hub.onCapabilitiesChange((e) => capEvents.push({ tier: e.active.tier, brand: e.active.identity.brand }));
    const detach = hub.attachVirtualInput(ctrl);

    const hostWithSeats = createGameHost({
      gameId: 'virtual-seats-test',
      locale: 'en',
      tabChannelName: false,
      getPlayerSeats: () => [null, null],
      hub: { hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });
    const hostWithoutSeats = createGameHost({
      gameId: 'virtual-noseats-test',
      locale: 'en',
      tabChannelName: false,
      hub: { hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });

    try {
      // Virtual shim must NEVER be returned as a physical gamepad or misclassified as generic
      expect(hid.getActiveGamepad()).toBeNull();
      expect(hid.getConnectedControllers()).toEqual([]);
      expect(hid.getInputState().identity.rawId).toBe('gamepadly-virtual-handheld');
      expect(hid.getInputState().identity.brand).toBe('nintendo');
      expect(hid.getCapabilityMatrixForSlot().analog_triggers.availability).toBe('ready');
      expect(hid.getCapabilityMatrixForSlot().hd_rumble.availability).toBe('unsupported');

      // hub.player(0) fuses virtual handheld input & capabilities while P2 stays idle
      ctrl.setStick('left', 0.8, -0.3);
      ctrl.setButton('cross', true);
      const p1 = hub.player(0);
      expect(p1.getSlotId()).toBeNull();
      expect(p1.getCapabilities().tier).toBe('standard_gamepad');
      expect(p1.getCapabilities().identity.brand).toBe('nintendo');
      expect(p1.getCapabilities().matrix.analog_triggers.availability).toBe('ready');
      expect(p1.input.getState().connected).toBe(true);
      expect(p1.input.getState().lx).toBeCloseTo(0.8, 5);
      expect(p1.input.getState().buttons.cross).toBe(true);
      expect(hub.player(1).input.getState().connected).toBe(false);
      expect(hub.player(1).getCapabilities().tier).toBe('keyboard_mouse');

      // createGameHost().sdk.players.get(0) matches sdk.getCapabilities() & sdk.input.getState() in both modes
      for (const h of [hostWithSeats, hostWithoutSeats]) {
        expect(h.sdk.players.get(0).getCapabilities().tier).toBe('standard_gamepad');
        expect(h.sdk.players.get(0).getCapabilities().identity.brand).toBe('nintendo');
        expect(h.sdk.players.get(0).input.getState().lx).toBeCloseTo(0.8, 5);
        expect(h.sdk.players.get(1).getCapabilities().tier).toBe('keyboard_mouse');
      }

      // When backgrounded (foreground === false), players.get(0) neutralizes inputs while keeping connected & virtual identity
      focused = false;
      winTarget.dispatchEvent(new Event('blur'));
      for (const h of [hostWithSeats, hostWithoutSeats]) {
        expect(h.isForeground()).toBe(false);
        const activeBg = h.sdk.input.getState();
        const p1Bg = h.sdk.players.get(0).input.getState();
        expect(p1Bg.connected).toBe(true);
        expect(p1Bg.identity.rawId).toBe(activeBg.identity.rawId);
        expect(p1Bg.lx).toBe(0);
        expect(p1Bg.buttons.cross).toBe(false);
      }

      // Changing virtual brand or active state notifies onCapabilitiesChange even with capabilityPollMs: 0
      capEvents.length = 0;
      ctrl.setBrand('xbox');
      expect(capEvents.at(-1)).toEqual({ tier: 'standard_gamepad', brand: 'xbox' });
      ctrl.setActive(false);
      expect(capEvents.at(-1)).toEqual({ tier: 'keyboard_mouse', brand: 'none' });
      ctrl.setActive(true);
      expect(capEvents.at(-1)).toEqual({ tier: 'standard_gamepad', brand: 'xbox' });
    } finally {
      detach();
      shim.uninstall();
      hostWithSeats.dispose();
      hostWithoutSeats.dispose();
      hub.dispose();
      globalThis.window = prevWin;
      globalThis.document = prevDoc;
    }
  });

  it('[SDK-4] supports out-of-order shim uninstall and avoids colliding index 0 gamepaddisconnected events', () => {
    const dispatched: Array<{ type: string; index: number; connected: boolean }> = [];
    const prevWin = globalThis.window;
    const prevNav = globalThis.navigator;
    let physPads: Array<Gamepad | null> = [];
    const origGetGamepads = () => physPads;

    globalThis.window = {
      dispatchEvent(ev: Event) {
        const gp = (ev as Event & { gamepad?: Gamepad }).gamepad;
        if (gp) dispatched.push({ type: ev.type, index: gp.index, connected: gp.connected });
        return true;
      },
    } as unknown as Window & typeof globalThis;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { getGamepads: origGetGamepads },
    });

    try {
      const ctrlA = createHandheldController(true);
      const ctrlB = createHandheldController(true);
      ctrlB.setStick('left', 0.7, 0);

      const shimA = installVirtualGamepadShim(ctrlA);
      const shimB = installVirtualGamepadShim(ctrlB);
      shimA.syncConnection(true);
      shimB.syncConnection(true);

      // Uninstall A BEFORE B -> B stays live on navigator.getGamepads()
      shimA.uninstall();
      const padsWithB = navigator.getGamepads().filter(Boolean);
      expect(padsWithB).toHaveLength(1);
      expect(padsWithB[0]!.axes[0]).toBeCloseTo(0.7, 5);

      // Uninstall B -> original getGamepads function is cleanly restored
      shimB.uninstall();
      expect(navigator.getGamepads).toBe(origGetGamepads);

      // No colliding gamepaddisconnected at index 0 when a physical gamepad occupies slot 0
      dispatched.length = 0;
      const ctrlC = createHandheldController(true);
      const shimC = installVirtualGamepadShim(ctrlC);
      shimC.syncConnection(true);
      expect(dispatched).toEqual([{ type: 'gamepadconnected', index: 0, connected: true }]);

      // Physical controller plugs into index 0 before virtual shell folds
      physPads = [
        {
          id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
          index: 0,
          connected: true,
          mapping: 'standard',
          axes: [0, 0, 0, 0],
          buttons: [],
        } as unknown as Gamepad,
      ];
      shimC.syncConnection(false);
      expect(dispatched.filter((e) => e.type === 'gamepaddisconnected')).toHaveLength(0);
      shimC.uninstall();
    } finally {
      globalThis.window = prevWin;
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        writable: true,
        value: prevNav,
      });
    }
  });

  it('[SDK-7B] handles repeat mountHandheld(), layout-switch pointer aborts, narrow embedded hosts, and <gamepadly-handheld> attributes', () => {
    const env = makeFakeShadowDomEnv();
    const hid = new DualSenseControllerManager();

    try {
      // 1. Repeat mountHandheld() auto-disposes prior mount; stale dispose() does not wipe active mount
      const h1 = mountHandheld(env.host as unknown as HTMLElement, { target: hid, theme: 'graphite' });
      const listenersAfterFirst = env.winListeners.get('resize')?.size ?? 0;
      const h2 = mountHandheld(env.host as unknown as HTMLElement, { target: hid, theme: 'classic' });
      expect(env.winListeners.get('resize')?.size).toBe(listenersAfterFirst);
      h1.dispose(); // stale dispose must be a no-op
      expect(env.host.shadowRoot!.querySelector('.gp-hh')?.getAttribute('data-theme')).toBe('classic');
      expect(hid.getVirtualInputSource()).toBe(h2.controller);

      // 2. Switching layout aborts active pointers cleanly
      const stick = env.host.shadowRoot!.querySelector('[data-gp-control="leftStick"]')!;
      stick.dispatchEvent(
        Object.assign(new Event('pointerdown'), {
          pointerId: 7,
          clientX: 174,
          clientY: 120,
          preventDefault() {},
          stopPropagation() {},
        })
      );
      expect(hid.getInputState().lx).toBeGreaterThan(0.9);
      h2.setLayout('pocket');
      expect(hid.getInputState().lx).toBe(0);

      // 3. Narrow embedded non-fullscreen host (< 500px) in a wide desktop viewport resolves to 'pocket';
      //    wide embedded host resolves to 'switch'; fullscreen ignores narrow host rect and uses viewport.
      env.fakeWin.innerWidth = 1440;
      env.fakeWin.innerHeight = 900;
      env.setHostRect({ left: 0, top: 0, width: 390, height: 220 });
      h2.setLayout('auto');
      expect(h2.getLayout()).toBe('pocket');

      env.setHostRect({ left: 0, top: 0, width: 960, height: 540 });
      env.fakeWin.dispatchEvent(new Event('resize'));
      expect(h2.getLayout()).toBe('switch');

      env.setHostRect({ left: 0, top: 0, width: 390, height: 220 });
      h2.setFullscreen(true);
      expect(h2.getLayout()).toBe('switch');
      h2.dispose();

      // 4. <gamepadly-handheld> custom element: preserves activeControls across attachTarget(),
      //    observes 'inject-gamepad-api', and restores defaults on attribute removal.
      const prevCustomElements = (globalThis as { customElements?: unknown }).customElements;
      const prevHtmlElement = (globalThis as { HTMLElement?: unknown }).HTMLElement;
      const prevNav = globalThis.navigator;
      const registry = new Map<string, CustomElementConstructor>();
      class FakeHTMLElement {
        isConnected = true;
        shadowRoot: ReturnType<typeof document.createElement> | null = null;
        private _attrs = new Map<string, string>();
        attachShadow() {
          this.shadowRoot = document.createElement('shadow-root');
          return this.shadowRoot;
        }
        getAttribute(name: string) {
          return this._attrs.get(name) ?? null;
        }
        hasAttribute(name: string) {
          return this._attrs.has(name);
        }
        setAttribute(name: string, val: string) {
          const oldVal = this._attrs.get(name) ?? null;
          this._attrs.set(name, val);
          (this as unknown as { attributeChangedCallback?: (n: string, o: string | null, v: string | null) => void }).attributeChangedCallback?.(
            name,
            oldVal,
            val
          );
        }
        removeAttribute(name: string) {
          const oldVal = this._attrs.get(name) ?? null;
          this._attrs.delete(name);
          (this as unknown as { attributeChangedCallback?: (n: string, o: string | null, v: string | null) => void }).attributeChangedCallback?.(
            name,
            oldVal,
            null
          );
        }
        getBoundingClientRect() {
          return { left: 0, top: 0, width: 844, height: 390 };
        }
      }
      (globalThis as { HTMLElement?: unknown }).HTMLElement = FakeHTMLElement;
      (globalThis as { customElements?: unknown }).customElements = {
        get: (tag: string) => registry.get(tag),
        define: (tag: string, ctor: CustomElementConstructor) => registry.set(tag, ctor),
      };
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        writable: true,
        value: { getGamepads: () => [] },
      });
      try {
        defineHandheldElement('gamepadly-handheld-test');
        const Ctor = registry.get('gamepadly-handheld-test') as unknown as {
          new (): FakeHTMLElement & {
            connectedCallback(): void;
            disconnectedCallback(): void;
            attachTarget(t: DualSenseControllerManager | null): void;
            handheld: ReturnType<typeof mountHandheld> | null;
          };
          observedAttributes: string[];
        };
        expect(Ctor.observedAttributes).toContain('inject-gamepad-api');
        const el = new Ctor();
        el.setAttribute('theme', 'classic');
        el.setAttribute('layout', 'pocket');
        el.setAttribute('label-style', 'standard');
        el.connectedCallback();
        expect(el.handheld?.getTheme()).toBe('classic');
        expect(el.handheld?.getLayout()).toBe('pocket');

        el.handheld?.setActiveControls({ activeButtons: ['cross'], analogTriggers: true });
        el.attachTarget(hid);
        expect(
          el.shadowRoot!.querySelector('[data-gp-control="cross"]')?.getAttribute('data-active')
        ).toBe('true');
        expect(
          el.shadowRoot!.querySelector('[data-gp-control="square"]')?.getAttribute('data-active')
        ).toBe('false');

        // Toggling inject-gamepad-api remounts with W3C Gamepad shim active and keeps activeControls
        el.setAttribute('inject-gamepad-api', '');
        expect(navigator.getGamepads().filter(Boolean)).toHaveLength(1);
        expect(
          el.shadowRoot!.querySelector('[data-gp-control="square"]')?.getAttribute('data-active')
        ).toBe('false');
        el.removeAttribute('inject-gamepad-api');
        expect(navigator.getGamepads().filter(Boolean)).toHaveLength(0);

        // Removing theme / layout / label-style restores defaults ('graphite', 'auto', 'nintendo')
        el.removeAttribute('theme');
        expect(el.handheld?.getTheme()).toBe('graphite');
        el.removeAttribute('layout');
        expect(el.handheld?.getLayout()).toBe('switch');
        el.removeAttribute('label-style');
        expect(el.shadowRoot!.querySelector('[data-gp-trigger-label="r2"]')?.textContent).toBe('ZR');

        el.disconnectedCallback();
      } finally {
        (globalThis as { customElements?: unknown }).customElements = prevCustomElements;
        (globalThis as { HTMLElement?: unknown }).HTMLElement = prevHtmlElement;
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          writable: true,
          value: prevNav,
        });
      }
    } finally {
      env.restore();
    }
  });
});
