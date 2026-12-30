export interface SlotMotionSample {
  id: string;
  /** Opposite Joy-Con halves are independent even when operated together. */
  joyConSide?: 'left' | 'right';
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

interface EvaluatedSample {
  sample: SlotMotionSample;
  prev: SlotAnchor;
  leftMag: number;
  rightMag: number;
  hasIntentionalInput: boolean;
  score: number;
}

const STICK_DELTA_THRESHOLD = 0.22;
const STICK_MIN_MAGNITUDE = 0.25;
const TRIGGER_DELTA_THRESHOLD = 0.25;
const TRIGGER_MIN_VALUE = 0.25;
const SWITCH_COOLDOWN_MS = 280;
const ACTIVE_SLOT_HOLD_MS = 500;
const MIRROR_CORRELATION_MS = 80;
const MIRROR_PAIR_TTL_MS = 30_000;

/**
 * Tracks multi-controller activity to:
 * 1. Auto-switch the active tester tab to whichever controller is intentionally operated.
 * 2. Detect intentional input on any controller (single or multi) to scroll the tester into view.
 * 3. Suppress ping-pong switching when a controller bridge exposes both a physical HID slot and a
 *    mirrored virtual slot (e.g. virtual XInput) firing in lockstep.
 * Ignores static stick drift, micro-noise, and stick spring-back to center.
 */
export class SlotAutoSwitcher {
  private anchors = new Map<string, SlotAnchor>();
  private lastIntentionalInputAt = new Map<string, number>();
  private correlatedPeers = new Map<string, Map<string, number>>();
  private cooldownUntil = 0;
  private activeHoldSlotId: string | null = null;
  private activeHoldUntil = 0;

  public notifyManualSelect(samples: SlotMotionSample[], now: number): void {
    this.reanchorAll(samples);
    this.cooldownUntil = now + SWITCH_COOLDOWN_MS;
    this.activeHoldSlotId = null;
    this.activeHoldUntil = 0;
  }

  public evaluate(
    samples: SlotMotionSample[],
    activeSlotId: string | null,
    now: number
  ): SlotActivityResult {
    this.pruneDisconnected(samples);

    if (samples.length === 0) {
      return { switchTo: null, triggeredSlotId: null };
    }

    const evaluated: EvaluatedSample[] = [];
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

      let score = 0;
      if (buttonPressed) {
        score = 10 + (sample.lastActivityAt - prev.lastActivityAt) * 1e-6;
      } else if (leftPush || rightPush || l2Push || r2Push) {
        score = Math.max(
          leftPush ? leftDelta : 0,
          rightPush ? rightDelta : 0,
          l2Push ? sample.l2 - prev.l2 : 0,
          r2Push ? sample.r2 - prev.r2 : 0
        );
      }

      evaluated.push({ sample, prev, leftMag, rightMag, hasIntentionalInput, score });
    }

    // Record intentional input timestamps and flag pairs firing within MIRROR_CORRELATION_MS.
    for (const { sample, hasIntentionalInput } of evaluated) {
      if (!hasIntentionalInput) continue;
      for (const other of samples) {
        if (other.id === sample.id) continue;
        if (sample.joyConSide && other.joyConSide && sample.joyConSide !== other.joyConSide) continue;
        const otherTime = this.lastIntentionalInputAt.get(other.id);
        if (otherTime === undefined) continue;
        const dt = now - otherTime;
        if (dt >= 0 && dt <= MIRROR_CORRELATION_MS) {
          this.markCorrelated(sample.id, other.id, now);
        }
      }
      this.lastIntentionalInputAt.set(sample.id, now);
    }

    let activeHadInput = false;
    let triggeredSlotId: string | null = null;

    for (const item of evaluated) {
      if (item.sample.id === activeSlotId || samples.length === 1) {
        if (item.hasIntentionalInput) {
          activeHadInput = true;
          triggeredSlotId = item.sample.id;
          this.anchors.set(item.sample.id, toAnchor(item.sample));
        } else {
          relaxAnchorTowardCenter(item.prev, item.sample, item.leftMag, item.rightMag);
        }
      }
    }

    if (activeHadInput) {
      if (activeSlotId !== null) {
        this.activeHoldSlotId = activeSlotId;
        this.activeHoldUntil = now + ACTIVE_SLOT_HOLD_MS;
      }
      // Re-anchor all slots so mirrored deltas do not queue up and trigger after release/hold.
      this.reanchorAll(samples);
      return { switchTo: null, triggeredSlotId };
    }

    const isActiveHeld =
      activeSlotId !== null &&
      this.activeHoldSlotId === activeSlotId &&
      now < this.activeHoldUntil;
    const inCooldown = now < this.cooldownUntil;

    let bestSwitchId: string | null = null;
    let bestSwitchScore = 0;

    for (const item of evaluated) {
      const { sample, prev, leftMag, rightMag, hasIntentionalInput, score } = item;
      if (sample.id === activeSlotId || samples.length === 1) {
        continue;
      }

      if (!hasIntentionalInput) {
        relaxAnchorTowardCenter(prev, sample, leftMag, rightMag);
        continue;
      }

      const suppressed =
        inCooldown ||
        isActiveHeld ||
        (activeSlotId !== null && this.isCorrelated(activeSlotId, sample.id, now));

      if (suppressed) {
        // Consume the suppressed input so it cannot linger and fire once hold/cooldown expires.
        this.anchors.set(sample.id, toAnchor(sample));
        continue;
      }

      if (score > bestSwitchScore) {
        bestSwitchScore = score;
        bestSwitchId = sample.id;
      }
    }

    if (bestSwitchId) {
      this.reanchorAll(samples);
      this.cooldownUntil = now + SWITCH_COOLDOWN_MS;
      this.activeHoldSlotId = null;
      this.activeHoldUntil = 0;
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

  private pruneDisconnected(samples: SlotMotionSample[]): void {
    const liveIds = new Set(samples.map((s) => s.id));
    for (const id of this.anchors.keys()) {
      if (!liveIds.has(id)) this.anchors.delete(id);
    }
    for (const id of this.lastIntentionalInputAt.keys()) {
      if (!liveIds.has(id)) this.lastIntentionalInputAt.delete(id);
    }
    for (const id of Array.from(this.correlatedPeers.keys())) {
      if (!liveIds.has(id)) this.clearCorrelationsFor(id);
    }
    if (this.activeHoldSlotId !== null && !liveIds.has(this.activeHoldSlotId)) {
      this.activeHoldSlotId = null;
      this.activeHoldUntil = 0;
    }
  }

  private markCorrelated(a: string, b: string, now: number): void {
    const expiresAt = now + MIRROR_PAIR_TTL_MS;
    this.setPeerExpiry(a, b, expiresAt);
    this.setPeerExpiry(b, a, expiresAt);
  }

  private setPeerExpiry(from: string, to: string, expiresAt: number): void {
    let peers = this.correlatedPeers.get(from);
    if (!peers) {
      peers = new Map<string, number>();
      this.correlatedPeers.set(from, peers);
    }
    const existing = peers.get(to);
    if (existing === undefined || expiresAt > existing) {
      peers.set(to, expiresAt);
    }
  }

  private isCorrelated(a: string, b: string, now: number): boolean {
    const expiresAt = this.correlatedPeers.get(a)?.get(b);
    if (expiresAt === undefined) return false;
    if (now >= expiresAt) {
      this.deletePeerEdge(a, b);
      this.deletePeerEdge(b, a);
      return false;
    }
    return true;
  }

  private deletePeerEdge(from: string, to: string): void {
    const peers = this.correlatedPeers.get(from);
    if (!peers) return;
    peers.delete(to);
    if (peers.size === 0) {
      this.correlatedPeers.delete(from);
    }
  }

  private clearCorrelationsFor(id: string): void {
    const peers = this.correlatedPeers.get(id);
    if (!peers) return;
    for (const peerId of peers.keys()) {
      this.deletePeerEdge(peerId, id);
    }
    this.correlatedPeers.delete(id);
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
