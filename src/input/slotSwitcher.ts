export interface SlotMotionSample {
  id: string;
  lastActivityAt: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
}

export interface SlotActivityResult {
  /** Non-null when an inactive controller was intentionally operated and should become active. */
  switchTo: string | null;
  /** Non-null whenever any controller (active or inactive) received intentional fresh input. */
  triggeredSlotId: string | null;
}

interface SlotAnchor {
  lastActivityAt: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
}

const STICK_DELTA_THRESHOLD = 0.22;
const STICK_MIN_MAGNITUDE = 0.25;
const TRIGGER_DELTA_THRESHOLD = 0.25;
const TRIGGER_MIN_VALUE = 0.25;
const SWITCH_COOLDOWN_MS = 280;

/**
 * Tracks multi-controller activity to:
 * 1. Auto-switch the active tester tab to whichever controller is intentionally operated.
 * 2. Detect intentional input on any controller (single or multi) to scroll the tester into view.
 * Ignores static stick drift, micro-noise, and stick spring-back to center.
 */
export class SlotAutoSwitcher {
  private anchors = new Map<string, SlotAnchor>();
  private cooldownUntil = 0;

  public notifyManualSelect(samples: SlotMotionSample[], now: number): void {
    this.reanchorAll(samples);
    this.cooldownUntil = now + SWITCH_COOLDOWN_MS;
  }

  public evaluate(
    samples: SlotMotionSample[],
    activeSlotId: string | null,
    now: number
  ): SlotActivityResult {
    const liveIds = new Set(samples.map((s) => s.id));
    for (const id of this.anchors.keys()) {
      if (!liveIds.has(id)) this.anchors.delete(id);
    }

    if (samples.length === 0) {
      return { switchTo: null, triggeredSlotId: null };
    }

    let bestSwitchId: string | null = null;
    let bestSwitchScore = 0;
    let triggeredSlotId: string | null = null;

    for (const sample of samples) {
      const prev = this.anchors.get(sample.id);
      if (!prev) {
        this.anchors.set(sample.id, toAnchor(sample));
        continue;
      }

      const buttonPressed = sample.lastActivityAt > prev.lastActivityAt;

      const leftMag = Math.hypot(sample.lx, sample.ly);
      const leftDelta = Math.hypot(sample.lx - prev.lx, sample.ly - prev.ly);
      const rightMag = Math.hypot(sample.rx, sample.ry);
      const rightDelta = Math.hypot(sample.rx - prev.rx, sample.ry - prev.ry);

      const leftPush = leftMag >= STICK_MIN_MAGNITUDE && leftDelta >= STICK_DELTA_THRESHOLD;
      const rightPush = rightMag >= STICK_MIN_MAGNITUDE && rightDelta >= STICK_DELTA_THRESHOLD;
      const l2Push = sample.l2 >= TRIGGER_MIN_VALUE && sample.l2 - prev.l2 >= TRIGGER_DELTA_THRESHOLD;
      const r2Push = sample.r2 >= TRIGGER_MIN_VALUE && sample.r2 - prev.r2 >= TRIGGER_DELTA_THRESHOLD;
      const hasIntentionalInput = buttonPressed || leftPush || rightPush || l2Push || r2Push;

      if (sample.id === activeSlotId || samples.length === 1) {
        if (hasIntentionalInput) {
          triggeredSlotId = sample.id;
          this.anchors.set(sample.id, toAnchor(sample));
        } else {
          relaxAnchorTowardCenter(prev, sample, leftMag, rightMag);
        }
        continue;
      }

      if (now < this.cooldownUntil) {
        if (!hasIntentionalInput) {
          relaxAnchorTowardCenter(prev, sample, leftMag, rightMag);
        }
        continue;
      }

      if (buttonPressed) {
        const score = 10 + (sample.lastActivityAt - prev.lastActivityAt) * 1e-6;
        if (score > bestSwitchScore) {
          bestSwitchScore = score;
          bestSwitchId = sample.id;
        }
      } else if (leftPush || rightPush || l2Push || r2Push) {
        const score = Math.max(
          leftPush ? leftDelta : 0,
          rightPush ? rightDelta : 0,
          l2Push ? sample.l2 - prev.l2 : 0,
          r2Push ? sample.r2 - prev.r2 : 0
        );
        if (score > bestSwitchScore) {
          bestSwitchScore = score;
          bestSwitchId = sample.id;
        }
      } else {
        relaxAnchorTowardCenter(prev, sample, leftMag, rightMag);
      }
    }

    if (bestSwitchId) {
      this.reanchorAll(samples);
      this.cooldownUntil = now + SWITCH_COOLDOWN_MS;
      return { switchTo: bestSwitchId, triggeredSlotId: bestSwitchId };
    }

    return { switchTo: null, triggeredSlotId };
  }

  public detectTargetSlot(
    samples: SlotMotionSample[],
    activeSlotId: string | null,
    now: number
  ): string | null {
    return this.evaluate(samples, activeSlotId, now).switchTo;
  }

  private reanchorAll(samples: SlotMotionSample[]): void {
    for (const s of samples) {
      this.anchors.set(s.id, toAnchor(s));
    }
  }
}

function relaxAnchorTowardCenter(
  prev: SlotAnchor,
  sample: SlotMotionSample,
  leftMag: number,
  rightMag: number
): void {
  if (leftMag < Math.hypot(prev.lx, prev.ly)) {
    prev.lx = sample.lx;
    prev.ly = sample.ly;
  }
  if (rightMag < Math.hypot(prev.rx, prev.ry)) {
    prev.rx = sample.rx;
    prev.ry = sample.ry;
  }
  if (sample.l2 < prev.l2) prev.l2 = sample.l2;
  if (sample.r2 < prev.r2) prev.r2 = sample.r2;
}

function toAnchor(s: SlotMotionSample): SlotAnchor {
  return {
    lastActivityAt: s.lastActivityAt,
    lx: s.lx,
    ly: s.ly,
    rx: s.rx,
    ry: s.ry,
    l2: s.l2,
    r2: s.r2,
  };
}
