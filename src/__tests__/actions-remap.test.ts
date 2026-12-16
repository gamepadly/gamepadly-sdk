import { describe, expect, it } from 'vitest';
import { createActionTracker, createEmptyInput, getButtonLabel, isControllerBinding, type UnifiedInputState } from '../index.js';

function pad(): UnifiedInputState {
  const s = createEmptyInput();
  s.source = 'gamepad';
  s.connected = true;
  return s;
}

describe('ActionTracker.repeated()', () => {
  it('fires on the press, after the delay, then every interval while held', () => {
    const actions = createActionTracker({
      actions: { down: ['down', 'ly+', 'ArrowDown'] },
      repeat: { delayMs: 300, intervalMs: 100 },
      attachWindowListeners: false,
    });
    const s = pad();
    const fired: number[] = [];
    s.buttons.down = true;
    for (let t = 0; t <= 600; t += 50) {
      actions.update(s, t);
      if (actions.repeated('down')) fired.push(t);
    }
    expect(fired).toEqual([0, 300, 400, 500, 600]);

    s.buttons.down = false;
    actions.update(s, 650);
    expect(actions.repeated('down')).toBe(false);
    // A stick held past the analog threshold repeats the same way.
    s.ly = 0.9;
    actions.update(s, 700);
    expect(actions.repeated('down')).toBe(true);
    expect(actions.action('down').repeated).toBe(true);
    actions.update(s, 750);
    expect(actions.repeated('down')).toBe(false);
  });
});

describe('ActionTracker remapping', () => {
  it('reports the newly pressed input with position names, keys and mouse buttons', () => {
    const actions = createActionTracker({ actions: { jump: ['south'] }, attachWindowListeners: false });
    const s = pad();
    actions.update(s, 0);
    expect(actions.lastPressed()).toBeNull();

    s.buttons.circle = true;
    actions.update(s, 16);
    expect(actions.lastPressed()).toBe('east');
    actions.update(s, 32); // still held: not new
    expect(actions.lastPressed()).toBeNull();

    s.r2 = 0.8;
    actions.update(s, 48);
    expect(actions.lastPressed()).toBe('r2');

    s.lx = -1;
    actions.update(s, 64);
    expect(actions.lastPressed()).toBe('lx-');

    actions.setKeyDown('KeyK', true);
    actions.update(s, 80);
    expect(actions.lastPressed()).toBe('KeyK');

    actions.setMouseButton('MouseRight', true);
    actions.update(s, 96);
    expect(actions.lastPressed()).toBe('MouseRight');
  });

  it('ignores the synthesized keyboard fallback state when looking for controller presses', () => {
    const actions = createActionTracker({ actions: {}, attachWindowListeners: false });
    const s = pad();
    s.source = 'keyboard_mouse';
    s.buttons.cross = true;
    actions.update(s, 0);
    expect(actions.lastPressed()).toBeNull();
  });

  it('rebinds an action, keeps it released until the picking press ends, and round-trips through JSON', () => {
    const spec = {
      actions: { jump: ['south', 'Space'], fire: ['r2'] },
      axes: { moveX: { stick: 'lx' as const, negativeKeys: ['KeyA'], positiveKeys: ['KeyD'] } },
    };
    const actions = createActionTracker({ ...spec, attachWindowListeners: false });
    const s = pad();

    // The player presses East to choose it for Jump.
    s.buttons.circle = true;
    actions.update(s, 0);
    const picked = actions.lastPressed();
    expect(picked).toBe('east');
    actions.setBindings({ actions: { jump: [picked!, 'Space'] } });

    actions.update(s, 16);
    expect(actions.isPressed('jump')).toBe(false); // the picking press does not jump
    s.buttons.circle = false;
    actions.update(s, 32);
    s.buttons.circle = true;
    actions.update(s, 48);
    expect(actions.justPressed('jump')).toBe(true);

    s.buttons.cross = true; // the old binding no longer jumps
    s.buttons.circle = false;
    actions.update(s, 64);
    expect(actions.isPressed('jump')).toBe(false);

    // Rebind an axis to the arrow keys.
    actions.setBindings({ axes: { moveX: { stick: 'lx', negativeKeys: ['ArrowLeft'], positiveKeys: ['ArrowRight'] } } });
    actions.setKeyDown('ArrowLeft', true);
    actions.update(s, 80);
    expect(actions.axis('moveX')).toBe(-1);

    const saved = JSON.parse(JSON.stringify(actions.getBindings()));
    expect(saved.actions.jump).toEqual(['east', 'Space']);
    expect(spec.actions.jump).toEqual(['south', 'Space']); // the caller's spec is untouched

    const restored = createActionTracker({ ...spec, attachWindowListeners: false });
    restored.setBindings({ ...saved, actions: { ...saved.actions, removedInNewVersion: ['KeyX'] } });
    expect(restored.getBindings()).toEqual(saved);
  });
});

describe('ActionTracker ignoreHeldOnStart and helpers', () => {
  it('does not fire an action whose button is still held from the menu', () => {
    const s = pad();
    s.buttons.cross = true; // South still held from pressing "Start game"
    const game = createActionTracker({ actions: { jump: ['south'], fire: ['r2'] }, ignoreHeldOnStart: true, attachWindowListeners: false });
    game.update(s, 0);
    expect(game.justPressed('jump')).toBe(false);
    s.r2 = 1; // not held at start: works at once
    game.update(s, 16);
    expect(game.justPressed('fire')).toBe(true);
    s.buttons.cross = false;
    game.update(s, 32);
    s.buttons.cross = true;
    game.update(s, 48);
    expect(game.justPressed('jump')).toBe(true);

    const plain = createActionTracker({ actions: { jump: ['south'] }, attachWindowListeners: false });
    plain.update(s, 0);
    expect(plain.justPressed('jump')).toBe(true); // default unchanged
  });

  it('tells controller bindings from keyboard and mouse bindings', () => {
    for (const b of ['south', 'cross', 'l1', 'l2', 'r2', 'lx-', 'ry+', 'up', 'start', 'touchpadClick', 'mute', 'fnL', 'fnR', 'paddleL', 'paddleR']) {
      expect(isControllerBinding(b)).toBe(true);
    }
    for (const b of ['Space', 'KeyW', 'ArrowUp', 'MouseLeft', 'Escape']) {
      expect(isControllerBinding(b)).toBe(false);
    }
  });

  it('supports DualSense Mute and DualSense Edge Fn/Paddle buttons in action maps and lastPressed()', () => {
    const actions = createActionTracker({
      actions: {
        sprint: ['paddleL'],
        crouch: ['paddleR'],
        mute: ['mute'],
      },
      attachWindowListeners: false,
    });
    const s = pad();
    actions.update(s, 0);

    s.buttons.paddleL = true;
    actions.update(s, 16);
    expect(actions.justPressed('sprint')).toBe(true);
    expect(actions.lastPressed()).toBe('paddleL');

    s.buttons.paddleL = false;
    s.buttons.fnR = true;
    actions.update(s, 32);
    expect(actions.lastPressed()).toBe('fnR');
  });

  it('labels analog trigger bindings', () => {
    expect(getButtonLabel('r2', 'xbox')).toBe('RT');
    expect(getButtonLabel('l2', 'sony')).toBe('L2');
    expect(getButtonLabel('r2', 'nintendo')).toBe('ZR');
  });

  it('ignores keystrokes and pointer clicks originating in editable form fields and clears held state via clearHeld()', () => {
    const listeners = new Map<string, Set<EventListener>>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const fakeWindow = {
      addEventListener(type: string, fn: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        listeners.get(type)?.delete(fn);
      },
    };
    (globalThis as { window?: unknown }).window = fakeWindow;

    try {
      const actions = createActionTracker({
        actions: { jump: ['Space', 'KeyW'], click: ['MouseLeft'] },
        axes: { moveX: { positiveKeys: ['KeyD'], negativeKeys: ['KeyA'] } },
      });
      const emit = (type: string, ev: Record<string, unknown>) => {
        for (const fn of listeners.get(type) ?? []) fn(ev as unknown as Event);
      };
      const empty = createEmptyInput();
      let prevented = false;

      // Keystrokes inside <input>, <textarea>, <select>, or contentEditable must not fire actions or axes
      for (const target of [
        { tagName: 'INPUT' },
        { tagName: 'TEXTAREA' },
        { tagName: 'SELECT' },
        { tagName: 'DIV', isContentEditable: true },
      ]) {
        prevented = false;
        emit('keydown', {
          code: 'Space',
          target,
          preventDefault: () => {
            prevented = true;
          },
        });
        emit('keydown', { code: 'KeyD', target, preventDefault: () => {} });
        emit('pointerdown', { button: 0, target });
        actions.update(empty, 16);
        expect(prevented).toBe(false);
        expect(actions.isPressed('jump')).toBe(false);
        expect(actions.justPressed('jump')).toBe(false);
        expect(actions.isPressed('click')).toBe(false);
        expect(actions.axis('moveX')).toBe(0);
      }

      // Normal canvas/document keys still work and clearHeld() releases stuck keys when keyup is intercepted
      emit('keydown', { code: 'KeyW', target: { tagName: 'CANVAS' }, preventDefault: () => {} });
      emit('keydown', { code: 'KeyD', target: { tagName: 'CANVAS' }, preventDefault: () => {} });
      emit('pointerdown', { button: 0, target: { tagName: 'CANVAS' } });
      actions.update(empty, 32);
      expect(actions.isPressed('jump')).toBe(true);
      expect(actions.isPressed('click')).toBe(true);
      expect(actions.axis('moveX')).toBe(1);

      actions.clearHeld();
      expect(actions.isPressed('jump')).toBe(false);
      expect(actions.isPressed('click')).toBe(false);
      expect(actions.axis('moveX')).toBe(0);
      actions.update(empty, 48);
      expect(actions.isPressed('jump')).toBe(false);
      expect(actions.justPressed('jump')).toBe(false);
      expect(actions.axis('moveX')).toBe(0);

      // Shadow DOM editable target (retargeted via composedPath()[0]) must also be ignored
      emit('keydown', {
        code: 'Space',
        target: { tagName: 'MY-MODAL' },
        composedPath: () => [{ tagName: 'INPUT' }, { tagName: 'MY-MODAL' }],
        preventDefault: () => {},
      });
      actions.update(empty, 64);
      expect(actions.isPressed('jump')).toBe(false);

      // Holding a physical gamepad button across clearHeld() / window.blur must NOT re-fire justPressed/repeated
      const padActions = createActionTracker({
        actions: { jump: ['south'], fire: ['r2'] },
        attachWindowListeners: true,
      });
      const s = pad();
      s.buttons.cross = true;
      padActions.update(s, 100);
      expect(padActions.justPressed('jump')).toBe(true);
      expect(padActions.lastPressed()).toBe('south');

      emit('blur', {});
      padActions.update(s, 120);
      expect(padActions.isPressed('jump')).toBe(false);
      expect(padActions.justPressed('jump')).toBe(false);
      expect(padActions.repeated('jump')).toBe(false);
      expect(padActions.lastPressed()).toBeNull();

      // A separate unheld button (r2) pressed right after clearHeld() still works immediately
      s.r2 = 1;
      padActions.update(s, 140);
      expect(padActions.justPressed('fire')).toBe(true);
      expect(padActions.justPressed('jump')).toBe(false);

      // Releasing and pressing south fresh restores normal edges & lastPressed()
      s.buttons.cross = false;
      s.r2 = 0;
      padActions.update(s, 160);
      s.buttons.cross = true;
      padActions.update(s, 180);
      expect(padActions.justPressed('jump')).toBe(true);
      expect(padActions.lastPressed()).toBe('south');

      padActions.dispose();
      actions.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('[SDK-6] handles pointercancel/contextmenu/visibilitychange, preserves interactive button/summary Space/Enter, scopes clearHeld() to active controller actions, and resets state on dispose()', () => {
    const winListeners = new Map<string, Set<EventListener>>();
    const docListeners = new Map<string, Set<EventListener>>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevDocument = (globalThis as { document?: unknown }).document;
    const fakeDoc = {
      hidden: false,
      addEventListener(type: string, fn: EventListener) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        docListeners.get(type)?.delete(fn);
      },
    };
    const fakeWindow = {
      addEventListener(type: string, fn: EventListener) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        winListeners.get(type)?.delete(fn);
      },
    };
    (globalThis as { window?: unknown }).window = fakeWindow;
    (globalThis as { document?: unknown }).document = fakeDoc;

    try {
      const actions = createActionTracker({
        actions: {
          jump: ['south', 'Space', 'Enter'],
          pause: ['start', 'Escape'],
          boost: ['r1'],
          aim: ['MouseRight'],
          fire: ['MouseLeft'],
        },
        axes: { moveX: { positiveKeys: ['KeyD'], negativeKeys: ['KeyA'] } },
      });
      const emitWin = (type: string, ev: Record<string, unknown>) => {
        for (const fn of winListeners.get(type) ?? []) fn(ev as unknown as Event);
      };
      const emitDoc = (type: string, ev: Record<string, unknown>) => {
        for (const fn of docListeners.get(type) ?? []) fn(ev as unknown as Event);
      };
      const empty = createEmptyInput();

      // 1. pointercancel clears mouseDown (even with button: -1), contextmenu clears MouseRight,
      //    and canvas pointerdown with defaultPrevented: true is still tracked.
      emitWin('pointerdown', { button: 0, defaultPrevented: true, target: { tagName: 'CANVAS' } });
      emitWin('pointerdown', { button: 2, target: { tagName: 'CANVAS' } });
      actions.update(empty, 16);
      expect(actions.isPressed('fire')).toBe(true);
      expect(actions.isPressed('aim')).toBe(true);

      emitWin('contextmenu', {});
      actions.update(empty, 32);
      expect(actions.isPressed('aim')).toBe(false);
      expect(actions.isPressed('fire')).toBe(true);

      emitWin('pointercancel', { button: -1 });
      actions.update(empty, 48);
      expect(actions.isPressed('fire')).toBe(false);

      // 2. document visibilitychange (hidden: true) clears held keyboard/mouse inputs
      emitWin('keydown', { code: 'KeyD', target: { tagName: 'CANVAS' }, preventDefault: () => {} });
      actions.update(empty, 64);
      expect(actions.axis('moveX')).toBe(1);
      fakeDoc.hidden = true;
      emitDoc('visibilitychange', {});
      expect(actions.axis('moveX')).toBe(0);
      actions.update(empty, 80);
      expect(actions.axis('moveX')).toBe(0);
      fakeDoc.hidden = false;

      // 3. Game/document-level preventDefault() on Escape MUST still be tracked by ActionTracker
      emitWin('keydown', {
        code: 'Escape',
        defaultPrevented: true,
        target: { tagName: 'BODY' },
        preventDefault: () => {},
      });
      actions.update(empty, 88);
      expect(actions.justPressed('pause')).toBe(true);
      emitWin('keyup', { code: 'Escape' });
      actions.update(empty, 92);
      expect(actions.isPressed('pause')).toBe(false);

      // 4. Interactive UI controls pass through Space/Enter/Tab, and menu/tab/expanded controls pass through Escape/Arrow/Home/End
      let prevented = false;
      const mkRole = (role: string, expanded = false) => ({
        tagName: 'DIV',
        getAttribute: (n: string) => (n === 'role' ? role : n === 'aria-expanded' && expanded ? 'true' : null),
      });
      for (const target of [
        { tagName: 'BUTTON' },
        { tagName: 'SUMMARY' },
        { tagName: 'A' },
        mkRole('button'),
        mkRole('menuitem'),
        mkRole('menuitemradio'),
        mkRole('menuitemcheckbox'),
        mkRole('tab'),
        mkRole('option'),
        mkRole('listbox'),
      ]) {
        emitWin('keydown', {
          code: 'Space',
          target,
          preventDefault: () => {
            prevented = true;
          },
        });
        emitWin('keydown', {
          code: 'Enter',
          target,
          preventDefault: () => {
            prevented = true;
          },
        });
      }
      // Escape on an expanded button trigger or inside menu/tab/listbox is ignored so UI dropdowns close cleanly
      for (const target of [
        { tagName: 'BUTTON', getAttribute: (n: string) => (n === 'aria-expanded' ? 'true' : null) },
        mkRole('menuitem'),
        mkRole('tab'),
        mkRole('listbox'),
      ]) {
        emitWin('keydown', {
          code: 'Escape',
          target,
          preventDefault: () => {
            prevented = true;
          },
        });
      }
      actions.update(empty, 96);
      expect(prevented).toBe(false);
      expect(actions.isPressed('jump')).toBe(false);
      expect(actions.isPressed('pause')).toBe(false);

      // 4. clearHeld() suppresses ONLY actions whose own controller binding was held, not unrelated keyboard-held actions
      const s = pad();
      s.buttons.r1 = true; // boost is held on controller; jump is held ONLY via Space on keyboard
      emitWin('keydown', { code: 'Space', target: { tagName: 'CANVAS' }, preventDefault: () => {} });
      actions.update(s, 112);
      expect(actions.isPressed('boost')).toBe(true);
      expect(actions.isPressed('jump')).toBe(true);

      actions.clearHeld();
      // On resume, r1 is still held (boost stays suppressed), while fresh Space or south fires jump immediately!
      s.buttons.cross = true;
      actions.update(s, 128);
      expect(actions.isPressed('boost')).toBe(false);
      expect(actions.justPressed('jump')).toBe(true);

      // 5. dispose() resets states & axisValues and removes all window/document listeners
      emitWin('keydown', { code: 'KeyD', target: { tagName: 'CANVAS' }, preventDefault: () => {} });
      actions.update(s, 144);
      expect(actions.isPressed('jump')).toBe(true);
      expect(actions.axis('moveX')).toBe(1);

      actions.dispose();
      expect(actions.isPressed('jump')).toBe(false);
      expect(actions.action('jump').value).toBe(0);
      expect(actions.axis('moveX')).toBe(0);
      for (const set of winListeners.values()) expect(set.size).toBe(0);
      for (const set of docListeners.values()) expect(set.size).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  });
});
