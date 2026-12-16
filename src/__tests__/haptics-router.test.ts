import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DualSenseControllerManager,
  createGamepadly,
  routeHapticPulse,
  routeHapticSweep,
  routeTactilePreset,
  type HapticAudioSink,
} from '../index.js';
import { createGameHost } from '../game/index.js';
import {
  resetMobileVibrateState,
  stopMobileVibrate,
  triggerMobileUiTick,
} from '../haptics/mobileVibrate.js';

type Avail = 'ready' | 'unsupported';

function fakeHid(caps: { hd?: Avail; impulse?: Avail; dual?: Avail; connectedCount?: number }) {
  const hid = {
    getCapabilityMatrixForSlot: vi.fn(() => ({
      hd_rumble: { inherent: true, availability: caps.hd ?? 'unsupported' },
      impulse_triggers: { inherent: true, availability: caps.impulse ?? 'unsupported' },
      dual_motor_rumble: { inherent: true, availability: caps.dual ?? 'unsupported' },
    })),
    getConnectedControllers: vi.fn(() =>
      Array.from({ length: caps.connectedCount ?? 0 }, (_, idx) => ({ id: `pad-${idx}` }))
    ),
    playSwitchHdRumble: vi.fn(async () => undefined),
    playTriggerRumble: vi.fn(async () => undefined),
    triggerGamepadRumbleFallback: vi.fn(),
  };
  return hid as unknown as typeof hid & DualSenseControllerManager;
}

function fakeAudio(channels: number) {
  return {
    dsMode: channels >= 4 ? 'companion' : 'none',
    dsMaxChannelCount: channels,
    playHapticPulse: vi.fn(),
    playHapticSweep: vi.fn(),
  } as unknown as HapticAudioSink & { playHapticPulse: ReturnType<typeof vi.fn> };
}

const pulse = { pan: -0.5, freqHz: 180, intensity: 0.8, durationMs: 120 };

describe('haptic routing fallback chain', () => {
  afterEach(() => {
    resetMobileVibrateState();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('prefers 4ch voice coils when a 4-channel DualSense stream is bound', () => {
    const hid = fakeHid({ hd: 'ready', impulse: 'ready', dual: 'ready' });
    const audio = fakeAudio(4);
    expect(routeHapticPulse({ hid, audio }, pulse)).toBe('4ch_vcm');
    expect(audio.playHapticPulse).toHaveBeenCalledWith(pulse);
    expect(hid.playSwitchHdRumble).not.toHaveBeenCalled();
  });

  it('skips 4ch audio for non-primary slots and stereo-only devices', () => {
    const hid = fakeHid({ dual: 'ready' });
    expect(routeHapticPulse({ hid, audio: fakeAudio(4), allow4ChAudio: false }, pulse)).toBe('dual_rumble');
    expect(routeHapticPulse({ hid, audio: fakeAudio(2) }, pulse)).toBe('dual_rumble');
  });

  it('falls back hd_rumble -> impulse_triggers -> dual_rumble -> none', () => {
    const sw = fakeHid({ hd: 'ready', impulse: 'ready', dual: 'ready' });
    expect(routeHapticPulse({ hid: sw }, pulse)).toBe('hd_rumble');
    expect(sw.playSwitchHdRumble).toHaveBeenCalledTimes(1);

    const xbox = fakeHid({ impulse: 'ready', dual: 'ready' });
    expect(routeHapticPulse({ hid: xbox }, pulse)).toBe('impulse_triggers');
    // pan -0.5 favours the left trigger motor
    const [left, right] = xbox.playTriggerRumble.mock.calls[0] as unknown as [number, number];
    expect(left).toBeGreaterThan(right);

    const std = fakeHid({ dual: 'ready' });
    expect(routeHapticPulse({ hid: std }, pulse)).toBe('dual_rumble');
    expect(std.triggerGamepadRumbleFallback).toHaveBeenCalledTimes(1);

    const none = fakeHid({});
    expect(routeHapticPulse({ hid: none }, pulse)).toBe('none');
  });

  it('routes named presets through the same chain and rejects unknown presets', () => {
    expect(routeTactilePreset({ hid: fakeHid({ impulse: 'ready' }) }, 'recoil')).toBe('impulse_triggers');
    expect(routeTactilePreset({ hid: fakeHid({ dual: 'ready' }) }, 'heavy_impact')).toBe('dual_rumble');
    expect(routeTactilePreset({ hid: fakeHid({ dual: 'ready' }) }, 'nope' as never)).toBe('none');
  });

  it('routes pulses, sweeps, presets, and hub P1 rumble to navigator.vibrate() on active Android touch viewports with throttling, preemption, and safety guards', () => {
    vi.useFakeTimers();
    const vibrate = vi.fn(() => true);
    const stubMobileEnv = (opts: { coarse: boolean; hasBeenActive: boolean; maxTouchPoints?: number }) => {
      vi.stubGlobal('navigator', {
        vibrate,
        maxTouchPoints: opts.maxTouchPoints ?? (opts.coarse ? 5 : 0),
        userActivation: { hasBeenActive: opts.hasBeenActive },
      });
      vi.stubGlobal('window', {
        innerWidth: opts.coarse ? 390 : 1440,
        innerHeight: opts.coarse ? 844 : 900,
        matchMedia: (q: string) => ({
          matches: opts.coarse && (q === '(pointer: coarse)' || q === '(hover: none)' || q === '(any-pointer: coarse)'),
        }),
      });
    };

    const none = fakeHid({});

    // 1. Desktop mouse viewport (no coarse pointer) never calls navigator.vibrate
    stubMobileEnv({ coarse: false, hasBeenActive: true });
    expect(routeHapticPulse({ hid: none }, pulse)).toBe('none');
    expect(vibrate).not.toHaveBeenCalled();

    // 2. Cold mobile load before user interaction (hasBeenActive=false) avoids Chrome Intervention warning
    stubMobileEnv({ coarse: true, hasBeenActive: false });
    expect(routeHapticPulse({ hid: none }, pulse)).toBe('none');
    expect(vibrate).not.toHaveBeenCalled();

    // 3. Physical controller connected without rumble must NOT vibrate the phone
    stubMobileEnv({ coarse: true, hasBeenActive: true });
    expect(routeHapticPulse({ hid: fakeHid({ connectedCount: 1 }) }, pulse)).toBe('none');
    expect(vibrate).not.toHaveBeenCalled();

    // 4. Active Android touch viewport routes pulse, throttles rapid low-priority spam, allows stronger impact preemption
    expect(routeHapticPulse({ hid: none }, { freqHz: 110, intensity: 0.4, durationMs: 120 })).toBe('mobile_vibrate');
    expect(vibrate).toHaveBeenCalledTimes(1);
    const firstMs = vibrate.mock.calls[0]?.[0] as unknown as number;
    expect(firstMs).toBeGreaterThanOrEqual(20);
    expect(firstMs).toBeLessThanOrEqual(80);

    // Same-frame spam is throttled
    expect(routeHapticPulse({ hid: none }, { freqHz: 110, intensity: 0.45, durationMs: 120 })).toBe('none');
    expect(vibrate).toHaveBeenCalledTimes(1);

    // Significantly stronger impact after 24ms preempts cleanly
    vi.advanceTimersByTime(26);
    expect(routeHapticPulse({ hid: none }, { freqHz: 75, intensity: 0.95, durationMs: 160 })).toBe('mobile_vibrate');
    expect(vibrate).toHaveBeenCalledTimes(2);

    // Sweeps >= 140ms emit a 2-pulse tactile pattern
    vi.advanceTimersByTime(300);
    expect(
      routeHapticSweep({ hid: none }, { fromPan: -0.9, toPan: 0.9, fromHz: 65, toHz: 185, durationMs: 260, intensity: 0.9 })
    ).toBe('mobile_vibrate');
    const sweepPattern = vibrate.mock.calls[2]?.[0] as unknown as number[];
    expect(Array.isArray(sweepPattern)).toBe(true);
    expect(sweepPattern).toHaveLength(3);

    // Micro texture pulses (< 0.14) are skipped so idle grain never buzzes
    vi.advanceTimersByTime(300);
    expect(routeHapticPulse({ hid: none }, { freqHz: 90, intensity: 0.08, durationMs: 40 })).toBe('none');

    // stopMobileVibrate() cancels active vibration with navigator.vibrate(0)
    stopMobileVibrate();
    expect(vibrate).toHaveBeenLastCalledWith(0);

    // 5. Hub routes P1 (player(0)) rumble/preset to mobile_vibrate while P2 (player(1)) stays silent
    vibrate.mockClear();
    vi.advanceTimersByTime(100);
    const hid = new DualSenseControllerManager();
    const hub = createGamepadly({ hid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 });
    try {
      expect(hub.player(1).haptics.playPreset('recoil')).toBe('none');
      expect(vibrate).not.toHaveBeenCalled();

      expect(hub.player(0).haptics.playPreset('recoil')).toBe('mobile_vibrate');
      expect(vibrate).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(250);
      hub.player(0).haptics.rumble({ strong: 0.85, weak: 0.5, durationMs: 110 });
      expect(vibrate).toHaveBeenCalledTimes(2);

      hub.player(0).haptics.stop();
      expect(vibrate).toHaveBeenLastCalledWith(0);
    } finally {
      hub.dispose();
    }

    // 6. UI ticks never truncate active game haptics, while game impacts immediately preempt UI ticks
    vibrate.mockClear();
    vi.advanceTimersByTime(100);
    expect(triggerMobileUiTick(14)).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith(14);
    vi.advanceTimersByTime(5); // still inside 14ms UI tick
    expect(routeHapticPulse({ hid: none }, { freqHz: 95, intensity: 0.9, durationMs: 140 })).toBe('mobile_vibrate');
    expect(vibrate).toHaveBeenCalledTimes(2);
    // Mid-explosion (20ms in), pressing a virtual button must NOT cancel the active game vibration
    vi.advanceTimersByTime(20);
    expect(triggerMobileUiTick(14)).toBe(false);
    expect(vibrate).toHaveBeenCalledTimes(2);

    // 7. NaN / 0ms / browser-rejected navigator.vibrate fail safely
    vi.advanceTimersByTime(300);
    expect(routeHapticPulse({ hid: none }, { freqHz: 100, intensity: Number.NaN, durationMs: 80 })).toBe('none');
    expect(routeHapticPulse({ hid: none }, { freqHz: 100, intensity: 0.9, durationMs: 0 })).toBe('none');
    expect(vibrate).toHaveBeenCalledTimes(2);
    vibrate.mockReturnValueOnce(false);
    expect(routeHapticPulse({ hid: none }, { freqHz: 100, intensity: 0.9, durationMs: 80 })).toBe('none');

    // 8. createGameHost({ getPlayerSeats }) delegates seat 0 mobile fallback while keeping seat 1 silent
    vibrate.mockClear();
    vi.advanceTimersByTime(200);
    const hostHid = new DualSenseControllerManager();
    const gameHost = createGameHost({
      gameId: 'mobile-seat-test',
      locale: 'en',
      pauseWhenUnfocused: false,
      tabChannelName: false,
      getPlayerSeats: () => [null, null],
      hub: { hid: hostHid, autoHotplug: false, autoEmergencyReset: false, capabilityPollMs: 0 },
    });
    try {
      expect(gameHost.sdk.players.get(1).haptics.playPreset('recoil')).toBe('none');
      expect(vibrate).not.toHaveBeenCalled();
      expect(gameHost.sdk.players.get(0).haptics.playPreset('recoil')).toBe('mobile_vibrate');
      expect(vibrate).toHaveBeenCalledTimes(1);
    } finally {
      gameHost.dispose();
    }
  });
});
