/**
 * One-call DualSense 4-channel audio connection flows (speaker + voice-coil haptics).
 *
 * Both helpers MUST run inside a user gesture (click): Chrome Local Network Access only allows
 * user-initiated loopback requests, and output-device labels need a permission prompt.
 * They never throw; failures come back as a typed `error` your UI can explain.
 */
import {
  ThreeLayerAudioEngine,
  type CompanionHealth,
  type DualSenseBindResult,
  type WasapiEndpointInfo,
} from './engine.js';

/** Custom protocol registered by the Gamepadly Link installer to start the tray app. */
export const LINK_PROTOCOL_START_URI = 'gamepadly-link://start';

export type DualSenseAudioConnectError =
  /** Gamepadly Link is not reachable on the loopback port (not installed, or not started). */
  | 'link_not_running'
  /** The browser lacks `AudioContext.setSinkId()` (use desktop Chrome/Edge or Link). */
  | 'no_set_sink_id'
  /** No DualSense USB audio output is visible to the browser. */
  | 'dualsense_audio_not_found'
  /** Anything else; see `message`. */
  | 'failed';

export type DualSenseAudioConnectResult =
  | { ok: true; bind: DualSenseBindResult }
  | { ok: false; error: DualSenseAudioConnectError; message?: string };

export interface CompanionConnectResultExtras {
  /** Last companion health probe (online, version, ...). */
  health: CompanionHealth;
  /** WASAPI endpoints reported by Link (empty when offline). */
  devices: WasapiEndpointInfo[];
}

export interface CompanionConnectOptions {
  /** Preferred WASAPI endpoint id; otherwise the first 4-channel DualSense endpoint is used. */
  deviceId?: string;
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

    devices = await audio.listCompanionDevices().catch(() => []);
    const target =
      (options.deviceId ? devices.find((d) => d.id === options.deviceId) : undefined) ??
      devices.find((d) => d.isDualSense && d.channels >= 4) ??
      devices.find((d) => d.isDualSense);

    const bind = await audio.connectDualSenseCompanion(
      target?.id || options.deviceId || '',
      target?.name || 'DualSense WASAPI'
    );
    return { ok: true, bind, health, devices };
  } catch (err) {
    return { ok: false, error: 'failed', message: errorMessage(err), health, devices };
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
