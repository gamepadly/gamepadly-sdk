import type { UnifiedInputState } from '../hid/index.js';

export type SwipeDirection = 'none' | 'up' | 'down' | 'left' | 'right';

export interface TouchpadGestureOptions {
  /** Max contact duration (ms) to classify as a tap. Default `240`. */
  tapMaxMs?: number;
  /** Max total displacement (normalized `0..1`) to classify as a tap. Default `0.06`. */
  tapMaxMove?: number;
  /** Max gap (ms) between two taps to trigger `justDoubleTapped`. Default `320`. */
  doubleTapWindowMs?: number;
  /** Minimum release velocity (normalized units/sec) to trigger `justSwiped`. Default `1.15`. */
  swipeMinSpeed?: number;
  /** Minimum total displacement required for `justSwiped`. Default `0.12`. */
  swipeMinDistance?: number;
  /** EMA smoothing factor (`0..1`) for velocity (`vx`, `vy`). Default `0.45`. */
  velocitySmoothing?: number;
}

export interface SecondFingerState {
  active: boolean;
  justTouched: boolean;
  justReleased: boolean;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export interface TouchpadGestureState {
  /** Number of active fingers on the touchpad (`0`, `1`, or `2`). */
  fingerCount: 0 | 1 | 2;
  /** True while primary finger 1 is contacting the touchpad. */
  active: boolean;
  /** Primary finger X (`0..1`, left to right). */
  x: number;
  /** Primary finger Y (`0..1`, top to bottom). */
  y: number;
  /** Rising edge on primary finger contact. */
  justTouched: boolean;
  /** Falling edge on primary finger lift. */
  justReleased: boolean;
  /** Per-frame primary finger X delta. */
  dx: number;
  /** Per-frame primary finger Y delta. */
  dy: number;
  /** Total X displacement since primary touch began. */
  totalDx: number;
  /** Total Y displacement since primary touch began. */
  totalDy: number;
  /** Smoothed primary finger horizontal velocity (normalized units/sec). */
  vx: number;
  /** Smoothed primary finger vertical velocity (normalized units/sec). */
  vy: number;
  /** Smoothed primary finger speed (`hypot(vx, vy)`). */
  speed: number;
  /** Single-frame edge fired on a quick single-finger tap. */
  justTapped: boolean;
  /** Single-frame edge fired when two quick taps land within `doubleTapWindowMs`. */
  justDoubleTapped: boolean;
  /** Single-frame edge fired on a quick two-finger tap. */
  justTwoFingerTapped: boolean;
  /** Single-frame edge fired when a brisk swipe completes on release. */
  justSwiped: boolean;
  /** Dominant direction of the latest swipe (`'none'` when `justSwiped` is false). */
  swipeDirection: SwipeDirection;
  /** True while both fingers are touching simultaneously. */
  pinchActive: boolean;
  /** Current Euclidean distance between finger 1 and finger 2 (normalized). */
  pinchDistance: number;
  /** Per-frame change in `pinchDistance` (>0 spreading apart, <0 pinching together). */
  pinchDelta: number;
  /** Relative pinch ratio (`1.0` at two-finger touch start). */
  pinchScale: number;
  /** Independent state for the second finger (`input.touch2`). */
  secondFinger: SecondFingerState;
  /** Physical touchpad press button (`input.buttons.touchpadClick`). */
  clicked: boolean;
  /** Single-frame rising edge on physical touchpad click. */
  justClicked: boolean;
}

export interface TouchpadGestureTracker {
  /** Updates gesture recognition from the latest `UnifiedInputState`. */
  update(input: UnifiedInputState, dtSec?: number, nowMs?: number): TouchpadGestureState;
  /** Returns the latest gesture snapshot. */
  getState(): TouchpadGestureState;
  /** Clears all active touch, velocity, and tap history. */
  reset(): void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Turns raw DualSense dual-finger touchpad coordinates (`input.touch` / `input.touch2`)
 * into game-ready gestures: drag deltas, smoothed swipe velocity (for ball rolling / sliders),
 * single/double/two-finger taps, directional swipes, and two-finger pinch scale.
 */
export function createTouchpadGestures(
  options: TouchpadGestureOptions = {}
): TouchpadGestureTracker {
  const tapMaxMs = Math.max(40, options.tapMaxMs ?? 240);
  const tapMaxMove = Math.max(0.01, options.tapMaxMove ?? 0.06);
  const doubleTapWindowMs = Math.max(100, options.doubleTapWindowMs ?? 320);
  const swipeMinSpeed = Math.max(0.2, options.swipeMinSpeed ?? 1.15);
  const swipeMinDistance = Math.max(0.03, options.swipeMinDistance ?? 0.12);
  const velAlpha = clamp(options.velocitySmoothing ?? 0.45, 0.05, 1);

  let prev1Active = false;
  let prev1X = 0.5;
  let prev1Y = 0.5;
  let start1X = 0.5;
  let start1Y = 0.5;
  let start1At = 0;
  let maxMove1 = 0;
  let hadSecondDuringTouch = false;
  let lastTapAt = -1e9;
  let lastTapX = 0.5;
  let lastTapY = 0.5;

  let prev2Active = false;
  let prev2X = 0.5;
  let prev2Y = 0.5;
  let start2At = 0;
  let maxMove2 = 0;
  let start2X = 0.5;
  let start2Y = 0.5;

  let prevPinchActive = false;
  let startPinchDist = 0;
  let prevPinchDist = 0;

  let prevClicked = false;
  let lastNowMs = 0;
  let vx = 0;
  let vy = 0;

  const state: TouchpadGestureState = {
    fingerCount: 0,
    active: false,
    x: 0.5,
    y: 0.5,
    justTouched: false,
    justReleased: false,
    dx: 0,
    dy: 0,
    totalDx: 0,
    totalDy: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    justTapped: false,
    justDoubleTapped: false,
    justTwoFingerTapped: false,
    justSwiped: false,
    swipeDirection: 'none',
    pinchActive: false,
    pinchDistance: 0,
    pinchDelta: 0,
    pinchScale: 1,
    secondFinger: {
      active: false,
      justTouched: false,
      justReleased: false,
      x: 0.5,
      y: 0.5,
      dx: 0,
      dy: 0,
    },
    clicked: false,
    justClicked: false,
  };

  return {
    update(
      input: UnifiedInputState,
      dtSec?: number,
      nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    ): TouchpadGestureState {
      const dt =
        dtSec !== undefined
          ? clamp(dtSec, 0.001, 0.1)
          : lastNowMs > 0
            ? clamp((nowMs - lastNowMs) / 1000, 0.001, 0.1)
            : 1 / 60;
      lastNowMs = nowMs;

      const t1Active = Boolean(input.connected && input.touch.active);
      const t2Active = Boolean(input.connected && input.touch2.active);
      const t1X = clamp(input.touch.x, 0, 1);
      const t1Y = clamp(input.touch.y, 0, 1);
      const t2X = clamp(input.touch2.x, 0, 1);
      const t2Y = clamp(input.touch2.y, 0, 1);

      const justTouched1 = t1Active && !prev1Active;
      const justReleased1 = !t1Active && prev1Active;
      const justTouched2 = t2Active && !prev2Active;
      const justReleased2 = !t2Active && prev2Active;

      let dx1 = 0;
      let dy1 = 0;
      let justTapped = false;
      let justDoubleTapped = false;
      let justTwoFingerTapped = false;
      let justSwiped = false;
      let swipeDirection: SwipeDirection = 'none';

      if (justTouched1) {
        start1X = t1X;
        start1Y = t1Y;
        start1At = nowMs;
        maxMove1 = 0;
        hadSecondDuringTouch = t2Active;
        vx = 0;
        vy = 0;
      } else if (t1Active) {
        dx1 = t1X - prev1X;
        dy1 = t1Y - prev1Y;
        if (t2Active) hadSecondDuringTouch = true;
        const distFromStart = Math.hypot(t1X - start1X, t1Y - start1Y);
        if (distFromStart > maxMove1) maxMove1 = distFromStart;
        const instVx = dx1 / dt;
        const instVy = dy1 / dt;
        vx = vx * (1 - velAlpha) + instVx * velAlpha;
        vy = vy * (1 - velAlpha) + instVy * velAlpha;
      } else if (justReleased1) {
        const heldMs = nowMs - start1At;
        const totalDist = Math.hypot(prev1X - start1X, prev1Y - start1Y);
        const speed = Math.hypot(vx, vy);
        if (heldMs <= tapMaxMs && maxMove1 <= tapMaxMove && !hadSecondDuringTouch) {
          justTapped = true;
          if (
            nowMs - lastTapAt <= doubleTapWindowMs &&
            Math.hypot(prev1X - lastTapX, prev1Y - lastTapY) <= tapMaxMove * 2.5
          ) {
            justDoubleTapped = true;
            lastTapAt = -1e9;
          } else {
            lastTapAt = nowMs;
            lastTapX = prev1X;
            lastTapY = prev1Y;
          }
        } else if (
          !hadSecondDuringTouch &&
          speed >= swipeMinSpeed &&
          totalDist >= swipeMinDistance
        ) {
          justSwiped = true;
          const totalDx = prev1X - start1X;
          const totalDy = prev1Y - start1Y;
          if (Math.abs(totalDx) >= Math.abs(totalDy)) {
            swipeDirection = totalDx >= 0 ? 'right' : 'left';
          } else {
            swipeDirection = totalDy >= 0 ? 'down' : 'up';
          }
        }
      } else {
        vx = 0;
        vy = 0;
      }

      // Finger 2 tracking + two-finger tap detection
      let dx2 = 0;
      let dy2 = 0;
      if (justTouched2) {
        start2X = t2X;
        start2Y = t2Y;
        start2At = nowMs;
        maxMove2 = 0;
      } else if (t2Active) {
        dx2 = t2X - prev2X;
        dy2 = t2Y - prev2Y;
        const d2 = Math.hypot(t2X - start2X, t2Y - start2Y);
        if (d2 > maxMove2) maxMove2 = d2;
      }

      if (
        (justReleased2 && prev1Active && nowMs - start2At <= tapMaxMs && maxMove2 <= tapMaxMove && maxMove1 <= tapMaxMove) ||
        (justReleased1 && justReleased2 && nowMs - start1At <= tapMaxMs && nowMs - start2At <= tapMaxMs && maxMove1 <= tapMaxMove && maxMove2 <= tapMaxMove)
      ) {
        justTwoFingerTapped = true;
      }

      // Two-finger pinch tracking
      const pinchActive = t1Active && t2Active;
      let pinchDistance = 0;
      let pinchDelta = 0;
      let pinchScale = 1;
      if (pinchActive) {
        pinchDistance = Math.hypot(t2X - t1X, t2Y - t1Y);
        if (!prevPinchActive) {
          startPinchDist = Math.max(0.02, pinchDistance);
          prevPinchDist = pinchDistance;
          pinchDelta = 0;
          pinchScale = 1;
        } else {
          pinchDelta = pinchDistance - prevPinchDist;
          pinchScale = pinchDistance / Math.max(0.02, startPinchDist);
          prevPinchDist = pinchDistance;
        }
      } else {
        startPinchDist = 0;
        prevPinchDist = 0;
      }

      const clicked = Boolean(input.connected && input.buttons.touchpadClick);
      const justClicked = clicked && !prevClicked;

      prev1Active = t1Active;
      if (t1Active) {
        prev1X = t1X;
        prev1Y = t1Y;
      }
      prev2Active = t2Active;
      if (t2Active) {
        prev2X = t2X;
        prev2Y = t2Y;
      }
      prevPinchActive = pinchActive;
      prevClicked = clicked;

      const fingerCount: 0 | 1 | 2 = t1Active && t2Active ? 2 : t1Active || t2Active ? 1 : 0;
      state.fingerCount = fingerCount;
      state.active = t1Active;
      state.x = t1Active ? t1X : prev1X;
      state.y = t1Active ? t1Y : prev1Y;
      state.justTouched = justTouched1;
      state.justReleased = justReleased1;
      state.dx = dx1;
      state.dy = dy1;
      state.totalDx = t1Active ? t1X - start1X : 0;
      state.totalDy = t1Active ? t1Y - start1Y : 0;
      state.vx = t1Active || justReleased1 ? vx : 0;
      state.vy = t1Active || justReleased1 ? vy : 0;
      state.speed = Math.hypot(state.vx, state.vy);
      state.justTapped = justTapped;
      state.justDoubleTapped = justDoubleTapped;
      state.justTwoFingerTapped = justTwoFingerTapped;
      state.justSwiped = justSwiped;
      state.swipeDirection = swipeDirection;
      state.pinchActive = pinchActive;
      state.pinchDistance = pinchDistance;
      state.pinchDelta = pinchDelta;
      state.pinchScale = pinchScale;
      state.secondFinger.active = t2Active;
      state.secondFinger.justTouched = justTouched2;
      state.secondFinger.justReleased = justReleased2;
      state.secondFinger.x = t2Active ? t2X : prev2X;
      state.secondFinger.y = t2Active ? t2Y : prev2Y;
      state.secondFinger.dx = dx2;
      state.secondFinger.dy = dy2;
      state.clicked = clicked;
      state.justClicked = justClicked;
      return state;
    },

    getState(): TouchpadGestureState {
      return state;
    },

    reset(): void {
      prev1Active = false;
      prev2Active = false;
      prevPinchActive = false;
      prevClicked = false;
      hadSecondDuringTouch = false;
      lastTapAt = -1e9;
      lastNowMs = 0;
      vx = 0;
      vy = 0;
      state.fingerCount = 0;
      state.active = false;
      state.justTouched = false;
      state.justReleased = false;
      state.dx = 0;
      state.dy = 0;
      state.totalDx = 0;
      state.totalDy = 0;
      state.vx = 0;
      state.vy = 0;
      state.speed = 0;
      state.justTapped = false;
      state.justDoubleTapped = false;
      state.justTwoFingerTapped = false;
      state.justSwiped = false;
      state.swipeDirection = 'none';
      state.pinchActive = false;
      state.pinchDistance = 0;
      state.pinchDelta = 0;
      state.pinchScale = 1;
      state.secondFinger.active = false;
      state.secondFinger.justTouched = false;
      state.secondFinger.justReleased = false;
      state.secondFinger.dx = 0;
      state.secondFinger.dy = 0;
      state.clicked = false;
      state.justClicked = false;
    },
  };
}
