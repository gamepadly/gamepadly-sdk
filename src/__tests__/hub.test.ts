import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DualSenseControllerManager,
  createActionTracker,
  createEmptyInput,
  createGamepadly,
  type HapticAudioSink,
} from '../index.js';

function makeMockGamepad(index: number, id: string, opts: { axes?: number[]; cross?: boolean; triggerRumble?: boolean } = {}) {
  const playEffect = vi.fn(async () => 'complete');
  const reset = vi.fn(async () => 'complete');
  return {
    index,
    id,
    connected: true,
    axes: opts.axes ?? [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, (_, i) => ({
      pressed: i === 0 ? Boolean(opts.cross) : false,
      touched: false,
      value: i === 0 && opts.cross ? 1 : 0,
    })),
    vibrationActuator: {
      effects: opts.triggerRumble ? ['dual-rumble', 'trigger-rumble'] : ['dual-rumble'],
      playEffect,
      reset,
    },
  };
}

describe('createActionTracker', () => {
  it('computes justPressed, heldMs, justReleased and fuses gamepad + keyboard axes', () => {
    const tracker = createActionTracker({
      attachWindowListeners: false,
      actions: {
        fire: ['r2', 'Space'],
        jump: ['cross'],
      },
      axes: {
        moveX: { stick: 'lx', negativeKeys: ['KeyA'], positiveKeys: ['KeyD'], deadzone: 0.1 },
      },
    });

    const input = createEmptyInput();
    input.connected = true;

    // Frame 1: idle
    tracker.update(input, 100);
    expect(tracker.justPressed('fire')).toBe(false);
    expect(tracker.axis('moveX')).toBe(0);

    // Frame 2: R2 pulled -> rising edge
    input.r2 = 0.8;
    input.lx = 0.55;
    tracker.update(input, 116);
    expect(tracker.justPressed('fire')).toBe(true);
    expect(tracker.isPressed('fire')).toBe(true);
    expect(tracker.action('fire').value).toBeCloseTo(0.8, 5);
    expect(tracker.axis('moveX')).toBeCloseTo(0.5, 5);

    // Frame 3: still held -> heldMs advances, justPressed false
    tracker.update(input, 216);
    expect(tracker.justPressed('fire')).toBe(false);
    expect(tracker.action('fire').heldMs).toBe(100);

    // Frame 4: released -> justReleased true; keyboard overrides stick when stronger
    input.r2 = 0;
    input.lx = 0;
    tracker.setKeyDown('KeyA', true);
    tracker.update(input, 232);
    expect(tracker.justReleased('fire')).toBe(true);
    expect(tracker.isPressed('fire')).toBe(false);
    expect(tracker.axis('moveX')).toBe(-1);

    tracker.dispose();
  });

  it('ignores synthesized keyboard_mouse fallback states and latches rapid press+release between ticks', () => {
    const tracker = createActionTracker({
      attachWindowListeners: false,
      actions: {
        prevPreset: ['l1', 'left'],
        fire: ['r2', 'Space'],
      },
      axes: {
        moveX: { stick: 'lx', negativeKeys: ['KeyA'], positiveKeys: ['KeyD'] },
      },
    });

    const synthInput = createEmptyInput();
    synthInput.source = 'keyboard_mouse';
    synthInput.buttons.l1 = true;
    synthInput.buttons.left = true;
    synthInput.r2 = 1;
    synthInput.lx = 1;

    // Synthesized keyboard_mouse fields must NOT leak into controller bindings
    tracker.update(synthInput, 100);
    expect(tracker.isPressed('prevPreset')).toBe(false);
    expect(tracker.isPressed('fire')).toBe(false);
    expect(tracker.axis('moveX')).toBe(0);

    // Rapid tap (down + up before next update) must still latch a rising edge!
    tracker.setKeyDown('Space', true);
    tracker.setKeyDown('Space', false);
    tracker.update(synthInput, 116);
    expect(tracker.justPressed('fire')).toBe(true);
    expect(tracker.isPressed('fire')).toBe(true);

    // Subsequent tick sees the release cleanly
    tracker.update(synthInput, 132);
    expect(tracker.justPressed('fire')).toBe(false);
    expect(tracker.justReleased('fire')).toBe(true);
    expect(tracker.isPressed('fire')).toBe(false);

    tracker.dispose();
  });
});

describe('createGamepadly (multi-player P1/P2, haptics routing, capabilities change & dispose)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('polls P1 and P2 independently and routes Xbox Impulse Triggers per slot', () => {
    const p1Pad = makeMockGamepad(0, 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', {
      axes: [0.75, 0, 0, 0],
      cross: true,
      triggerRumble: true,
    });
    const p2Pad = makeMockGamepad(1, 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', {
      axes: [-0.5, 0, 0, 0],
      cross: false,
      triggerRumble: true,
    });

    vi.stubGlobal('navigator', {
      getGamepads: () => [p1Pad, p2Pad],
    });

    const hub = createGamepadly({ capabilityPollMs: 0, autoHotplug: false, autoEmergencyReset: false });
    expect(hub.getSlots()).toHaveLength(2);

    const p1 = hub.player(0);
    const p2 = hub.player(1);

    expect(p1.input.getState().lx).toBeCloseTo(0.75);
    expect(p1.input.getState().buttons.cross).toBe(true);
    expect(p2.input.getState().lx).toBeCloseTo(-0.5);
    expect(p2.input.getState().buttons.cross).toBe(false);

    // Firing haptics on P2 targets ONLY P2's Xbox trigger-rumble actuator and reports 'impulse_triggers'
    const tier = p2.haptics.playPreset('recoil', { pan: 1 });
    expect(tier).toBe('impulse_triggers');
    expect(p1Pad.vibrationActuator.playEffect).not.toHaveBeenCalled();
    expect(p2Pad.vibrationActuator.playEffect).toHaveBeenCalledWith(
      'trigger-rumble',
      expect.objectContaining({ leftTrigger: 0 })
    );

    // dispose() resets actuators across all pads
    hub.dispose();
    expect(p1Pad.vibrationActuator.reset).toHaveBeenCalled();
    expect(p2Pad.vibrationActuator.reset).toHaveBeenCalled();
  });

  it('routes pulse & sweep to 4ch audio sink when active and fires onCapabilitiesChange', () => {
    const p1Pad = makeMockGamepad(0, 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
    vi.stubGlobal('navigator', { getGamepads: () => [p1Pad] });

    const hub = createGamepadly({ capabilityPollMs: 0, autoHotplug: false, autoEmergencyReset: false });
    const events: string[] = [];
    hub.onCapabilitiesChange((e) => events.push(`${e.active.tier}:${e.active.has4ChHaptics}`));

    const stopContinuous = vi.fn();
    const audioMock: HapticAudioSink = {
      dsMode: 'companion',
      dsMaxChannelCount: 4,
      playHapticPulse: vi.fn(),
      playHapticSweep: vi.fn(),
      createContinuous: vi.fn(() => ({ update: vi.fn(), stop: stopContinuous })),
      playComboPreset: vi.fn(),
      playPcTone: vi.fn(),
      playPcNoiseBurst: vi.fn(),
      playControllerSpeakerTone: vi.fn(),
    };

    hub.attachAudio(audioMock);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain(':true');

    const pulseTier = hub.active.haptics.pulse({ pan: -0.5, freqHz: 110, durationMs: 50, intensity: 0.7 });
    const sweepTier = hub.active.haptics.sweep({ fromPan: -1, toPan: 1, fromHz: 80, toHz: 240, durationMs: 120, intensity: 0.6 });
    expect(pulseTier).toBe('4ch_vcm');
    expect(sweepTier).toBe('4ch_vcm');
    hub.active.haptics.createContinuous('ice');

    expect(audioMock.playHapticPulse).toHaveBeenCalledTimes(1);
    expect(audioMock.playHapticSweep).toHaveBeenCalledTimes(1);

    hub.dispose();
    expect(stopContinuous).toHaveBeenCalledTimes(1);
  });

  it('routes haptics to Switch Pro WebHID dual-band HD Rumble with stereo pan preservation', async () => {
    const sent: Array<{ reportId: number; data: Uint8Array }> = [];
    const switchDevice = {
      opened: false,
      vendorId: 0x057e,
      productId: 0x2009,
      productName: 'Pro Controller',
      collections: [],
      open: vi.fn(async () => {
        switchDevice.opened = true;
      }),
      close: vi.fn(async () => {
        switchDevice.opened = false;
      }),
      sendReport: vi.fn(async (reportId: number, data: BufferSource) => {
        const view = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        sent.push({ reportId, data: view.slice() });
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [switchDevice]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const mgr = new DualSenseControllerManager();
    const hub = createGamepadly({ hid: mgr, capabilityPollMs: 0, autoHotplug: false, autoEmergencyReset: false });
    await hub.reconnectAuthorized();

    expect(hub.active.getCapabilities().hasHdRumble).toBe(true);
    sent.length = 0;

    // Hard right pan (+1): left LRA should be neutral [0x00, 0x01, 0x40, 0x40], right LRA active
    const hdTier = hub.active.haptics.pulse({ pan: 1, freqHz: 240, durationMs: 60, intensity: 0.8 });
    expect(hdTier).toBe('hd_rumble');
    expect(sent.length).toBeGreaterThanOrEqual(1);
    const rumblePacket = sent.find((p) => p.reportId === 0x10)!;
    expect([...rumblePacket.data.slice(1, 5)]).toEqual([0x00, 0x01, 0x40, 0x40]);
    expect([...rumblePacket.data.slice(5, 9)]).not.toEqual([0x00, 0x01, 0x40, 0x40]);

    // dispose() sends neutral silence packet
    sent.length = 0;
    hub.dispose();
    const stopPacket = sent.find((p) => p.reportId === 0x10)!;
    expect([...stopPacket.data.slice(1, 9)]).toEqual([0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40]);
  });

  it('restores the latest steady lightbar color after flash() instead of a stale pre-flash color', () => {
    vi.useFakeTimers();
    const mgr = new DualSenseControllerManager();
    const setLightbarSpy = vi.spyOn(mgr, 'setLightbar').mockResolvedValue(true);
    const hub = createGamepadly({ hid: mgr, capabilityPollMs: 0, autoHotplug: false, autoEmergencyReset: false });

    hub.active.lightbar.setColor(48, 209, 88); // green before flash
    hub.active.lightbar.flash(255, 69, 58, 200); // red flash
    hub.active.lightbar.setColor(10, 132, 255); // steady target changed to blue during flash

    vi.advanceTimersByTime(220);
    const lastCall = setLightbarSpy.mock.calls[setLightbarSpy.mock.calls.length - 1];
    expect(lastCall?.slice(0, 3)).toEqual([10, 132, 255]);

    hub.dispose();
    vi.useRealTimers();
  });
  it('silences audio on pagehide and can tear down the 4ch output', () => {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    });

    const mgr = new DualSenseControllerManager();
    const resetSpy = vi.spyOn(mgr, 'emergencyReset');
    const hub = createGamepadly({ hid: mgr, capabilityPollMs: 0, autoHotplug: false, teardownAudioOnExit: true });
    const audioMock: HapticAudioSink = {
      dsMode: 'none',
      dsMaxChannelCount: 2,
      playHapticPulse: vi.fn(),
      playHapticSweep: vi.fn(),
      createContinuous: vi.fn(() => ({ update: vi.fn(), stop: vi.fn() })),
      playComboPreset: vi.fn(),
      playPcTone: vi.fn(),
      playPcNoiseBurst: vi.fn(),
      playControllerSpeakerTone: vi.fn(),
      stopAllContinuous: vi.fn(),
      teardownDsOutput: vi.fn(async () => {}),
    };
    hub.attachAudio(audioMock);

    listeners.get('pagehide')!();
    expect(resetSpy).toHaveBeenCalled();
    expect(audioMock.stopAllContinuous).toHaveBeenCalledTimes(1);
    expect(audioMock.teardownDsOutput).toHaveBeenCalledTimes(1);

    hub.dispose();
    expect(listeners.has('pagehide')).toBe(false);
  });

  it('disconnectWebHID({ forget: true }) closes and forgets the WebHID device', async () => {
    const device = {
      opened: false,
      vendorId: 0x057e,
      productId: 0x2009,
      productName: 'Pro Controller',
      collections: [],
      open: vi.fn(async () => {
        device.opened = true;
      }),
      close: vi.fn(async () => {
        device.opened = false;
      }),
      forget: vi.fn(async () => {}),
      sendReport: vi.fn(async () => {}),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('navigator', {
      hid: {
        getDevices: vi.fn(async () => [device]),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const hub = createGamepadly({ capabilityPollMs: 0, autoHotplug: false, autoEmergencyReset: false });
    await hub.reconnectAuthorized();
    expect(hub.getSlots()).toHaveLength(1);

    await hub.disconnectWebHID(undefined, { forget: true });
    expect(device.close).toHaveBeenCalled();
    expect(device.forget).toHaveBeenCalledTimes(1);
    expect(hub.getSlots()).toHaveLength(0);
    hub.dispose();
  });
});
