import type { TriggerEffectSpec } from '../hid/index.js';

export type TriggerWriteTarget = 'both' | 'left' | 'right';

export interface TriggerHidAdapter {
  setTriggers(left?: TriggerEffectSpec, right?: TriggerEffectSpec): Promise<boolean>;
  resetTriggers(): Promise<boolean>;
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
  private inFlightNonOff = 0;
  private uncertainTriggerState = false;
  private rumbleActive = false;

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

  public markRumbleActive(): void {
    this.rumbleActive = true;
  }

  public async applyPreset(
    hid: TriggerHidAdapter,
    target: TriggerWriteTarget,
    presetId: string,
    spec: TriggerEffectSpec
  ): Promise<TriggerApplyResult> {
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
        ok = await hid.setTriggers(spec, spec);
      } else if (target === 'left') {
        ok = await hid.setTriggers(spec, undefined);
      } else {
        ok = await hid.setTriggers(undefined, spec);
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
    const stale = !(leftIsLatest && rightIsLatest);

    if (!this.mounted) {
      // Unmounted while write was in-flight: issue a follow-up reset if a non-off write
      // landed/threw, or if an "off" write failed while prior resistance was active.
      if ((!isOff && (ok || threw)) || (isOff && !ok && hadActiveBefore)) {
        void hid.resetTriggers().catch(() => {});
      }
      return {
        ok,
        stale,
        unmounted: true,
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

  public cleanupOnUnmount(hid: TriggerHidAdapter): boolean {
    this.mounted = false;
    if (!this.needsCleanup) return false;
    this.confirmedLeft = 'off';
    this.confirmedRight = 'off';
    this.uncertainTriggerState = false;
    this.rumbleActive = false;
    void hid.resetTriggers().catch(() => {});
    return true;
  }

  public cleanupOnSlotChange(hid: TriggerHidAdapter): boolean {
    if (!this.needsCleanup) return false;
    this.pendingLeftSeq += 1;
    this.pendingRightSeq += 1;
    this.confirmedLeft = 'off';
    this.confirmedRight = 'off';
    this.uncertainTriggerState = false;
    this.rumbleActive = false;
    void hid.resetTriggers().catch(() => {});
    return true;
  }
}
