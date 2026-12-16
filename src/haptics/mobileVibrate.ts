/**
 * Best-effort mobile phone vibration fallback (`navigator.vibrate`) for Android browsers when
 * playing without a physical controller.
 *
 * - iOS Safari / Chrome iOS (WebKit) do not implement `navigator.vibrate()` -> clean silent no-op.
 * - Desktop browsers are skipped unless running in a mobile/coarse-pointer touch viewport.
 * - Respects `navigator.userActivation.hasBeenActive` so cold page loads never trigger Chrome's
 *   `[Intervention] Blocked call to navigator.vibrate` console warning.
 * - Coordinates virtual handheld UI ticks (`triggerMobileUiTick`) with in-game haptics so button
 *   presses never cancel an active explosion/recoil/sweep, while game impacts preempt button ticks.
 */

let activeUntil = 0;
let lastStartAt = 0;
let lastIntensity = 0;
let lastWasUiTick = false;
let everStarted = false;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isMobileTouchViewport(): boolean {
  if (typeof navigator === 'undefined') return false;
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (window.matchMedia('(pointer: coarse)').matches) return true;
    if (
      window.matchMedia('(hover: none)').matches &&
      window.matchMedia('(any-pointer: coarse)').matches
    ) {
      return true;
    }
    const shortEdge = Math.min(window.innerWidth || 0, window.innerHeight || 0);
    if (maxTouchPoints > 0 && shortEdge > 0 && shortEdge <= 640) return true;
    return false;
  }
  return maxTouchPoints > 0;
}

export function canUseMobileVibrate(opts: { requireTouchDevice?: boolean } = {}): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  const nav = navigator as Navigator & {
    userActivation?: { hasBeenActive?: boolean };
  };
  if (nav.userActivation && nav.userActivation.hasBeenActive === false) {
    return false;
  }
  if (opts.requireTouchDevice !== false && !isMobileTouchViewport()) {
    return false;
  }
  return true;
}

function fireMobilePattern(
  pattern: number | number[],
  totalSpanMs: number,
  amp: number
): boolean {
  const now = nowMs();
  if (now < activeUntil) {
    // Real game haptics immediately preempt short virtual-button UI ticks;
    // against another active game haptic, only noticeably stronger impacts preempt.
    if (!lastWasUiTick && (amp < lastIntensity + 0.25 || now - lastStartAt < 24)) {
      return false;
    }
  } else if (activeUntil > 0 && !lastWasUiTick) {
    const minGap = amp >= 0.7 ? 14 : 24;
    if (now - activeUntil < minGap) {
      return false;
    }
  }

  try {
    const ok = navigator.vibrate(pattern);
    if (ok === false) return false;
    lastStartAt = now;
    activeUntil = now + totalSpanMs;
    lastIntensity = amp;
    lastWasUiTick = false;
    everStarted = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Triggers a short tactile tick for virtual handheld button/stick/D-pad presses without
 * interrupting an active in-game haptic pulse or sweep.
 */
export function triggerMobileUiTick(ms = 14): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  if (!Number.isFinite(ms) || ms <= 0) return false;
  const now = nowMs();
  // Never truncate an active game vibration (or active button tick) with a short UI tap.
  if (now < activeUntil) return false;

  const clampedMs = Math.max(8, Math.min(20, Math.round(ms)));
  try {
    const ok = navigator.vibrate(clampedMs);
    if (ok === false) return false;
    lastStartAt = now;
    activeUntil = now + clampedMs;
    lastIntensity = 0.12;
    lastWasUiTick = true;
    everStarted = true;
    return true;
  } catch {
    return false;
  }
}

export function triggerMobileVibratePulse(spec: {
  intensity: number;
  durationMs: number;
  freqHz?: number;
}): boolean {
  if (!canUseMobileVibrate()) return false;
  if (!Number.isFinite(spec.intensity) || !Number.isFinite(spec.durationMs) || spec.durationMs <= 0) {
    return false;
  }
  const amp = Math.max(0, Math.min(1, spec.intensity));
  if (amp < 0.14) return false;

  const dur = Math.max(12, Math.min(400, Math.round(spec.durationMs)));
  const isCrispTick = dur <= 35 || (spec.freqHz !== undefined && spec.freqHz >= 210 && dur <= 55);
  const pulseMs = Math.round(
    isCrispTick
      ? Math.max(14, Math.min(28, 12 + amp * 16))
      : Math.max(16, Math.min(180, 14 + amp * Math.min(166, dur * 0.65)))
  );
  return fireMobilePattern(pulseMs, pulseMs, amp);
}

export function triggerMobileVibrateSweep(spec: {
  intensity: number;
  durationMs: number;
}): boolean {
  if (!canUseMobileVibrate()) return false;
  if (!Number.isFinite(spec.intensity) || !Number.isFinite(spec.durationMs) || spec.durationMs <= 0) {
    return false;
  }
  const amp = Math.max(0, Math.min(1, spec.intensity));
  if (amp < 0.14) return false;

  const dur = Math.max(40, Math.min(450, Math.round(spec.durationMs)));
  if (dur < 140) {
    return triggerMobileVibratePulse({ intensity: amp, durationMs: dur });
  }
  const totalVib = Math.round(Math.max(36, Math.min(170, 26 + amp * Math.min(144, dur * 0.55))));
  const p1 = Math.max(16, Math.round(totalVib * 0.45));
  const gap = 24;
  const p2 = Math.max(16, totalVib - p1);
  return fireMobilePattern([p1, gap, p2], p1 + gap + p2, amp);
}

export function stopMobileVibrate(): void {
  activeUntil = 0;
  lastIntensity = 0;
  lastWasUiTick = false;
  if (!everStarted) return;
  everStarted = false;
  if (!canUseMobileVibrate({ requireTouchDevice: false })) return;
  try {
    navigator.vibrate(0);
  } catch {
    // ignore
  }
}

/** Resets module-level mobile vibration throttle state (intended for unit tests). */
export function resetMobileVibrateState(): void {
  activeUntil = 0;
  lastStartAt = 0;
  lastIntensity = 0;
  lastWasUiTick = false;
  everStarted = false;
}
