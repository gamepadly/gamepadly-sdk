import { afterEach, describe, expect, it, vi } from 'vitest';
import { DualSenseControllerManager, attachControllerLifecycle } from '../index.js';

describe('attachControllerLifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reports gamepad events and poll ticks, resets on page exit and cleans up', () => {
    vi.useFakeTimers();
    const listeners = new Map<string, () => void>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    });
    vi.stubGlobal('navigator', { getGamepads: () => [] });

    const hid = new DualSenseControllerManager();
    const reset = vi.spyOn(hid, 'emergencyReset');
    const audio = { stopAllContinuous: vi.fn(), teardownDsOutput: vi.fn(async () => {}) };
    const onChange = vi.fn();
    const detach = attachControllerLifecycle(hid, { audio, pollMs: 100, onChange });

    listeners.get('gamepadconnected')!();
    expect(onChange).toHaveBeenLastCalledWith('gamepad');
    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenLastCalledWith('poll');

    listeners.get('pagehide')!();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(audio.stopAllContinuous).toHaveBeenCalledTimes(1);
    expect(audio.teardownDsOutput).not.toHaveBeenCalled(); // teardownAudioOnExit defaults to false

    detach();
    detach(); // idempotent
    expect(listeners.size).toBe(0);
    const calls = onChange.mock.calls.length;
    vi.advanceTimersByTime(500);
    expect(onChange.mock.calls.length).toBe(calls);
  });

  it('is a zero-timer SSR no-op when window is undefined', () => {
    vi.useFakeTimers();
    const hid = new DualSenseControllerManager();
    const onChange = vi.fn();
    const detach = attachControllerLifecycle(hid, { pollMs: 50, onChange });
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
    detach();
  });
});
