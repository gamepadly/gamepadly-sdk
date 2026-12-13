import type { TriggerEffectSpec } from '../hid/index.js';

export type TriggerWriteTarget = 'both' | 'left' | 'right';

export interface TriggerHidAdapter {
  setTriggers(left?: TriggerEffectSpec, right?: TriggerEffectSpec, slotId?: string): Promise<boolean>;
  resetTriggers(slotId?: string): Promise<boolean>;
}

export interface TriggerApplyResult {
  ok: boolean;
  stale: boolean;
  unmounted: boolean;
  hadActiveBefore: boolean;
  hadActiveTargetBefore: boolean;
  leftPreset: string;
  rightPreset: string;
  needsReset: boolean;
}

/**
 * Tracks DualSense adaptive-trigger preset writes and cleanup responsibility so
 * failed preset switches, failed "Off" clears, rapid clicks, or mid-write unmounts
 * never drop the obligation to call `hid.resetTriggers()` on teardown.
 */
export class TriggerFeedbackController {
  private mounted = true;
  private confirmedLeft = 'off';
  private confirmedRight = 'off';
  private pendingLeftSeq = 0;
  private pendingRightSeq = 0;
  private slotGeneration = 0;
  private inFlightNonOff = 0;
  private uncertainTriggerState = false;
  private rumbleActive = false;
  private lastSlotId: string | undefined = undefined;

  public get leftPreset(): string {
    return this.confirmedLeft;
  }

  public get rightPreset(): string {
    return this.confirmedRight;
  }

  public get hasActiveTrigger(): boolean {
    return (
      this.confirmedLeft !== 'off' ||
      this.confirmedRight !== 'off' ||
      this.inFlightNonOff > 0 ||
      this.uncertainTriggerState
    );
  }

  public get needsCleanup(): boolean {
    return this.hasActiveTrigger || this.rumbleActive;
  }

  public markMounted(): void {
    this.mounted = true;
  }

  public markRumbleActive(slotId?: string): void {
    this.rumbleActive = true;
    if (slotId !== undefined) this.lastSlotId = slotId;
  }

  public async applyPreset(
    hid: TriggerHidAdapter,
    target: TriggerWriteTarget,
    presetId: string,
    spec: TriggerEffectSpec,
    slotId?: string
  ): Promise<TriggerApplyResult> {
    if (slotId !== undefined) this.lastSlotId = slotId;
    const mySlotGen = this.slotGeneration;
    const isOff = presetId === 'off';
    const hadActiveBefore = this.hasActiveTrigger;
    const hadActiveTargetBefore =
      this.uncertainTriggerState ||
      (target === 'left'
        ? this.confirmedLeft !== 'off'
        : target === 'right'
          ? this.confirmedRight !== 'off'
          : this.confirmedLeft !== 'off' || this.confirmedRight !== 'off');
    const leftSeq = target === 'left' || target === 'both' ? ++this.pendingLeftSeq : 0;
    const rightSeq = target === 'right' || target === 'both' ? ++this.pendingRightSeq : 0;

    if (!isOff) {
      this.inFlightNonOff += 1;
    }

    let ok = false;
    let threw = false;
    try {
      if (target === 'both') {
        ok = await hid.setTriggers(spec, spec, slotId);
      } else if (target === 'left') {
        ok = await hid.setTriggers(spec, undefined, slotId);
      } else {
        ok = await hid.setTriggers(undefined, spec, slotId);
      }
    } catch {
      ok = false;
      threw = true;
    } finally {
      if (!isOff) {
        this.inFlightNonOff = Math.max(0, this.inFlightNonOff - 1);
      }
    }

    const leftIsLatest = target === 'right' || leftSeq === this.pendingLeftSeq;
    const rightIsLatest = target === 'left' || rightSeq === this.pendingRightSeq;
    const slotChanged = mySlotGen !== this.slotGeneration;
    const stale = slotChanged || !(leftIsLatest && rightIsLatest);

    if (!this.mounted || slotChanged) {
      // Unmounted or switched away to another slot while write was in-flight: issue a follow-up reset
      // strictly on the departed slotId so it is never left stiff, without polluting the new slot's state.
      if ((!isOff && (ok || threw)) || (isOff && !ok && hadActiveBefore)) {
        void hid.resetTriggers(slotId).catch(() => {});
      }
      return {
        ok,
        stale,
        unmounted: !this.mounted,
        hadActiveBefore,
        hadActiveTargetBefore,
        leftPreset: this.confirmedLeft,
        rightPreset: this.confirmedRight,
        needsReset: this.needsCleanup,
      };
    }

    if (ok) {
      if (stale) {
        // An older non-off write completed after a newer command (such as an "off" clear).
        // Retain cleanup obligation because hardware may now hold that late resistance.
        if (!isOff) {
          this.uncertainTriggerState = true;
        }
      } else {
        if (target === 'left' || target === 'both') this.confirmedLeft = presetId;
        if (target === 'right' || target === 'both') this.confirmedRight = presetId;
        if (
          this.confirmedLeft === 'off' &&
          this.confirmedRight === 'off' &&
          this.inFlightNonOff === 0
        ) {
          this.uncertainTriggerState = false;
        }
      }
    } else if (threw && !isOff) {
      // Bus write rejected mid-flight: preserve cleanup responsibility defensively.
      this.uncertainTriggerState = true;
    }

    return {
      ok,
      stale,
      unmounted: false,
      hadActiveBefore,
      hadActiveTargetBefore,
      leftPreset: this.confirmedLeft,
      rightPreset: this.confirmedRight,
      needsReset: this.needsCleanup,
    };
  }

  public cleanupOnUnmount(hid: TriggerHidAdapter, slotId?: string): boolean {
    this.mounted = false;
    if (!this.needsCleanup) return false;
    const targetSlot = slotId ?? this.lastSlotId;
    this.confirmedLeft = 'off';
    this.confirmedRight = 'off';
    this.uncertainTriggerState = false;
    this.rumbleActive = false;
    this.lastSlotId = undefined;
    void hid.resetTriggers(targetSlot).catch(() => {});
    return true;
  }

  public cleanupOnSlotChange(hid: TriggerHidAdapter, previousSlotId?: string): boolean {
    const targetSlot = previousSlotId ?? this.lastSlotId;
    this.slotGeneration += 1;
    this.lastSlotId = undefined;
    if (!this.needsCleanup) return false;
    this.pendingLeftSeq += 1;
    this.pendingRightSeq += 1;
    this.confirmedLeft = 'off';
    this.confirmedRight = 'off';
    this.uncertainTriggerState = false;
    this.rumbleActive = false;
    void hid.resetTriggers(targetSlot).catch(() => {});
    return true;
  }
}
