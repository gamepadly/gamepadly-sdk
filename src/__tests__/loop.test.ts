import { describe, expect, it, vi } from 'vitest';
import { createDisposables, createGameLoop } from '../loop/index.js';

describe('createGameLoop', () => {
  it('runs deterministic fixedStep increments regardless of frame delta and respects pause()', () => {
    const updates: number[] = [];
    const renders: number[] = [];
    const loop = createGameLoop({
      fixedStep: 1 / 60,
      maxDelta: 0.1,
      autoPauseOnHidden: false,
      onUpdate: (dt) => updates.push(dt),
      onRender: (alpha) => renders.push(alpha),
    });

    loop.step(1000); // seed
    loop.step(1050); // +50ms = 3 steps of 16.666ms
    expect(updates).toHaveLength(3);
    expect(updates[0]).toBeCloseTo(1 / 60, 6);
    expect(renders).toHaveLength(2);

    loop.pause();
    loop.step(1150);
    expect(updates).toHaveLength(3);

    loop.resume();
    loop.step(1200); // reseeds lastNow
    loop.step(1220); // +20ms = 1 fixed step
    expect(updates).toHaveLength(4);

    loop.dispose();
  });

  it('skips updates while document.hidden is true when autoPauseOnHidden is enabled', () => {
    const docTarget = new EventTarget();
    const doc = {
      hidden: false,
      addEventListener: docTarget.addEventListener.bind(docTarget),
      removeEventListener: docTarget.removeEventListener.bind(docTarget),
    };
    vi.stubGlobal('document', doc);

    try {
      const updates: number[] = [];
      const renders: number[] = [];
      const loop = createGameLoop({
        maxDelta: 0.1,
        onUpdate: (dt) => updates.push(dt),
        onRender: (alpha) => renders.push(alpha),
      });

      loop.step(1000);
      loop.step(1020);
      expect(updates).toHaveLength(2);
      expect(renders).toHaveLength(2);

      // Hide tab: stepping must not advance simulation or render
      doc.hidden = true;
      docTarget.dispatchEvent(new Event('visibilitychange'));
      loop.step(1040);
      loop.step(5000);
      expect(updates).toHaveLength(2);
      expect(renders).toHaveLength(2);

      // Return to foreground: reseeds lastNow so no huge delta spike occurs
      doc.hidden = false;
      docTarget.dispatchEvent(new Event('visibilitychange'));
      loop.step(5020);
      expect(updates).toHaveLength(3);
      expect(updates[2]).toBe(0);

      loop.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('createDisposables', () => {
  it('detaches listeners, clears timers, and runs cleanups in reverse order once', () => {
    const order: string[] = [];
    const target = new EventTarget();
    const handler = vi.fn();

    const d = createDisposables();
    d.add(() => order.push('first'));
    d.on(target, 'ping', handler);
    d.add(() => order.push('second'));

    target.dispatchEvent(new Event('ping'));
    expect(handler).toHaveBeenCalledTimes(1);

    d.dispose();
    d.dispose(); // idempotent

    target.dispatchEvent(new Event('ping'));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['second', 'first']);
  });
});
