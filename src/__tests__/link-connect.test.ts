import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ThreeLayerAudioEngine,
  connectDualSenseViaBrowser,
  connectDualSenseViaCompanion,
} from '../link/index.js';

const BIND = { ok: true } as unknown as Awaited<ReturnType<ThreeLayerAudioEngine['connectDualSenseCompanion']>>;

function fakeEngine(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    initPcOutput: vi.fn(async () => ({})),
    probeCompanion: vi.fn(async () => ({ online: true, version: '1.0.0' })),
    listCompanionDevices: vi.fn(async () => [
      { id: 'spk', name: 'Speakers', channels: 2, isDualSense: false },
      { id: 'ds2', name: 'DualSense (2ch)', channels: 2, isDualSense: true },
      { id: 'ds4', name: 'DualSense', channels: 4, isDualSense: true },
    ]),
    connectDualSenseCompanion: vi.fn(async () => BIND),
    unlockBrowserDeviceLabels: vi.fn(async () => true),
    listBrowserOutputDevices: vi.fn(async () => [
      { deviceId: 'default', label: 'Default - DualSense', isLikelyDualSense: true },
      { deviceId: 'abc', label: 'DualSense Wireless Controller', isLikelyDualSense: true },
    ]),
    connectDualSenseBrowserSink: vi.fn(async () => BIND),
    ...overrides,
  } as unknown as ThreeLayerAudioEngine;
}

describe('@gamepadly/sdk/link connect helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('binds the 4-channel DualSense endpoint through Link', async () => {
    const audio = fakeEngine();
    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false });
    expect(res.ok).toBe(true);
    expect(audio.connectDualSenseCompanion).toHaveBeenCalledWith('ds4', 'DualSense');
    expect(res.devices).toHaveLength(3);
  });

  it('reports link_not_running without launching when autoLaunch is off', async () => {
    const audio = fakeEngine({ probeCompanion: vi.fn(async () => ({ online: false })) });
    const onLaunchingChange = vi.fn();
    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false, onLaunchingChange });
    expect(res).toMatchObject({ ok: false, error: 'link_not_running' });
    expect(onLaunchingChange).not.toHaveBeenCalled();
    expect(audio.connectDualSenseCompanion).not.toHaveBeenCalled();
  });

  it('never throws: engine errors become error "failed"', async () => {
    const audio = fakeEngine({
      connectDualSenseCompanion: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    const res = await connectDualSenseViaCompanion(audio, { autoLaunch: false });
    expect(res).toMatchObject({ ok: false, error: 'failed', message: 'boom' });
  });

  it('browser sink: skips the "default" alias and picks the real DualSense output', async () => {
    vi.spyOn(ThreeLayerAudioEngine, 'checkBrowserCapabilities').mockReturnValue({
      hasWebAudio: true,
      hasSetSinkId: true,
      hasAudioWorklet: true,
      isSecureContext: true,
    });
    const audio = fakeEngine();
    const res = await connectDualSenseViaBrowser(audio);
    expect(res.ok).toBe(true);
    expect(audio.connectDualSenseBrowserSink).toHaveBeenCalledWith('abc', 'DualSense Wireless Controller');
  });

  it('browser sink: reports no_set_sink_id and dualsense_audio_not_found', async () => {
    const caps = vi.spyOn(ThreeLayerAudioEngine, 'checkBrowserCapabilities');
    caps.mockReturnValue({ hasWebAudio: true, hasSetSinkId: false, hasAudioWorklet: true, isSecureContext: true });
    expect(await connectDualSenseViaBrowser(fakeEngine())).toEqual({ ok: false, error: 'no_set_sink_id' });

    caps.mockReturnValue({ hasWebAudio: true, hasSetSinkId: true, hasAudioWorklet: true, isSecureContext: true });
    const audio = fakeEngine({ listBrowserOutputDevices: vi.fn(async () => []) });
    expect(await connectDualSenseViaBrowser(audio)).toEqual({ ok: false, error: 'dualsense_audio_not_found' });
  });
});
