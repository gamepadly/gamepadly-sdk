/**
 * @gamepadly/sdk/link — Dual-Mode 3-Layer Audio & 4-Channel HD Haptics Engine
 *
 * Layer 1 (Output A -> pcCtx):    PC Main Speakers / Headphones (Wide Stereo Ambience & SFX)
 * Layer 2 (Output B -> Ch0/Ch1):  DualSense Built-in Mono Speaker (Mono-safe Ch0+Ch1 near-field SFX)
 * Layer 3 (Output B -> Ch2/Ch3):  DualSense Left & Right Voice-Coil Actuators (30Hz–350Hz VCM)
 *
 * Output B Transport Modes:
 *  - 'companion': Streams 4ch 48kHz Float32 PCM via AudioWorklet -> WebSocket -> Gamepadly Link (Windows WASAPI)
 *  - 'setsinkid': Zero-install browser-native AudioContext.setSinkId() 4ch discrete routing
 */

import type { AudioGraphEvent, AudioRoutingProvider, AudioRoutingSnapshot } from '../audio/routing.js';

export type { AudioGraphEvent, AudioRoutingSnapshot };

export const COMPANION_HTTP_BASE = 'http://127.0.0.1:5178';
export const COMPANION_WS_BASE = 'ws://127.0.0.1:5178';

export type DualSenseAudioMode = 'companion' | 'setsinkid' | 'none';
export type LoopbackPermissionState = 'local_exempt' | 'granted' | 'prompt' | 'denied' | 'unknown';
export type CompanionStreamState = 'idle' | 'connected' | 'reconnecting' | 'disconnected';

export interface WasapiEndpointInfo {
  id: string;
  name: string;
  channels: number;
  sampleRate: number;
  volumePercent: number;
  muted: boolean;
  isDefault: boolean;
  isDualSense: boolean;
}

export interface BrowserAudioDeviceInfo {
  deviceId: string;
  label: string;
  isLikelyDualSense: boolean;
}

export interface CompanionHealth {
  online: boolean;
  version?: string;
  protocolVersion?: number;
  platform?: string;
  originAuthorized?: boolean;
  syncSystemVolume?: boolean;
}

export type CompanionErrorCode =
  | 'user_denied'
  | 'consent_timeout'
  | 'consent_busy'
  | 'origin_not_allowed'
  | 'missing_client_header'
  | 'invalid_token'
  | 'dualsense_audio_not_found'
  | 'rate_limited'
  | 'failed';

export class CompanionRequestError extends Error {
  public readonly code: CompanionErrorCode;
  public readonly httpStatus?: number;
  public readonly retryAfterSec?: number;

  constructor(
    code: CompanionErrorCode,
    message: string,
    opts: { httpStatus?: number; retryAfterSec?: number } = {}
  ) {
    super(message);
    this.name = 'CompanionRequestError';
    this.code = code;
    this.httpStatus = opts.httpStatus;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

export interface DualSenseBindResult {
  mode: DualSenseAudioMode;
  sinkId: string;
  sinkLabel: string;
  sampleRate: number;
  maxChannelCount: number;
  activeChannelCount: number;
  isQuadraphonicReady: boolean;
  state: AudioContextState;
}

export interface ToneSpec {
  freqHz: number;
  endFreqHz?: number;
  durationMs: number;
  intensity?: number; // 0..1
  pan?: number;       // -1..1 (applies to PC stereo; controller speaker stays mono-safe)
  wave?: OscillatorType;
  delayMs?: number;
}

export interface HapticPulseSpec {
  pan?: number;       // -1 (Left VCM) .. +1 (Right VCM)
  freqHz: number;     // 25..360Hz ideal VCM band
  endFreqHz?: number;
  durationMs: number;
  intensity: number;  // 0..1
  wave?: OscillatorType;
  delayMs?: number;
}

export interface HapticSweepSpec {
  fromPan: number;
  toPan: number;
  fromHz: number;
  toHz: number;
  durationMs: number;
  intensity: number;
  wave?: OscillatorType;
}

export type ContinuousPreset = 'ice' | 'metal' | 'gravel' | 'grass' | 'water' | 'engine' | 'tension';

export interface ContinuousHapticHandle {
  update(params: { intensity?: number; speed?: number; pan?: number; freqScale?: number }): void;
  stop(): void;
}

export type ComboPresetId =
  | 'ratchet_tick'
  | 'lock_sweet_spot'
  | 'lock_unlock'
  | 'fish_bite'
  | 'fish_splash'
  | 'pistol'
  | 'shotgun'
  | 'bow_release'
  | 'thunder';

export interface SixChannelWaveforms {
  pcL: Float32Array | null;
  pcR: Float32Array | null;
  dsCh0: Float32Array | null;
  dsCh1: Float32Array | null;
  dsCh2: Float32Array | null;
  dsCh3: Float32Array | null;
}

export interface ThreeLayerAudioEngineOptions {
  /** Custom HTTP base URL for Gamepadly Link (defaults to `http://127.0.0.1:5178`). */
  httpBase?: string;
  /** Custom WebSocket base URL for Gamepadly Link (defaults to `ws://127.0.0.1:5178`). */
  wsBase?: string;
  /**
   * Optional URL to a self-hosted `haptic-worklet.js` module for strict CSP hosts that disallow `blob:`
   * AudioWorklet URLs. When omitted, the worklet is loaded automatically from an inline Blob URL.
   */
  workletUrl?: string;
}

export class ThreeLayerAudioEngine implements AudioRoutingProvider {
  private readonly httpBase: string;
  private readonly wsBase: string;
  private readonly workletUrl?: string;

  // Layer 1: PC Main Speakers / Headset
  public pcCtx: AudioContext | null = null;
  public pcSinkId = '';
  public pcSinkLabel = 'PC Default Speakers';
  private pcMasterGain: GainNode | null = null;
  private pcAnalysers: AnalyserNode[] = [];
  private pcNoiseBuffer: AudioBuffer | null = null;

  // Layer 2 & 3: DualSense 4-Channel Endpoint
  public dsMode: DualSenseAudioMode = 'none';
  public dsCtx: AudioContext | null = null;
  public dsSinkId = '';
  public dsSinkLabel = '';
  public dsMaxChannelCount = 2;
  public dsActiveChannelCount = 2;
  private dsWs: WebSocket | null = null;
  private dsWorklet: AudioWorkletNode | null = null;
  private dsMerger: ChannelMergerNode | null = null;
  private dsChGains: GainNode[] = []; // [0: SpkL, 1: SpkR, 2: VcmL, 3: VcmR]
  private dsAnalysers: AnalyserNode[] = [];
  private dsNoiseBuffer: AudioBuffer | null = null;

  // Master Gains
  public pcGainValue = 0.8;
  public dsSpeakerGainValue = 0.65;
  public dsHapticGainValue = 0.95;
  public audioMuted = false;
  private lastPcResumeAt = -Infinity;

  constructor(options: ThreeLayerAudioEngineOptions = {}) {
    this.httpBase = (options.httpBase || COMPANION_HTTP_BASE).replace(/\/+$/, '');
    this.wsBase = (options.wsBase || COMPANION_WS_BASE).replace(/\/+$/, '');
    this.workletUrl = options.workletUrl;
  }

  private syncIosAudioSession(mode: 'playback' | 'ambient'): void {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (!nav.audioSession) return;
    try {
      if (nav.audioSession.type !== mode) {
        nav.audioSession.type = mode;
      }
    } catch {
      // Ignore environments where audioSession.type is unsupported or read-only
    }
  }

  private primeContextSync(ctx: AudioContext): void {
    try {
      if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') return;
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore synthetic test stubs or closed contexts
    }
  }

  /**
   * Mutes or unmutes audible outputs (PC speakers & controller speaker) while keeping tactile VCM haptics active.
   */
  public setAudioMuted(muted: boolean): void {
    this.audioMuted = muted;
    this.syncIosAudioSession(muted ? 'ambient' : 'playback');
    if (this.pcMasterGain && this.pcCtx) {
      this.pcMasterGain.gain.setTargetAtTime(muted ? 0 : this.pcGainValue, this.pcCtx.currentTime, 0.015);
    }
    if (this.dsChGains.length >= 2 && this.dsCtx) {
      const spk = muted ? 0 : this.dsSpeakerGainValue;
      this.dsChGains[0].gain.setTargetAtTime(spk, this.dsCtx.currentTime, 0.015);
      this.dsChGains[1].gain.setTargetAtTime(spk, this.dsCtx.currentTime, 0.015);
    }
  }

  // Track active continuous handles, calibration timers & graph lifecycle subscribers
  private activeContinuous = new Set<ContinuousHapticHandle>();
  private calibrationTimers = new Set<ReturnType<typeof setTimeout>>();
  private calibrationSeq = 0;
  private audioGraphListeners = new Set<(event: AudioGraphEvent) => void>();

  private clearCalibrationTimers(): void {
    this.calibrationSeq++;
    for (const t of this.calibrationTimers) {
      clearTimeout(t);
    }
    this.calibrationTimers.clear();
  }

  public onAudioGraphChange(listener: (event: AudioGraphEvent) => void): () => void {
    this.audioGraphListeners.add(listener);
    return () => {
      this.audioGraphListeners.delete(listener);
    };
  }

  public getAudioRouting(): AudioRoutingSnapshot {
    return {
      pcCtx: this.pcCtx,
      pcMasterGain: this.pcMasterGain,
      dsCtx: this.dsCtx,
      dsChGains: this.dsChGains,
    };
  }

  private emitAudioGraph(event: AudioGraphEvent): void {
    for (const fn of this.audioGraphListeners) {
      try {
        fn(event);
      } catch {
        // ignore
      }
    }
  }

  // Companion WebSocket lifecycle & auto-reconnect
  private companionToken = '';
  private intentionalWsClose = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private streamStateListeners = new Set<(state: CompanionStreamState, message?: string) => void>();

  public onCompanionStreamState(fn: (state: CompanionStreamState, message?: string) => void): () => void {
    this.streamStateListeners.add(fn);
    return () => this.streamStateListeners.delete(fn);
  }

  private emitStreamState(state: CompanionStreamState, message?: string): void {
    for (const fn of this.streamStateListeners) {
      try {
        fn(state, message);
      } catch {
        // ignore
      }
    }
  }

  public static isLoopbackOrigin(): boolean {
    if (typeof window === 'undefined') return true;
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  }

  /**
   * Checks Chrome 142+/147+ Local Network Access (`loopback-network`) permission state.
   * Prevents unsolicited browser permission popups on initial page load for public HTTPS visitors!
   */
  public static async getLoopbackPermissionState(): Promise<LoopbackPermissionState> {
    if (ThreeLayerAudioEngine.isLoopbackOrigin()) return 'local_exempt';
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown';

    for (const permName of ['loopback-network', 'local-network-access']) {
      try {
        const res = await navigator.permissions.query({ name: permName as PermissionName });
        if (res.state === 'granted' || res.state === 'prompt' || res.state === 'denied') {
          return res.state;
        }
      } catch {
        // Permission name not recognized in this browser version; try next alias
      }
    }
    return 'unknown';
  }

  /**
   * Fetch wrapper targeting 127.0.0.1 with Chrome LNA `targetAddressSpace: 'loopback'`.
   */
  private async loopbackFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const lnaInit = { ...init, targetAddressSpace: 'loopback' } as RequestInit;
    try {
      return await fetch(url, lnaInit);
    } catch (err) {
      // Fallback cleanly if an older browser throws TypeError on targetAddressSpace
      if (err instanceof TypeError && !String(err.message).toLowerCase().includes('fetch')) {
        return fetch(url, init);
      }
      throw err;
    }
  }

  public static checkBrowserCapabilities() {
    if (typeof window === 'undefined') {
      return {
        hasWebAudio: false,
        hasSetSinkId: false,
        hasAudioWorklet: false,
        isSecureContext: true,
      };
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    return {
      hasWebAudio: Boolean(AudioCtx),
      hasSetSinkId: Boolean(AudioCtx && 'setSinkId' in AudioCtx.prototype),
      hasAudioWorklet: Boolean(AudioCtx && 'audioWorklet' in AudioCtx.prototype),
      isSecureContext: Boolean(window.isSecureContext),
    };
  }

  private static normalizeCompanionErrorCode(raw: unknown, httpStatus?: number): CompanionErrorCode {
    if (
      raw === 'user_denied' ||
      raw === 'consent_timeout' ||
      raw === 'consent_busy' ||
      raw === 'origin_not_allowed' ||
      raw === 'missing_client_header' ||
      raw === 'invalid_token' ||
      raw === 'dualsense_audio_not_found' ||
      raw === 'rate_limited'
    ) {
      return raw;
    }
    if (httpStatus === 401) return 'invalid_token';
    if (httpStatus === 403) return 'origin_not_allowed';
    if (httpStatus === 409) return 'consent_busy';
    if (httpStatus === 429) return 'rate_limited';
    return 'failed';
  }

  private async readCompanionError(res: Response, fallbackMsg: string): Promise<CompanionRequestError> {
    let code: CompanionErrorCode = ThreeLayerAudioEngine.normalizeCompanionErrorCode(undefined, res.status);
    let message = fallbackMsg;
    let retryAfterSec: number | undefined;
    try {
      const data = await res.json();
      if (data && typeof data === 'object') {
        code = ThreeLayerAudioEngine.normalizeCompanionErrorCode((data as { code?: unknown }).code, res.status);
        if (typeof (data as { error?: unknown }).error === 'string' && (data as { error: string }).error.trim()) {
          message = (data as { error: string }).error.trim();
        }
        if (typeof (data as { retryAfterSec?: unknown }).retryAfterSec === 'number') {
          retryAfterSec = (data as { retryAfterSec: number }).retryAfterSec;
        }
      }
    } catch {
      // Non-JSON error body; keep status-mapped code
    }
    return new CompanionRequestError(code, message, { httpStatus: res.status, retryAfterSec });
  }

  public async probeCompanion(timeoutMs = 700): Promise<CompanionHealth> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await this.loopbackFetch(`${this.httpBase}/api/health`, {
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (!res.ok) return { online: false };
      const data = await res.json();
      return {
        online: Boolean(data.ok),
        version: data.version,
        protocolVersion: typeof data.protocolVersion === 'number' ? data.protocolVersion : 1,
        platform: data.platform,
        originAuthorized: typeof data.originAuthorized === 'boolean' ? data.originAuthorized : undefined,
        syncSystemVolume: typeof data.syncSystemVolume === 'boolean' ? data.syncSystemVolume : undefined,
      };
    } catch {
      return { online: false };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Acquires a short-lived Origin-bound cryptographic session token from Gamepadly Link (`POST /api/session`).
   * Uses a custom header (`X-Gamepadly-Client: web`) so browsers enforce CORS preflight.
   * On third-party origins under `protocol/v1.1`, Link displays a tray confirmation dialog and holds the
   * response until the user clicks Allow Once / Always Allow / Deny (or timeout).
   */
  public async acquireCompanionSession(): Promise<string> {
    const res = await this.loopbackFetch(`${this.httpBase}/api/session`, {
      method: 'POST',
      headers: { 'X-Gamepadly-Client': 'web' },
      cache: 'no-store',
    });
    if (res.status === 404) {
      // Legacy v1 bridge fallback
      this.companionToken = '';
      return '';
    }
    if (!res.ok) {
      throw await this.readCompanionError(res, `Gamepadly Link rejected session request (HTTP ${res.status}).`);
    }
    const data = await res.json();
    this.companionToken = typeof data.token === 'string' ? data.token : '';
    return this.companionToken;
  }

  public async listCompanionDevices(token?: string): Promise<WasapiEndpointInfo[]> {
    const effectiveToken = token ?? this.companionToken;
    const headers: Record<string, string> = {};
    if (effectiveToken) {
      headers['X-Gamepadly-Token'] = effectiveToken;
    }
    const res = await this.loopbackFetch(`${this.httpBase}/api/devices`, {
      cache: 'no-store',
      headers,
    });
    if (!res.ok) {
      throw await this.readCompanionError(res, `Gamepadly Link rejected device listing (HTTP ${res.status}).`);
    }
    const data = await res.json();
    return Array.isArray(data.devices) ? data.devices : [];
  }

  public async openWindowsSoundPanelViaCompanion(): Promise<boolean> {
    try {
      const token = this.companionToken || (await this.acquireCompanionSession());
      const headers: Record<string, string> = {};
      if (token) headers['X-Gamepadly-Token'] = token;
      const res = await this.loopbackFetch(`${this.httpBase}/api/open-sound-panel`, {
        method: 'POST',
        headers,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async unlockBrowserDeviceLabels(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      for (const t of stream.getTracks()) t.stop();
      return true;
    } catch {
      return false;
    }
  }

  public async listBrowserOutputDevices(): Promise<BrowserAudioDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all
      .filter((d) => d.kind === 'audiooutput')
      .map((d) => ({
        deviceId: d.deviceId,
        label: d.label || (d.deviceId === 'default' ? 'System Default' : `Audio Output (${d.deviceId.slice(0, 8)})`),
        isLikelyDualSense: /wireless controller|dualsense|ps5|dsx/i.test(d.label || ''),
      }));
  }

  // =========================================================================
  // OUTPUT A: PC MAIN SPEAKERS / HEADPHONES
  // =========================================================================

  private resetClosedPcContext(): void {
    if (this.pcCtx && (this.pcCtx.state as string) === 'closed') {
      this.pcCtx = null;
      this.pcMasterGain = null;
      this.pcAnalysers = [];
      this.pcNoiseBuffer = null;
      this.lastPcResumeAt = -Infinity;
    }
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  /**
   * Synchronously creates the PC/mobile `AudioContext`, builds the master graph, configures the
   * iOS `playback` audio session (bypassing the hardware ringer switch when unmuted), and triggers
   * `resume()` + a 1-sample silent prime buffer inside the active user-gesture call stack.
   *
   * Unlike `async` initialization that yields across an `await` microtask before constructing or
   * resuming the context, calling this synchronously inside `pointerdown` / `touchend` / `click` /
   * `keydown` preserves transient user activation on iOS Safari and Chrome iOS (WebKit) and also
   * recovers from iOS `'interrupted'` audio states.
   */
  public unlockPcOutputSync(): boolean {
    if (this.audioMuted || typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    this.resetClosedPcContext();
    this.syncIosAudioSession('playback');
    if (!this.pcCtx) {
      this.pcCtx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (!this.pcMasterGain) {
      this.buildPcGraph();
    }
    const state = this.pcCtx.state as string;
    if (state !== 'running') {
      const now = this.nowMs();
      // Deduplicate redundant calls within the exact same event dispatch (e.g. window capture + shell),
      // while allowing subsequent gestures (touchend / click / next tap) to retry cleanly.
      if (now - this.lastPcResumeAt >= 16) {
        this.lastPcResumeAt = now;
        try {
          const res = this.pcCtx.resume();
          if (res && typeof res.catch === 'function') {
            res.catch(() => {});
          }
        } catch {
          // ignore if gesture is not yet active
        }
        this.primeContextSync(this.pcCtx);
      }
    }
    return this.pcCtx.state === 'running';
  }

  public async initPcOutput(sinkId = '', sinkLabel = 'PC Default Speakers'): Promise<{
    sinkId: string;
    sinkLabel: string;
    sampleRate: number;
  }> {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.resetClosedPcContext();
    if (!this.audioMuted) {
      this.syncIosAudioSession('playback');
    }
    if (!this.pcCtx) {
      this.pcCtx = new AudioCtx({ latencyHint: 'interactive' });
    }
    // Always construct the master bus and emit 'pc_ready' BEFORE awaiting resume() so a suspended
    // or pending resume never leaves `pcMasterGain` null or blocks SampleBank sample decoding.
    if (!this.pcMasterGain) {
      this.buildPcGraph();
    }
    const ctxWithSink = this.pcCtx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (sinkId && typeof ctxWithSink.setSinkId === 'function') {
      await ctxWithSink.setSinkId(sinkId);
    }
    if (!this.audioMuted && (this.pcCtx.state as string) !== 'running') {
      const now = this.nowMs();
      if (now - this.lastPcResumeAt >= 16) {
        this.lastPcResumeAt = now;
        this.primeContextSync(this.pcCtx);
      }
      await this.pcCtx.resume();
    }
    this.pcSinkId = sinkId;
    this.pcSinkLabel = sinkLabel;
    return { sinkId: this.pcSinkId, sinkLabel: this.pcSinkLabel, sampleRate: this.pcCtx.sampleRate };
  }

  private buildPcGraph(): void {
    const ctx = this.pcCtx!;
    this.pcMasterGain = ctx.createGain();
    this.pcMasterGain.gain.value = this.audioMuted ? 0 : this.pcGainValue;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -4;
    comp.knee.value = 8;
    comp.ratio.value = 6;

    const splitter = ctx.createChannelSplitter(2);
    const anL = ctx.createAnalyser();
    const anR = ctx.createAnalyser();
    anL.fftSize = 256;
    anR.fftSize = 256;
    anL.smoothingTimeConstant = 0.55;
    anR.smoothingTimeConstant = 0.55;

    this.pcMasterGain.connect(comp);
    comp.connect(ctx.destination);
    comp.connect(splitter);
    splitter.connect(anL, 0);
    splitter.connect(anR, 1);

    this.pcAnalysers = [anL, anR];
    this.pcNoiseBuffer = this.createNoiseBuffer(ctx);
    this.emitAudioGraph('pc_ready');
  }

  // =========================================================================
  // OUTPUT B: DUALSENSE 4CH (MODE 1: GAMEPADLY LINK COMPANION WASAPI)
  // =========================================================================
  private async openCompanionWebSocket(
    deviceId: string,
    opts: { reuseSessionToken?: boolean } = {}
  ): Promise<{
    ws: WebSocket;
    ready: { id: string; name: string; channels: number; sampleRate: number };
  }> {
    const token =
      opts.reuseSessionToken && this.companionToken
        ? this.companionToken
        : await this.acquireCompanionSession();
    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (deviceId) params.set('device', deviceId);
    const qs = params.toString();
    const wsUrl = `${this.wsBase}/ws/haptics${qs ? `?${qs}` : ''}`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      let settled = false;
      const finishResolve = (ready: { id: string; name: string; channels: number; sampleRate: number }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        resolve({ ws, ready });
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        reject(err);
      };
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        finishReject(new Error('Gamepadly Link WASAPI handshake timeout.'));
      }, 5000);

      ws.onmessage = (evt) => {
        if (typeof evt.data !== 'string') return;
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'ready') {
            finishResolve(msg);
          } else if (msg.type === 'error') {
            try {
              ws.close();
            } catch {
              // ignore
            }
            const message = msg.message || 'WASAPI renderer failed to initialize.';
            if (msg.code === 'dualsense_audio_not_found' || /dualsense.*not found/i.test(message)) {
              finishReject(new CompanionRequestError('dualsense_audio_not_found', message));
            } else {
              finishReject(new Error(message));
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        finishReject(new Error('Failed to connect to Gamepadly Link WebSocket (check LNA loopback permission).'));
      };

      ws.onclose = () => {
        finishReject(new Error('Gamepadly Link WebSocket closed before handshake completed.'));
      };
    });
  }

  private scheduleCompanionReconnect(deviceId: string): void {
    if (this.intentionalWsClose || this.dsMode !== 'companion') {
      this.emitStreamState('idle');
      return;
    }

    if (this.reconnectAttempts >= 3) {
      void this.teardownDsOutput().finally(() => {
        if (this.dsMode === 'none') {
          this.emitStreamState('disconnected', 'Gamepadly Link connection lost. Click Connect to retry.');
        }
      });
      return;
    }

    const delayMs = 800 * Math.pow(2, this.reconnectAttempts);
    this.reconnectAttempts++;
    this.emitStreamState('reconnecting', `Reconnecting to Gamepadly Link (${this.reconnectAttempts}/3)...`);

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.intentionalWsClose || this.dsMode !== 'companion') return;
      try {
        const { ws: newWs } = await this.openCompanionWebSocket(deviceId);
        if (this.intentionalWsClose || this.dsMode !== 'companion') {
          try {
            newWs.close();
          } catch {
            // ignore
          }
          return;
        }
        this.dsWs = newWs;
        this.reconnectAttempts = 0;
        this.attachWsReconnectHandler(newWs, deviceId);
        this.emitStreamState('connected', 'Gamepadly Link reconnected.');
      } catch {
        if (this.intentionalWsClose || this.dsMode !== 'companion') return;
        if (this.reconnectAttempts < 3) {
          this.scheduleCompanionReconnect(deviceId);
        } else {
          await this.teardownDsOutput();
          if ((this.dsMode as string) === 'none') {
            this.emitStreamState('disconnected', 'Gamepadly Link offline.');
          }
        }
      }
    }, delayMs);
  }

  private attachWsReconnectHandler(ws: WebSocket, deviceId: string): void {
    ws.onclose = () => {
      if (this.dsWs !== ws) return;
      this.dsWs = null;
      this.scheduleCompanionReconnect(deviceId);
    };
  }

  private async loadCaptureWorkletModule(ctx: AudioContext): Promise<void> {
    if (this.workletUrl) {
      await ctx.audioWorklet.addModule(this.workletUrl);
      return;
    }
    const { HAPTIC_WORKLET_SOURCE } = await import('./workletSource.js');
    const blob = new Blob([HAPTIC_WORKLET_SOURCE], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    try {
      await ctx.audioWorklet.addModule(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  public async connectDualSenseCompanion(
    deviceId = '',
    deviceLabel = 'DualSense WASAPI',
    opts: { reuseSessionToken?: boolean } = {}
  ): Promise<DualSenseBindResult> {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    await this.teardownDsOutput();

    this.intentionalWsClose = false;
    this.reconnectAttempts = 0;

    try {
      const { ws, ready } = await this.openCompanionWebSocket(deviceId, opts);
      this.dsWs = ws;
      this.attachWsReconnectHandler(ws, ready.id || deviceId);

      const sr = ready.sampleRate || 48000;
      this.dsCtx = new AudioCtx({ sampleRate: sr, latencyHint: 'interactive' });
      if (this.dsCtx.state === 'suspended') {
        await this.dsCtx.resume();
      }

      await this.loadCaptureWorkletModule(this.dsCtx);

      this.dsMode = 'companion';
      this.dsSinkId = ready.id || deviceId;
      this.dsSinkLabel = ready.name || deviceLabel;
      this.dsMaxChannelCount = ready.channels || 4;
      this.dsActiveChannelCount = Math.min(4, this.dsMaxChannelCount);

      this.buildDsGraph(false);

      this.dsWorklet = new AudioWorkletNode(this.dsCtx, 'gamepadly-wasapi-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 4,
        channelCountMode: 'explicit',
        channelInterpretation: 'discrete',
      });

      const muteSink = this.dsCtx.createGain();
      muteSink.gain.value = 0; // Zero leak to PC speakers while keeping WebAudio render thread alive

      this.dsMerger!.connect(this.dsWorklet);
      this.dsWorklet.connect(muteSink);
      muteSink.connect(this.dsCtx.destination);

      this.dsWorklet.port.onmessage = (evt) => {
        if (this.dsWs && this.dsWs.readyState === WebSocket.OPEN) {
          this.dsWs.send(evt.data);
        }
      };

      this.emitStreamState('connected');

      return {
        mode: 'companion',
        sinkId: this.dsSinkId,
        sinkLabel: this.dsSinkLabel,
        sampleRate: this.dsCtx.sampleRate,
        maxChannelCount: this.dsMaxChannelCount,
        activeChannelCount: this.dsActiveChannelCount,
        isQuadraphonicReady: this.dsMaxChannelCount >= 4,
        state: this.dsCtx.state,
      };
    } catch (err) {
      await this.teardownDsOutput();
      throw err;
    }
  }

  // =========================================================================
  // OUTPUT B: DUALSENSE 4CH (MODE 2: ZERO-INSTALL BROWSER setSinkId)
  // =========================================================================
  public async connectDualSenseBrowserSink(sinkId: string, sinkLabel: string): Promise<DualSenseBindResult> {
    if (!sinkId) {
      throw new Error('DualSense audio output device ID is empty.');
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    await this.teardownDsOutput();

    // Bind sinkId directly at AudioContext construction when supported (avoids Windows Chrome default-speaker stickiness)
    try {
      try {
        this.dsCtx = new AudioCtx({
          latencyHint: 'interactive',
          sinkId,
        } as AudioContextOptions);
      } catch {
        this.dsCtx = new AudioCtx({ latencyHint: 'interactive' });
      }

      const ctxWithSink = this.dsCtx as AudioContext & {
        sinkId?: string | { type?: string };
        setSinkId?: (id: string) => Promise<void>;
      };
      if (typeof ctxWithSink.setSinkId === 'function' && ctxWithSink.sinkId !== sinkId) {
        await ctxWithSink.setSinkId(sinkId);
      }
      if (this.dsCtx.state === 'suspended') {
        await this.dsCtx.resume();
      }

      const dest = this.dsCtx.destination;
      this.dsMaxChannelCount = dest.maxChannelCount;
      const target = this.dsMaxChannelCount >= 4 ? 4 : Math.min(2, this.dsMaxChannelCount);
      dest.channelCountMode = 'explicit';
      dest.channelInterpretation = 'discrete';
      dest.channelCount = target;
      this.dsActiveChannelCount = dest.channelCount;

      this.dsMode = 'setsinkid';
      this.dsSinkId = sinkId;
      this.dsSinkLabel = sinkLabel;
      this.buildDsGraph(true);

      return {
        mode: 'setsinkid',
        sinkId: this.dsSinkId,
        sinkLabel: this.dsSinkLabel,
        sampleRate: this.dsCtx.sampleRate,
        maxChannelCount: this.dsMaxChannelCount,
        activeChannelCount: this.dsActiveChannelCount,
        isQuadraphonicReady: this.dsMaxChannelCount >= 4,
        state: this.dsCtx.state,
      };
    } catch (err) {
      await this.teardownDsOutput();
      throw err;
    }
  }

  private buildDsGraph(connectDirectlyToDest: boolean): void {
    const ctx = this.dsCtx!;
    this.dsMerger = ctx.createChannelMerger(4);
    this.dsChGains = [];
    this.dsAnalysers = [];

    for (let ch = 0; ch < 4; ch++) {
      const gain = ctx.createGain();
      gain.gain.value = ch < 2 ? (this.audioMuted ? 0 : this.dsSpeakerGainValue) : this.dsHapticGainValue;

      // VCM Safety Stage (Ch2 & Ch3): 20Hz High-Pass DC Blocker protects voice coils from DC offset & thermal waste
      let chainHead: AudioNode = gain;
      if (ch >= 2) {
        const dcBlocker = ctx.createBiquadFilter();
        dcBlocker.type = 'highpass';
        dcBlocker.frequency.value = 20;
        dcBlocker.Q.value = 0.707;
        gain.connect(dcBlocker);
        chainHead = dcBlocker;
      }

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -3;
      comp.knee.value = 6;
      comp.ratio.value = 12;
      comp.attack.value = 0.0015;
      comp.release.value = 0.05;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;

      chainHead.connect(comp);
      comp.connect(analyser);
      analyser.connect(this.dsMerger, 0, ch);

      this.dsChGains.push(gain);
      this.dsAnalysers.push(analyser);
    }

    if (connectDirectlyToDest) {
      this.dsMerger.connect(ctx.destination);
    }
    this.dsNoiseBuffer = this.createNoiseBuffer(ctx);
    this.emitAudioGraph('ds_ready');
  }

  public async teardownDsOutput(): Promise<void> {
    this.intentionalWsClose = true;
    this.clearCalibrationTimers();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopAllContinuous();
    if (this.dsWorklet) {
      try {
        this.dsWorklet.port.onmessage = null;
        this.dsWorklet.disconnect();
      } catch {
        // ignore
      }
      this.dsWorklet = null;
    }
    if (this.dsWs) {
      try {
        this.dsWs.close();
      } catch {
        // ignore
      }
      this.dsWs = null;
    }
    const ctxToClose = this.dsCtx;
    this.dsCtx = null;
    this.dsMerger = null;
    this.dsChGains = [];
    this.dsAnalysers = [];
    this.dsNoiseBuffer = null;
    this.dsSinkId = '';
    this.dsSinkLabel = '';
    this.dsMaxChannelCount = 2;
    this.dsActiveChannelCount = 2;
    this.dsMode = 'none';
    this.emitAudioGraph('ds_teardown');
    if (ctxToClose) {
      try {
        await ctxToClose.close();
      } catch {
        // ignore
      }
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    return buf;
  }

  public async resumeAll(): Promise<void> {
    this.resetClosedPcContext();
    if (!this.pcCtx) {
      await this.initPcOutput('', this.pcSinkLabel);
    }
    if (this.pcCtx && !this.audioMuted && (this.pcCtx.state as string) !== 'running') {
      this.syncIosAudioSession('playback');
      this.primeContextSync(this.pcCtx);
      await this.pcCtx.resume();
    }
    if (
      this.dsCtx &&
      (this.dsCtx.state as string) !== 'running' &&
      (this.dsCtx.state as string) !== 'closed'
    ) {
      await this.dsCtx.resume();
    }
  }

  public setGains(gains: { pc?: number; dsSpeaker?: number; dsHaptic?: number }): void {
    if (gains.pc !== undefined) {
      this.pcGainValue = Math.max(0, Math.min(1.4, gains.pc));
      if (this.pcMasterGain && this.pcCtx) {
        const target = this.audioMuted ? 0 : this.pcGainValue;
        this.pcMasterGain.gain.setTargetAtTime(target, this.pcCtx.currentTime, 0.02);
      }
    }
    if (gains.dsSpeaker !== undefined) {
      this.dsSpeakerGainValue = Math.max(0, Math.min(1.3, gains.dsSpeaker));
      if (this.dsChGains.length >= 2 && this.dsCtx) {
        const target = this.audioMuted ? 0 : this.dsSpeakerGainValue;
        this.dsChGains[0].gain.setTargetAtTime(target, this.dsCtx.currentTime, 0.02);
        this.dsChGains[1].gain.setTargetAtTime(target, this.dsCtx.currentTime, 0.02);
      }
    }
    if (gains.dsHaptic !== undefined) {
      this.dsHapticGainValue = Math.max(0, Math.min(1.4, gains.dsHaptic));
      if (this.dsChGains.length >= 4 && this.dsCtx) {
        this.dsChGains[2].gain.setTargetAtTime(this.dsHapticGainValue, this.dsCtx.currentTime, 0.02);
        this.dsChGains[3].gain.setTargetAtTime(this.dsHapticGainValue, this.dsCtx.currentTime, 0.02);
      }
    }
  }

  public getWaveforms(): SixChannelWaveforms {
    const read = (an?: AnalyserNode) => {
      if (!an) return null;
      const arr = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(arr);
      return arr;
    };
    return {
      pcL: read(this.pcAnalysers[0]),
      pcR: read(this.pcAnalysers[1]),
      dsCh0: read(this.dsAnalysers[0]),
      dsCh1: read(this.dsAnalysers[1]),
      dsCh2: read(this.dsAnalysers[2]),
      dsCh3: read(this.dsAnalysers[3]),
    };
  }

  public getHapticEnergy(): { left: number; right: number } {
    if (this.dsAnalysers.length < 4) return { left: 0, right: 0 };
    const rms = (an: AnalyserNode) => {
      const buf = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(buf);
      let s = 0;
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      return Math.min(1, Math.sqrt(s / buf.length) * 3.5);
    };
    return { left: rms(this.dsAnalysers[2]), right: rms(this.dsAnalysers[3]) };
  }

  public stopAllContinuous(): void {
    for (const h of Array.from(this.activeContinuous)) {
      try {
        h.stop();
      } catch {
        // ignore
      }
    }
    this.activeContinuous.clear();
  }

  // =========================================================================
  // LOW-LEVEL ROUTING HELPERS
  // =========================================================================
  private routePc(node: AudioNode, pan = 0, gain = 1.0): void {
    if (!this.pcCtx || !this.pcMasterGain) return;
    const g = this.pcCtx.createGain();
    g.gain.value = gain;
    const panner = this.pcCtx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(g);
    g.connect(panner);
    panner.connect(this.pcMasterGain);
  }

  private routeDsSpeakerMonoSafe(node: AudioNode, gain = 0.9): void {
    if (!this.dsCtx || this.dsChGains.length < 2) return;
    const g = this.dsCtx.createGain();
    g.gain.value = gain;
    node.connect(g);
    g.connect(this.dsChGains[0]);
    g.connect(this.dsChGains[1]);
  }

  private routeDsVcm(node: AudioNode, pan = 0, gain = 1.0): void {
    if (!this.dsCtx || this.dsChGains.length < 4) return;
    const p = Math.max(-1, Math.min(1, pan));
    const gL = this.dsCtx.createGain();
    const gR = this.dsCtx.createGain();
    gL.gain.value = Math.cos(((p + 1) * Math.PI) / 4) * gain;
    gR.gain.value = Math.sin(((p + 1) * Math.PI) / 4) * gain;
    node.connect(gL);
    node.connect(gR);
    gL.connect(this.dsChGains[2]);
    gR.connect(this.dsChGains[3]);
  }

  // =========================================================================
  // SEMANTIC 3-LAYER SYNTHESIS PRIMITIVES (USED BY @gamepadly/game-sdk)
  // =========================================================================
  public playPcTone(spec: ToneSpec): void {
    if (!this.pcCtx || !this.pcMasterGain) return;
    // Never queue one-shot oscillators while the AudioContext is suspended/interrupted/closed
    // (otherwise queued sounds pile up at frozen currentTime and blast together on resume).
    if (this.pcCtx.state && this.pcCtx.state !== 'running') return;
    const ctx = this.pcCtx;
    const start = ctx.currentTime + (spec.delayMs || 0) / 1000;
    const dur = Math.max(0.015, spec.durationMs / 1000);
    const osc = ctx.createOscillator();
    osc.type = spec.wave || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, spec.freqHz), start);
    if (spec.endFreqHz && spec.endFreqHz > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.endFreqHz), start + dur);
    }
    const env = ctx.createGain();
    const amp = Math.max(0.001, Math.min(1, spec.intensity ?? 0.45));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(amp, start + Math.min(0.012, dur * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env);
    this.routePc(env, spec.pan ?? 0, 1.0);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  public playPcNoiseBurst(opts: {
    durationMs: number;
    filterType?: BiquadFilterType;
    freqHz: number;
    endFreqHz?: number;
    q?: number;
    intensity?: number;
    pan?: number;
    delayMs?: number;
  }): void {
    if (!this.pcCtx || !this.pcMasterGain || !this.pcNoiseBuffer) return;
    if (this.pcCtx.state && this.pcCtx.state !== 'running') return;
    const ctx = this.pcCtx;
    const start = ctx.currentTime + (opts.delayMs || 0) / 1000;
    const dur = Math.max(0.02, opts.durationMs / 1000);
    const src = ctx.createBufferSource();
    src.buffer = this.pcNoiseBuffer;
    const flt = ctx.createBiquadFilter();
    flt.type = opts.filterType || 'bandpass';
    flt.Q.value = opts.q ?? 2.0;
    flt.frequency.setValueAtTime(opts.freqHz, start);
    if (opts.endFreqHz) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(30, opts.endFreqHz), start + dur);
    }
    const env = ctx.createGain();
    const amp = Math.max(0.001, Math.min(1, opts.intensity ?? 0.5));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(amp, start + Math.min(0.015, dur * 0.15));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(flt);
    flt.connect(env);
    this.routePc(env, opts.pan ?? 0, 1.0);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  public playControllerSpeakerTone(spec: ToneSpec): void {
    // Graceful fallback: if DualSense 4ch isn't bound yet, subtly mirror crisp detail to PC speakers
    if (!this.dsCtx || this.dsChGains.length < 2) {
      this.playPcTone({ ...spec, intensity: (spec.intensity ?? 0.5) * 0.45 });
      return;
    }
    const ctx = this.dsCtx;
    const start = ctx.currentTime + (spec.delayMs || 0) / 1000;
    const dur = Math.max(0.015, spec.durationMs / 1000);
    const osc = ctx.createOscillator();
    osc.type = spec.wave || 'triangle';
    osc.frequency.setValueAtTime(Math.max(60, spec.freqHz), start);
    if (spec.endFreqHz && spec.endFreqHz > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(60, spec.endFreqHz), start + dur);
    }
    const env = ctx.createGain();
    const amp = Math.max(0.001, Math.min(1, spec.intensity ?? 0.75));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(amp, start + Math.min(0.006, dur * 0.18));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env);
    this.routeDsSpeakerMonoSafe(env, 0.85);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  public playHapticPulse(spec: HapticPulseSpec): void {
    if (!this.dsCtx || this.dsChGains.length < 4) return;
    const ctx = this.dsCtx;
    const start = ctx.currentTime + (spec.delayMs || 0) / 1000;
    const dur = Math.max(0.012, spec.durationMs / 1000);
    const osc = ctx.createOscillator();
    osc.type = spec.wave || 'sine';
    osc.frequency.setValueAtTime(Math.max(22, spec.freqHz), start);
    if (spec.endFreqHz && spec.endFreqHz > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(22, spec.endFreqHz), start + dur);
    }
    const env = ctx.createGain();
    const amp = Math.max(0.001, Math.min(1, spec.intensity));
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(amp, start + Math.min(0.004, dur * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env);
    this.routeDsVcm(env, spec.pan ?? 0, 1.0);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  public playHapticSweep(spec: HapticSweepSpec): void {
    if (!this.dsCtx || this.dsChGains.length < 4) return;
    const ctx = this.dsCtx;
    const now = ctx.currentTime;
    const dur = Math.max(0.04, spec.durationMs / 1000);

    const osc = ctx.createOscillator();
    osc.type = spec.wave || 'sine';
    osc.frequency.setValueAtTime(Math.max(25, spec.fromHz), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, spec.toHz), now + dur);

    const p0 = Math.max(-1, Math.min(1, spec.fromPan));
    const p1 = Math.max(-1, Math.min(1, spec.toPan));
    const gL = ctx.createGain();
    const gR = ctx.createGain();
    gL.gain.setValueAtTime(Math.cos(((p0 + 1) * Math.PI) / 4) * spec.intensity, now);
    gL.gain.linearRampToValueAtTime(Math.cos(((p1 + 1) * Math.PI) / 4) * spec.intensity, now + dur);
    gR.gain.setValueAtTime(Math.sin(((p0 + 1) * Math.PI) / 4) * spec.intensity, now);
    gR.gain.linearRampToValueAtTime(Math.sin(((p1 + 1) * Math.PI) / 4) * spec.intensity, now + dur);

    osc.connect(gL);
    osc.connect(gR);
    gL.connect(this.dsChGains[2]);
    gR.connect(this.dsChGains[3]);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  public createContinuous(preset: ContinuousPreset): ContinuousHapticHandle {
    let stopped = false;

    // Optional DualSense continuous bed (lazily bound so handles created before 4ch connect still activate)
    let dsNodes: {
      ctx: AudioContext;
      osc: OscillatorNode;
      noise?: AudioBufferSourceNode;
      filter: BiquadFilterNode;
      master: GainNode;
      gL: GainNode;
      gR: GainNode;
      spkGain: GainNode;
    } | null = null;

    // Optional PC ambient bed (lazily bound so handles created before user gesture audio unlock still activate)
    let pcNodes: {
      ctx: AudioContext;
      osc: OscillatorNode;
      gain: GainNode;
      panner: StereoPannerNode;
    } | null = null;

    const cleanupDsNodes = () => {
      if (!dsNodes) return;
      try {
        dsNodes.osc.stop();
        dsNodes.noise?.stop();
        dsNodes.master.disconnect();
        dsNodes.spkGain.disconnect();
      } catch {
        // ignore
      }
      dsNodes = null;
    };

    const cleanupPcNodes = () => {
      if (!pcNodes) return;
      try {
        pcNodes.osc.stop();
        pcNodes.gain.disconnect();
      } catch {
        // ignore
      }
      pcNodes = null;
    };

    const ensureNodes = () => {
      if (stopped) return;
      if (dsNodes && dsNodes.ctx !== this.dsCtx) {
        cleanupDsNodes();
      }
      if (!dsNodes && this.dsCtx && this.dsChGains.length >= 4) {
        const ctx = this.dsCtx;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const master = ctx.createGain();
        const gL = ctx.createGain();
        const gR = ctx.createGain();
        const spkGain = ctx.createGain();
        master.gain.value = 0.0001;
        gL.gain.value = 0.7;
        gR.gain.value = 0.7;
        spkGain.gain.value = 0.0001;

        const baseCfg: Record<ContinuousPreset, { wave: OscillatorType; f: number; filtF: number; spk: number }> = {
          ice:     { wave: 'triangle', f: 240, filtF: 310, spk: 0.25 },
          metal:   { wave: 'sine',     f: 150, filtF: 180, spk: 0.35 },
          gravel:  { wave: 'sawtooth', f: 82,  filtF: 150, spk: 0.2 },
          grass:   { wave: 'sine',     f: 65,  filtF: 110, spk: 0.1 },
          water:   { wave: 'sine',     f: 48,  filtF: 85,  spk: 0.18 },
          engine:  { wave: 'sawtooth', f: 42,  filtF: 160, spk: 0.05 },
          tension: { wave: 'sawtooth', f: 78,  filtF: 210, spk: 0.4 },
        };
        const c = baseCfg[preset];
        osc.type = c.wave;
        osc.frequency.value = c.f;
        filter.type = 'lowpass';
        filter.frequency.value = c.filtF;

        let noise: AudioBufferSourceNode | undefined;
        if (this.dsNoiseBuffer && (preset === 'water' || preset === 'gravel' || preset === 'ice')) {
          noise = ctx.createBufferSource();
          noise.buffer = this.dsNoiseBuffer;
          noise.loop = true;
          const nGain = ctx.createGain();
          nGain.gain.value = 0.45;
          noise.connect(nGain);
          nGain.connect(filter);
          noise.start();
        }

        osc.connect(filter);
        filter.connect(master);
        master.connect(gL);
        master.connect(gR);
        gL.connect(this.dsChGains[2]);
        gR.connect(this.dsChGains[3]);
        master.connect(spkGain);
        spkGain.connect(this.dsChGains[0]);
        spkGain.connect(this.dsChGains[1]);
        spkGain.gain.value = c.spk;
        osc.start();

        dsNodes = { ctx, osc, noise, filter, master, gL, gR, spkGain };
      }

      if (pcNodes && pcNodes.ctx !== this.pcCtx) {
        cleanupPcNodes();
      }
      if (!pcNodes && this.pcCtx && this.pcMasterGain && (preset === 'engine' || preset === 'tension' || preset === 'water')) {
        const ctx = this.pcCtx;
        const osc = ctx.createOscillator();
        osc.type = preset === 'water' ? 'sine' : 'triangle';
        osc.frequency.value = preset === 'engine' ? 75 : preset === 'tension' ? 210 : 120;
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        const panner = ctx.createStereoPanner();
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(this.pcMasterGain);
        osc.start();
        pcNodes = { ctx, osc, gain, panner };
      }
    };

    ensureNodes();

    const handle: ContinuousHapticHandle = {
      update: ({ intensity = 0, speed = 0.5, pan = 0, freqScale = 1 } = {}) => {
        if (stopped) return;
        if (intensity > 0.005) {
          ensureNodes();
        }
        const amp = Math.max(0.0001, Math.min(1, intensity));
        const p = Math.max(-1, Math.min(1, pan));
        if (dsNodes && this.dsCtx && dsNodes.ctx === this.dsCtx) {
          const now = this.dsCtx.currentTime;
          dsNodes.master.gain.setTargetAtTime(amp * 0.85, now, 0.025);
          dsNodes.gL.gain.setTargetAtTime(Math.cos(((p + 1) * Math.PI) / 4), now, 0.025);
          dsNodes.gR.gain.setTargetAtTime(Math.sin(((p + 1) * Math.PI) / 4), now, 0.025);
          const baseF = preset === 'tension' ? 68 + speed * 150 : preset === 'engine' ? 35 + speed * 95 : 85 + speed * 140;
          dsNodes.osc.frequency.setTargetAtTime(Math.max(25, baseF * freqScale), now, 0.03);
        }
        if (pcNodes && this.pcCtx && pcNodes.ctx === this.pcCtx) {
          const now = this.pcCtx.currentTime;
          pcNodes.gain.gain.setTargetAtTime(amp * 0.22, now, 0.03);
          pcNodes.panner.pan.setTargetAtTime(p * 0.7, now, 0.03);
          const pcF = preset === 'tension' ? 180 + speed * 260 : 70 + speed * 160;
          pcNodes.osc.frequency.setTargetAtTime(Math.max(30, pcF * freqScale), now, 0.03);
        }
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        this.activeContinuous.delete(handle);
        cleanupDsNodes();
        cleanupPcNodes();
      },
    };

    this.activeContinuous.add(handle);
    return handle;
  }

  public playComboPreset(id: ComboPresetId, pan = 0): void {
    switch (id) {
      case 'ratchet_tick':
        // Ultra-crisp brass safe dial notch!
        this.playHapticPulse({ pan, freqHz: 215, endFreqHz: 115, durationMs: 18, intensity: 0.52, wave: 'triangle' });
        this.playControllerSpeakerTone({ freqHz: 2100, endFreqHz: 1150, durationMs: 16, intensity: 0.45, wave: 'triangle' });
        break;
      case 'lock_sweet_spot':
        // Distinctive resonant brass tumbler drop on the true target number!
        this.playHapticPulse({ pan: -0.45, freqHz: 145, endFreqHz: 68, durationMs: 65, intensity: 0.95, wave: 'sine' });
        this.playHapticPulse({ pan: 0.45, freqHz: 285, endFreqHz: 170, durationMs: 48, intensity: 0.75, wave: 'triangle', delayMs: 14 });
        this.playControllerSpeakerTone({ freqHz: 1480, endFreqHz: 860, durationMs: 75, intensity: 0.85, wave: 'sine' });
        this.playPcTone({ freqHz: 440, endFreqHz: 330, durationMs: 110, intensity: 0.28, pan, wave: 'sine' });
        break;
      case 'lock_unlock':
        // Heavy steel vault bolts sliding open Left -> Right + booming door resonance on PC speakers!
        this.playHapticSweep({ fromPan: -0.95, toPan: 0.95, fromHz: 65, toHz: 185, durationMs: 260, intensity: 0.95 });
        this.playControllerSpeakerTone({ freqHz: 980, endFreqHz: 1560, durationMs: 120, intensity: 0.85, wave: 'triangle' });
        this.playControllerSpeakerTone({ freqHz: 1560, endFreqHz: 2093, durationMs: 180, intensity: 0.8, delayMs: 120, wave: 'sine' });
        this.playPcNoiseBurst({ durationMs: 520, filterType: 'lowpass', freqHz: 280, endFreqHz: 65, intensity: 0.85 });
        this.playPcTone({ freqHz: 523.25, endFreqHz: 783.99, durationMs: 360, intensity: 0.38, delayMs: 90, wave: 'triangle' });
        break;
      case 'fish_bite':
        // Sharp underwater tug!
        this.playHapticPulse({ pan, freqHz: 95, endFreqHz: 42, durationMs: 110, intensity: 0.95, wave: 'sine' });
        this.playHapticPulse({ pan: -pan * 0.5, freqHz: 165, endFreqHz: 75, durationMs: 75, intensity: 0.8, delayMs: 85 });
        this.playControllerSpeakerTone({ freqHz: 1250, endFreqHz: 780, durationMs: 95, intensity: 0.85, wave: 'sawtooth' });
        this.playPcNoiseBurst({ durationMs: 240, filterType: 'bandpass', freqHz: 1400, endFreqHz: 500, intensity: 0.6, pan });
        break;
      case 'fish_splash':
        this.playHapticSweep({ fromPan: pan, toPan: -pan, fromHz: 140, toHz: 52, durationMs: 220, intensity: 0.85 });
        this.playPcNoiseBurst({ durationMs: 420, filterType: 'bandpass', freqHz: 1800, endFreqHz: 420, intensity: 0.72, pan });
        this.playControllerSpeakerTone({ freqHz: 1600, endFreqHz: 620, durationMs: 110, intensity: 0.55, wave: 'triangle' });
        break;
      case 'pistol':
        this.playHapticPulse({ pan: 0.2, freqHz: 145, endFreqHz: 42, durationMs: 80, intensity: 1.0 });
        this.playHapticPulse({ pan: 0.6, freqHz: 260, endFreqHz: 135, durationMs: 36, intensity: 0.68, delayMs: 55, wave: 'triangle' });
        this.playControllerSpeakerTone({ freqHz: 1850, endFreqHz: 620, durationMs: 48, intensity: 0.85, delayMs: 50, wave: 'triangle' });
        this.playPcNoiseBurst({ durationMs: 190, filterType: 'lowpass', freqHz: 3200, endFreqHz: 240, intensity: 0.75 });
        break;
      case 'shotgun':
        this.playHapticPulse({ pan: 0, freqHz: 115, endFreqHz: 28, durationMs: 210, intensity: 1.0 });
        this.playHapticPulse({ pan: -0.85, freqHz: 210, endFreqHz: 105, durationMs: 50, intensity: 0.85, delayMs: 260, wave: 'sawtooth' });
        this.playHapticPulse({ pan: 0.85, freqHz: 265, endFreqHz: 130, durationMs: 50, intensity: 0.85, delayMs: 390, wave: 'sawtooth' });
        this.playControllerSpeakerTone({ freqHz: 1100, endFreqHz: 520, durationMs: 55, intensity: 0.85, delayMs: 260, wave: 'sawtooth' });
        this.playControllerSpeakerTone({ freqHz: 1450, endFreqHz: 740, durationMs: 55, intensity: 0.85, delayMs: 390, wave: 'sawtooth' });
        this.playPcNoiseBurst({ durationMs: 420, filterType: 'lowpass', freqHz: 2800, endFreqHz: 110, intensity: 0.95 });
        break;
      case 'bow_release':
        this.playHapticPulse({ pan: -0.35, freqHz: 240, endFreqHz: 72, durationMs: 150, intensity: 0.95, wave: 'triangle' });
        this.playControllerSpeakerTone({ freqHz: 920, endFreqHz: 360, durationMs: 120, intensity: 0.85, wave: 'triangle' });
        this.playPcNoiseBurst({ durationMs: 210, filterType: 'bandpass', freqHz: 2200, endFreqHz: 600, intensity: 0.55 });
        break;
      case 'thunder':
        this.playPcNoiseBurst({ durationMs: 1650, filterType: 'lowpass', freqHz: 520, endFreqHz: 68, intensity: 0.95, pan });
        this.playHapticPulse({ pan, freqHz: 82, endFreqHz: 28, durationMs: 950, intensity: 1.0, wave: 'sawtooth' });
        break;
    }
  }

  // =========================================================================
  // CALIBRATION & HARDWARE SELF-TESTS
  // =========================================================================
  public async testPcSpeakersLoud(): Promise<void> {
    await this.resumeAll();
    this.playPcTone({ freqHz: 523.25, durationMs: 240, intensity: 0.55, pan: -0.85, wave: 'sine' });
    this.playPcTone({ freqHz: 659.25, durationMs: 260, intensity: 0.55, pan: 0.85, delayMs: 260, wave: 'sine' });
  }

  public async testDualSenseSpeakerLoud(): Promise<void> {
    await this.resumeAll();
    if (!this.dsCtx || this.dsChGains.length < 2) {
      throw new Error('DualSense 4-channel audio is not connected yet.');
    }
    const notes = [880, 1174.66, 1318.51];
    notes.forEach((f, idx) => {
      this.playControllerSpeakerTone({ freqHz: f, durationMs: 200, intensity: 0.95, delayMs: idx * 210, wave: 'triangle' });
    });
  }

  public async testDualSenseVcmLoud(): Promise<void> {
    await this.resumeAll();
    if (!this.dsCtx || this.dsChGains.length < 4) {
      throw new Error('DualSense 4-channel audio is not connected yet.');
    }
    this.playHapticPulse({ pan: -0.95, freqHz: 55, endFreqHz: 180, durationMs: 520, intensity: 0.95 });
    this.playHapticPulse({ pan: 0.95, freqHz: 180, endFreqHz: 55, durationMs: 520, intensity: 0.95, delayMs: 560 });
  }

  /** Tears down DualSense 4ch output, cancels any pending calibration timers, and closes PC audio. */
  public async dispose(): Promise<void> {
    this.clearCalibrationTimers();
    await this.teardownDsOutput();
    const pcToClose = this.pcCtx;
    this.pcCtx = null;
    this.pcMasterGain = null;
    this.pcAnalysers = [];
    this.pcNoiseBuffer = null;
    this.audioGraphListeners.clear();
    this.streamStateListeners.clear();
    if (pcToClose) {
      try {
        await pcToClose.close();
      } catch {
        // ignore
      }
    }
  }

  public async runThreeLayerCalibration(onStep: (stepIndex: number) => void): Promise<void> {
    this.clearCalibrationTimers();
    const seq = this.calibrationSeq;
    await this.resumeAll();
    if (this.calibrationSeq !== seq) return;

    onStep(1); // PC Speakers L->R
    this.playPcTone({ freqHz: 523.25, durationMs: 320, intensity: 0.5, pan: -0.9 });
    this.playPcTone({ freqHz: 659.25, durationMs: 320, intensity: 0.5, pan: 0.9, delayMs: 340 });

    const schedule = (delayMs: number, fn: () => void) => {
      const t = setTimeout(() => {
        this.calibrationTimers.delete(t);
        if (this.calibrationSeq !== seq) return;
        fn();
      }, delayMs);
      this.calibrationTimers.add(t);
    };

    schedule(760, () => {
      onStep(2); // DualSense Ch1/Ch2 Speaker
      this.playControllerSpeakerTone({ freqHz: 880, endFreqHz: 1174.66, durationMs: 480, intensity: 0.95, wave: 'triangle' });
    });

    schedule(1350, () => {
      onStep(3); // DualSense Ch3 Left VCM
      this.playHapticPulse({ pan: -1, freqHz: 45, endFreqHz: 210, durationMs: 650, intensity: 0.95 });
    });

    schedule(2100, () => {
      onStep(4); // DualSense Ch4 Right VCM
      this.playHapticPulse({ pan: 1, freqHz: 210, endFreqHz: 45, durationMs: 650, intensity: 0.95 });
    });

    schedule(2850, () => {
      onStep(5); // Full 3-layer combined sweep
      this.playHapticSweep({ fromPan: -1, toPan: 1, fromHz: 110, toHz: 145, durationMs: 850, intensity: 0.95 });
      this.playPcTone({ freqHz: 392, endFreqHz: 523.25, durationMs: 820, intensity: 0.35, wave: 'triangle' });
    });

    schedule(3800, () => onStep(6));
  }
}
