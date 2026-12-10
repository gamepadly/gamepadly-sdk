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
});
