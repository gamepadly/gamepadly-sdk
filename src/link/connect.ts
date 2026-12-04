/**
 * One-call DualSense 4-channel audio connection flows (speaker + voice-coil haptics).
 *
 * Both helpers MUST run inside a user gesture (click): Chrome Local Network Access only allows
 * user-initiated loopback requests, and output-device labels need a permission prompt.
 * They never throw; failures come back as a typed `error` your UI can explain.
 */
import {
  CompanionRequestError,
  ThreeLayerAudioEngine,
  type CompanionHealth,
  type DualSenseBindResult,
  type WasapiEndpointInfo,
} from './engine.js';

/** Custom protocol registered by the Gamepadly Link installer to start the tray app. */
export const LINK_PROTOCOL_START_URI = 'gamepadly-link://start';

/** Official GitHub Releases page for downloading or updating Gamepadly Link. */
export const LINK_RELEASES_URL = 'https://github.com/gamepadly/gamepadly-link/releases/latest';

export type DualSenseAudioConnectError =
  /** Gamepadly Link is not reachable on the loopback port (not installed, not started, or < v0.4.0 on third-party origins). */
  | 'link_not_running'
  /** Running Gamepadly Link reports a protocol version lower than `options.minProtocolVersion`. */
  | 'link_outdated'
  /** User clicked Deny in the Gamepadly Link tray consent prompt (or Origin is in deny/revoke cooldown). */
  | 'user_denied'
  /** Tray consent prompt timed out or was dismissed by the user. */
  | 'consent_timeout'
  /** Another site's tray consent prompt is currently open in Gamepadly Link. */
  | 'consent_busy'
  /** Origin is not permitted (e.g. non-loopback plain HTTP, `null` origin, or headless Link without tray UI). */
  | 'origin_not_allowed'
  /** The browser lacks `AudioContext.setSinkId()` (use desktop Chrome/Edge or Link). */
  | 'no_set_sink_id'
  /** No DualSense USB audio output was detected (connect DualSense over USB-C). */
  | 'dualsense_audio_not_found'
  /** Anything else; see `message`. */
  | 'failed';

export type DualSenseAudioConnectResult =
  | { ok: true; bind: DualSenseBindResult }
  | {
      ok: false;
      error: DualSenseAudioConnectError;
      message?: string;
      /** Cooldown seconds returned by Link v1.1 after Deny / dismiss / revoke. */
      retryAfterSec?: number;
    };

export interface CompanionConnectResultExtras {
  /** Last companion health probe (online, version, protocolVersion, ...). */
  health: CompanionHealth;
  /** WASAPI endpoints reported by Link (empty when offline or unauthorized). */
  devices: WasapiEndpointInfo[];
}

export interface CompanionConnectOptions {
  /** Preferred WASAPI endpoint id; otherwise the first 4-channel DualSense endpoint is used. */
  deviceId?: string;
  /**
   * Minimum required Link `protocolVersion` (default `1`). Set to `1.1` when your app relies on
   * `protocol/v1.1` features; if Link reports a lower version, returns `{ ok: false, error: 'link_outdated' }`.
   */
  minProtocolVersion?: number;
  /**
   * Try to start Link through its protocol handler when it is not running. Defaults to
   * `shouldAutoLaunchLink()` (Windows, non-Firefox: other browsers show an unhandled-scheme alert).
   */
  autoLaunch?: boolean;
  /** Launch even where `autoLaunch` would not, and wait longer (explicit "Launch Link" button). */
  forceLaunch?: boolean;
  /** Override the launch URI. Default `LINK_PROTOCOL_START_URI`. */
  launchUri?: string;
  /** Notified while waiting for a launched Link to come online. */
  onLaunchingChange?: (launching: boolean) => void;
}

export interface BrowserSinkConnectOptions {
  /** Preferred output `deviceId`; otherwise the first output that looks like a DualSense. */
  deviceId?: string;
}

/** True on Windows browsers that silently ignore unregistered protocols (everything but Firefox). */
export function shouldAutoLaunchLink(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Windows/i.test(navigator.userAgent) && !/Firefox\//i.test(navigator.userAgent);
}

/** Navigates a hidden link to `uri` (e.g. `gamepadly-link://start`) without leaving the page. */
export function launchLinkViaProtocol(uri: string = LINK_PROTOCOL_START_URI): void {
  if (typeof document === 'undefined' || !document.body) return;
  const anchor = document.createElement('a');
  anchor.href = uri;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function mapCompanionError(err: unknown): {
  error: DualSenseAudioConnectError;
  message?: string;
  retryAfterSec?: number;
} {
  if (err instanceof CompanionRequestError) {
    if (
      err.code === 'user_denied' ||
      err.code === 'consent_timeout' ||
      err.code === 'consent_busy' ||
      err.code === 'origin_not_allowed' ||
      err.code === 'dualsense_audio_not_found'
    ) {
      return {
        error: err.code,
        message: err.message,
        retryAfterSec: err.retryAfterSec,
      };
    }
    return { error: 'failed', message: err.message, retryAfterSec: err.retryAfterSec };
  }
  const msg = errorMessage(err);
  if (/dualsense.*not found/i.test(msg)) {
    return { error: 'dualsense_audio_not_found', message: msg };
  }
  return { error: 'failed', message: msg };
}

/** Launches Link via its protocol and polls until it answers (longer if a browser prompt took focus). */
async function launchAndWaitForCompanion(
  audio: ThreeLayerAudioEngine,
  uri: string,
  force: boolean
): Promise<CompanionHealth> {
  let sawBlur = false;
  let wake: (() => void) | null = null;
  const onBlur = () => {
    sawBlur = true;
  };
  const onFocus = () => {
    const fn = wake;
    wake = null;
    fn?.();
  };
  const hasWindow = typeof window !== 'undefined';
  if (hasWindow) {
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
  }

  let health: CompanionHealth = { online: false };
  try {
    launchLinkViaProtocol(uri);
    const startMs = Date.now();
    while (true) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          wake = null;
          resolve();
        }, 450);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      health = await audio.probeCompanion(700);
      if (health.online) break;
      const budgetMs = sawBlur || force ? 12000 : 3600;
      if (Date.now() - startMs >= budgetMs) break;
    }
  } finally {
    if (hasWindow) {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    }
  }
  return health;
}

/**
 * Binds DualSense 4-channel audio through the Gamepadly Link companion (Windows WASAPI),
 * starting Link through its protocol handler first when allowed.
 *
 * Follows `protocol/v1.1` handshake order: probe health -> acquire session (triggers tray consent
 * on third-party origins) -> enumerate devices with session token -> open WASAPI WebSocket stream.
 */
export async function connectDualSenseViaCompanion(
  audio: ThreeLayerAudioEngine,
  options: CompanionConnectOptions = {}
): Promise<DualSenseAudioConnectResult & CompanionConnectResultExtras> {
  let health: CompanionHealth = { online: false };
  let devices: WasapiEndpointInfo[] = [];
  try {
    await audio.initPcOutput().catch(() => {});
    health = await audio.probeCompanion(900);

    const autoLaunch = options.autoLaunch ?? shouldAutoLaunchLink();
    if (!health.online && (options.forceLaunch || autoLaunch)) {
      options.onLaunchingChange?.(true);
      try {
        health = await launchAndWaitForCompanion(
          audio,
          options.launchUri ?? LINK_PROTOCOL_START_URI,
          Boolean(options.forceLaunch)
        );
      } finally {
        options.onLaunchingChange?.(false);
      }
    }

    if (!health.online) return { ok: false, error: 'link_not_running', health, devices };

    const minProto = options.minProtocolVersion ?? 1;
    const reportedProto = health.protocolVersion ?? 1;
    if (reportedProto < minProto) {
      return {
        ok: false,
        error: 'link_outdated',
        message: `Gamepadly Link protocol v${reportedProto} is older than required v${minProto}. Update at ${LINK_RELEASES_URL}`,
        health,
        devices,
      };
    }

    // protocol/v1.1: acquire session (and trigger tray consent if needed) BEFORE enumerating devices.
    let acquiredToken = '';
    if (typeof audio.acquireCompanionSession === 'function') {
      acquiredToken = await audio.acquireCompanionSession();
    }

    devices = await audio.listCompanionDevices(acquiredToken || undefined).catch((err) => {
      if (err instanceof CompanionRequestError) throw err;
      return [];
    });

    const target =
      (options.deviceId ? devices.find((d) => d.id === options.deviceId) : undefined) ??
      devices.find((d) => d.isDualSense && d.channels >= 4) ??
      devices.find((d) => d.isDualSense);

    if (devices.length > 0 && !target && !options.deviceId) {
      return {
        ok: false,
        error: 'dualsense_audio_not_found',
        message: 'DualSense USB audio endpoint not found.',
        health,
        devices,
      };
    }

    const bind = acquiredToken
      ? await audio.connectDualSenseCompanion(
          target?.id || options.deviceId || '',
          target?.name || 'DualSense WASAPI',
          { reuseSessionToken: true }
        )
      : await audio.connectDualSenseCompanion(
          target?.id || options.deviceId || '',
          target?.name || 'DualSense WASAPI'
        );
    return { ok: true, bind, health, devices };
  } catch (err) {
    const mapped = mapCompanionError(err);
    return { ok: false, ...mapped, health, devices };
  }
}

/**
 * Binds DualSense 4-channel audio straight from the browser with `AudioContext.setSinkId()`
 * (zero install; desktop Chrome/Edge, DualSense on USB-C).
 */
export async function connectDualSenseViaBrowser(
  audio: ThreeLayerAudioEngine,
  options: BrowserSinkConnectOptions = {}
): Promise<DualSenseAudioConnectResult> {
  try {
    if (!ThreeLayerAudioEngine.checkBrowserCapabilities().hasSetSinkId) {
      return { ok: false, error: 'no_set_sink_id' };
    }
    await audio.initPcOutput().catch(() => {});
    await audio.unlockBrowserDeviceLabels();
    const outputs = await audio.listBrowserOutputDevices();
    const target =
      (options.deviceId ? outputs.find((o) => o.deviceId === options.deviceId) : undefined) ??
      outputs.find(
        (o) => o.isLikelyDualSense && o.deviceId !== 'default' && o.deviceId !== 'communications'
      ) ??
      outputs.find((o) => o.isLikelyDualSense);
    if (!target) return { ok: false, error: 'dualsense_audio_not_found' };

    const bind = await audio.connectDualSenseBrowserSink(target.deviceId, target.label);
    return { ok: true, bind };
  } catch (err) {
    return { ok: false, error: 'failed', message: errorMessage(err) };
  }
}
