/**
 * Cross-tab & window foreground ownership gate for browser gamepad experiences.
 *
 * The W3C Gamepad API broadcasts physical controller inputs to every open tab and window on the
 * machine. Without cross-tab coordination, an open mini-game in another tab or split-screen window
 * continues reading sticks/buttons and driving rumble/haptics while the user tests their controller
 * on another page.
 *
 * Conversely, requiring `document.hasFocus()` on tab switch (or letting a transient tab-strip
 * `blur` override a fresh `visibilitychange`) locks out pure-gamepad players when clicking a
 * browser/IDE tab header to return to a game tab. This gate therefore combines:
 *  - A `globalThis`-scoped per-tab ID so multiple imports / HMR copies in the same tab never
 *    claim against each other;
 *  - Same-origin `BroadcastChannel` `'claim'` & `'release'` messages (another tab claiming yields
 *    this game immediately; that tab hiding/unloading releases ownership back to the visible tab);
 *  - `document.visibilitychange` (`hidden: false` immediately reactivates & claims ownership);
 *  - `window` `blur` / `focus` + `pointerdown` / `keydown` (handles side-by-side windows & other
 *    OS apps, while ignoring transient tab-strip `blur` events right after becoming visible).
 */

export const DEFAULT_TAB_CHANNEL = 'gamepadly:active-tab';

interface TabOwnershipMessage {
  type: 'claim' | 'release';
  tabId: string;
}

const GLOBAL_TAB_ID_KEY = '__gamepadly_controller_tab_id__';
/** Grace window after `visibilitychange` shows a tab so tab-header focus doesn't immediately re-blur it. */
const SHOW_BLUR_GRACE_MS = 350;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Returns this tab's runtime identifier, stored on `globalThis` so all hosts, claimers and HMR
 * module instances within the same tab share one ID and never yield to themselves.
 */
export function getControllerTabId(): string {
  const g = globalThis as Record<string, unknown>;
  if (typeof g[GLOBAL_TAB_ID_KEY] !== 'string') {
    const entropy =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.floor(nowMs() * 1000).toString(36)}`;
    g[GLOBAL_TAB_ID_KEY] = `gp-tab-${entropy}`;
  }
  return g[GLOBAL_TAB_ID_KEY] as string;
}

function canUseBrowserChannel(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof BroadcastChannel !== 'undefined'
  );
}

function postTabMessage(type: TabOwnershipMessage['type'], channelName: string): void {
  if (!canUseBrowserChannel()) return;
  try {
    const ch = new BroadcastChannel(channelName);
    const msg: TabOwnershipMessage = { type, tabId: getControllerTabId() };
    ch.postMessage(msg);
    ch.close();
  } catch {
    // Ignore restricted storage / sandboxed iframe BroadcastChannel errors
  }
}

/**
 * Broadcasts a one-shot ownership claim on `channelName` so any other same-origin game tab yields
 * controller input and haptics immediately. Safe no-op when `BroadcastChannel` is unavailable.
 */
export function claimControllerTab(channelName: string = DEFAULT_TAB_CHANNEL): void {
  postTabMessage('claim', channelName);
}

/**
 * Broadcasts that this tab is releasing ownership (e.g. when hidden or closing) so a visible
 * same-origin game tab can immediately resume without requiring a mouse click.
 */
export function releaseControllerTab(channelName: string = DEFAULT_TAB_CHANNEL): void {
  postTabMessage('release', channelName);
}

/**
 * Attaches page-level listeners that claim controller ownership whenever this tab mounts, becomes
 * visible, gains window focus, or receives user pointer/key interaction, and release ownership
 * when this tab hides or unloads. Intended for top-level host shells (e.g. a tester SPA).
 */
export function attachTabOwnershipClaimer(channelName: string = DEFAULT_TAB_CHANNEL): () => void {
  const claimIfVisible = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    claimControllerTab(channelName);
  };

  let lastInteractClaimAt = 0;
  const claimOnInteract = () => {
    const now = nowMs();
    if (now - lastInteractClaimAt < 250) return;
    lastInteractClaimAt = now;
    claimIfVisible();
  };

  claimIfVisible();

  const onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      releaseControllerTab(channelName);
    } else {
      claimControllerTab(channelName);
    }
  };

  const onPageHide = () => {
    releaseControllerTab(channelName);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', claimIfVisible);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pointerdown', claimOnInteract, { passive: true });
    window.addEventListener('keydown', claimOnInteract, { passive: true });
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', claimIfVisible);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pointerdown', claimOnInteract);
      window.removeEventListener('keydown', claimOnInteract);
    }
  };
}

export interface TabActivityGateOptions {
  /** Set `false` to disable gating (always active, zero listeners). Default `true`. */
  enabled?: boolean;
  /** Same-origin `BroadcastChannel` name, or `false` to disable BroadcastChannel coordination. */
  channelName?: string | false;
}

export interface TabActivityGate {
  /** Whether this tab currently owns foreground controller input & haptics. */
  isActive(): boolean;
  /** Subscribes to active/inactive transitions. Returns an unsubscribe callback. */
  subscribe(listener: (active: boolean) => void): () => void;
  /** Explicitly claims foreground ownership when the document is visible. */
  claim(): void;
  /** Removes all DOM & BroadcastChannel listeners cleanly. */
  dispose(): void;
}

export function createTabActivityGate(options: TabActivityGateOptions = {}): TabActivityGate {
  const enabled = options.enabled !== false;
  const channelName = options.channelName === undefined ? DEFAULT_TAB_CHANNEL : options.channelName;

  if (!enabled) {
    return {
      isActive: () => true,
      subscribe: () => () => {},
      claim: () => {},
      dispose: () => {},
    };
  }

  const selfTabId = getControllerTabId();
  let disposed = false;
  let active = typeof document === 'undefined' ? true : !document.hidden;
  let yieldedToTabId: string | null = null;
  let lastShownAt = -Infinity;
  const listeners = new Set<(next: boolean) => void>();

  let channel: BroadcastChannel | null = null;
  if (channelName && canUseBrowserChannel()) {
    try {
      channel = new BroadcastChannel(channelName);
    } catch {
      channel = null;
    }
  }

  const broadcast = (type: TabOwnershipMessage['type']) => {
    if (!channel || disposed) return;
    try {
      const msg: TabOwnershipMessage = { type, tabId: selfTabId };
      channel.postMessage(msg);
    } catch {
      // ignore closed/restricted channel
    }
  };

  const setActive = (next: boolean) => {
    if (disposed || next === active) return;
    active = next;
    for (const fn of listeners) {
      try {
        fn(active);
      } catch {
        // isolate subscriber errors
      }
    }
  };

  const claim = (fromTabShow = false) => {
    if (disposed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    yieldedToTabId = null;
    if (fromTabShow) lastShownAt = nowMs();
    broadcast('claim');
    setActive(true);
  };

  const onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      broadcast('release');
      setActive(false);
    } else {
      // Returning to this tab via the tab strip activates immediately without waiting for a click.
      claim(true);
    }
  };

  const onWindowBlur = () => {
    // Ignore transient blur fired right as a tab header activates this tab in Chrome/Electron.
    if (
      (typeof document === 'undefined' || !document.hidden) &&
      nowMs() - lastShownAt < SHOW_BLUR_GRACE_MS
    ) {
      return;
    }
    setActive(false);
  };

  const onWindowFocus = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    claim();
  };

  const onPageHide = () => {
    broadcast('release');
    setActive(false);
  };

  const onUserInteract = () => {
    if (!active && (typeof document === 'undefined' || !document.hidden)) {
      claim();
    }
  };

  const onChannelMessage = (ev: MessageEvent) => {
    const data = ev.data as Partial<TabOwnershipMessage> | null;
    if (!data || typeof data.tabId !== 'string' || data.tabId === selfTabId) return;
    if (data.type === 'claim') {
      yieldedToTabId = data.tabId;
      setActive(false);
    } else if (data.type === 'release' && yieldedToTabId === data.tabId) {
      yieldedToTabId = null;
      if (typeof document === 'undefined' || !document.hidden) {
        lastShownAt = nowMs();
        setActive(true);
      }
    }
  };

  if (channel) {
    channel.addEventListener('message', onChannelMessage);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pointerdown', onUserInteract, { passive: true });
    window.addEventListener('keydown', onUserInteract, { passive: true });
  }

  if (active) {
    broadcast('claim');
  }

  return {
    isActive: () => active,
    subscribe(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    claim,
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      if (channel) {
        channel.removeEventListener('message', onChannelMessage);
        try {
          channel.close();
        } catch {
          // ignore
        }
        channel = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('blur', onWindowBlur);
        window.removeEventListener('focus', onWindowFocus);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('pointerdown', onUserInteract);
        window.removeEventListener('keydown', onUserInteract);
      }
    },
  };
}
