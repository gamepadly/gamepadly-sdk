import { describe, expect, it, vi } from 'vitest';
import {
  routeHapticPulse,
  routeTactilePreset,
  type DualSenseControllerManager,
  type HapticAudioSink,
} from '../index.js';

type Avail = 'ready' | 'unsupported';

function fakeHid(caps: { hd?: Avail; impulse?: Avail; dual?: Avail }) {
  const hid = {
    getCapabilityMatrixForSlot: vi.fn(() => ({
      hd_rumble: { inherent: true, availability: caps.hd ?? 'unsupported' },
      impulse_triggers: { inherent: true, availability: caps.impulse ?? 'unsupported' },
      dual_motor_rumble: { inherent: true, availability: caps.dual ?? 'unsupported' },
    })),
    playSwitchHdRumble: vi.fn(async () => undefined),
    playTriggerRumble: vi.fn(async () => undefined),
    triggerGamepadRumbleFallback: vi.fn(),
  };
  return hid as typeof hid & DualSenseControllerManager;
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
});
