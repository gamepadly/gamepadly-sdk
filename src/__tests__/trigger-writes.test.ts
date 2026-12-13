import { describe, expect, it, vi } from 'vitest';
import { TriggerFeedbackController, type TriggerEffectSpec, type TriggerHidAdapter } from '../index.js';

const OFF: TriggerEffectSpec = { type: 'off' };
const WEAPON: TriggerEffectSpec = { type: 'weapon', startZone: 2, endZone: 5, strength: 8 };
const SLOPE: TriggerEffectSpec = { type: 'slope', startZone: 1, endZone: 9, startStrength: 1, endStrength: 8 };

function createMockHid(
  impl: (left?: TriggerEffectSpec, right?: TriggerEffectSpec) => Promise<boolean>
) {
  const setTriggers = vi.fn(impl);
  const resetTriggers = vi.fn(async () => true);
  const hid: TriggerHidAdapter = { setTriggers, resetTriggers };
  return { hid, setTriggers, resetTriggers };
}

describe('TriggerFeedbackController', () => {
  it('retains cleanup responsibility and previous preset when switching to another preset fails (returns false)', async () => {
    let call = 0;
    const { hid, resetTriggers } = createMockHid(async () => {
      call += 1;
      return call === 1; // 1st write (weapon) succeeds, 2nd write (slope) returns false
    });

    const ctrl = new TriggerFeedbackController();
    const first = await ctrl.applyPreset(hid, 'both', 'weapon', WEAPON);
    expect(first.ok).toBe(true);
    expect(first.leftPreset).toBe('weapon');
    expect(first.needsReset).toBe(true);

    const second = await ctrl.applyPreset(hid, 'both', 'slope', SLOPE);
    expect(second.ok).toBe(false);
    expect(second.hadActiveBefore).toBe(true);
    expect(second.hadActiveTargetBefore).toBe(true);
    expect(second.leftPreset).toBe('weapon');
    expect(second.rightPreset).toBe('weapon');
    expect(second.needsReset).toBe(true);
    expect(ctrl.needsCleanup).toBe(true);

    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
  });

  it('retains cleanup responsibility when switching presets throws (HID write rejected)', async () => {
    let call = 0;
    const { hid, resetTriggers } = createMockHid(async () => {
      call += 1;
      if (call === 2) throw new Error('HID sendReport failed');
      return true;
    });

    const ctrl = new TriggerFeedbackController();
    await ctrl.applyPreset(hid, 'both', 'weapon', WEAPON);

    const failed = await ctrl.applyPreset(hid, 'both', 'slope', SLOPE);
    expect(failed.ok).toBe(false);
    expect(failed.leftPreset).toBe('weapon');
    expect(failed.needsReset).toBe(true);

    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
  });

  it('retains cleanup responsibility and reports failure when clicking Off fails (false or rejected)', async () => {
    for (const mode of ['false', 'reject'] as const) {
      let call = 0;
      const { hid, resetTriggers } = createMockHid(async () => {
        call += 1;
        if (call === 1) return true;
        if (mode === 'reject') throw new Error('device busy');
        return false;
      });

      const ctrl = new TriggerFeedbackController();
      await ctrl.applyPreset(hid, 'both', 'weapon', WEAPON);

      const offRes = await ctrl.applyPreset(hid, 'both', 'off', OFF);
      expect(offRes.ok).toBe(false);
      expect(offRes.hadActiveBefore).toBe(true);
      expect(offRes.leftPreset).toBe('weapon');
      expect(offRes.rightPreset).toBe('weapon');
      expect(offRes.needsReset).toBe(true);
      expect(ctrl.needsCleanup).toBe(true);

      expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
      expect(resetTriggers).toHaveBeenCalledTimes(1);
    }
  });

  it('clears cleanup responsibility only after Off is confirmed successful', async () => {
    const { hid, resetTriggers } = createMockHid(async () => true);
    const ctrl = new TriggerFeedbackController();

    await ctrl.applyPreset(hid, 'both', 'weapon', WEAPON);
    expect(ctrl.needsCleanup).toBe(true);

    const offRes = await ctrl.applyPreset(hid, 'both', 'off', OFF);
    expect(offRes.ok).toBe(true);
    expect(offRes.leftPreset).toBe('off');
    expect(offRes.rightPreset).toBe('off');
    expect(offRes.needsReset).toBe(false);

    expect(ctrl.cleanupOnUnmount(hid)).toBe(false);
    expect(resetTriggers).toHaveBeenCalledTimes(0);
  });

  it('tracks independent L2 and R2 presets and target-specific active state', async () => {
    let shouldFail = false;
    const { hid, resetTriggers } = createMockHid(async () => !shouldFail);
    const ctrl = new TriggerFeedbackController();

    // Enable L2 only
    const l2On = await ctrl.applyPreset(hid, 'left', 'weapon', WEAPON);
    expect(l2On.ok).toBe(true);
    expect(l2On.leftPreset).toBe('weapon');
    expect(l2On.rightPreset).toBe('off');

    // Attempt R2 preset that fails: L2 is active overall, but R2 itself was off
    shouldFail = true;
    const r2Fail = await ctrl.applyPreset(hid, 'right', 'slope', SLOPE);
    expect(r2Fail.ok).toBe(false);
    expect(r2Fail.hadActiveBefore).toBe(true);
    expect(r2Fail.hadActiveTargetBefore).toBe(false);
    expect(r2Fail.leftPreset).toBe('weapon');
    expect(r2Fail.rightPreset).toBe('off');

    // Enable R2 successfully
    shouldFail = false;
    await ctrl.applyPreset(hid, 'right', 'slope', SLOPE);

    // Clear L2 succeeds, but R2 is still active so cleanup must remain required
    const l2Off = await ctrl.applyPreset(hid, 'left', 'off', OFF);
    expect(l2Off.ok).toBe(true);
    expect(l2Off.leftPreset).toBe('off');
    expect(l2Off.rightPreset).toBe('slope');
    expect(l2Off.needsReset).toBe(true);

    // Clear R2 fails -> R2 stays 'slope' and unmount resets hardware
    shouldFail = true;
    const r2OffFail = await ctrl.applyPreset(hid, 'right', 'off', OFF);
    expect(r2OffFail.ok).toBe(false);
    expect(r2OffFail.hadActiveTargetBefore).toBe(true);
    expect(r2OffFail.rightPreset).toBe('slope');
    expect(r2OffFail.needsReset).toBe(true);

    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
  });

  it('resets hardware when unmounting while an Off or non-Off write is in-flight', async () => {
    let resolveWrite!: (v: boolean) => void;
    const { hid, resetTriggers } = createMockHid(
      () =>
        new Promise<boolean>((resolve) => {
          resolveWrite = resolve;
        })
    );

    const ctrl = new TriggerFeedbackController();
    const pending = ctrl.applyPreset(hid, 'both', 'weapon', WEAPON);
    expect(ctrl.needsCleanup).toBe(true);

    // Unmount before the in-flight weapon write finishes
    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);

    // When the late weapon write resolves true, a follow-up reset ensures hardware is not left stiff
    resolveWrite(true);
    const res = await pending;
    expect(res.unmounted).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(2);
  });

  it('still cleans up on unmount if a stale non-off write completes after a faster Off write', async () => {
    const resolvers: Array<(v: boolean) => void> = [];
    const { hid, resetTriggers } = createMockHid(
      () =>
        new Promise<boolean>((resolve) => {
          resolvers.push(resolve);
        })
    );

    const ctrl = new TriggerFeedbackController();
    const slowWeapon = ctrl.applyPreset(hid, 'both', 'weapon', WEAPON);
    const fastOff = ctrl.applyPreset(hid, 'both', 'off', OFF);

    // Fast Off resolves first
    resolvers[1](true);
    const offRes = await fastOff;
    expect(offRes.ok).toBe(true);
    expect(offRes.stale).toBe(false);

    // Slow Weapon finishes later on the wire -> stale, so uncertainTriggerState keeps cleanup active
    resolvers[0](true);
    const weaponRes = await slowWeapon;
    expect(weaponRes.stale).toBe(true);
    expect(ctrl.needsCleanup).toBe(true);

    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
  });

  it('preserves rumble cleanup even if DualSense Off is confirmed', async () => {
    const { hid, resetTriggers } = createMockHid(async () => true);
    const ctrl = new TriggerFeedbackController();

    ctrl.markRumbleActive();
    await ctrl.applyPreset(hid, 'both', 'off', OFF);
    expect(ctrl.needsCleanup).toBe(true);

    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
  });

  it('routes trigger writes and slot-change cleanup strictly to the active slotId', async () => {
    const setTriggers = vi.fn(async () => true);
    const resetTriggers = vi.fn(async () => true);
    const hid: TriggerHidAdapter = { setTriggers, resetTriggers };
    const ctrl = new TriggerFeedbackController();

    await ctrl.applyPreset(hid, 'both', 'weapon', WEAPON, 'hid-1');
    expect(setTriggers).toHaveBeenCalledWith(WEAPON, WEAPON, 'hid-1');

    // Switching away from hid-1 resets ONLY hid-1 (either explicit previousSlotId or tracked lastSlotId)
    expect(ctrl.cleanupOnSlotChange(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
    expect(resetTriggers).toHaveBeenLastCalledWith('hid-1');

    // Applying a preset on hid-2 and unmounting resets ONLY hid-2
    await ctrl.applyPreset(hid, 'left', 'slope', SLOPE, 'hid-2');
    expect(setTriggers).toHaveBeenLastCalledWith(SLOPE, undefined, 'hid-2');
    expect(ctrl.cleanupOnUnmount(hid)).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(2);
    expect(resetTriggers).toHaveBeenLastCalledWith('hid-2');
  });

  it('issues follow-up resetTriggers(oldSlot) without polluting new slot when an in-flight write resolves after cleanupOnSlotChange', async () => {
    let resolveHid1!: (ok: boolean) => void;
    const setTriggers = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveHid1 = resolve;
        })
    );
    const resetTriggers = vi.fn(async () => true);
    const hid: TriggerHidAdapter = { setTriggers, resetTriggers };
    const ctrl = new TriggerFeedbackController();

    const pending = ctrl.applyPreset(hid, 'both', 'weapon', WEAPON, 'hid-1');
    expect(ctrl.cleanupOnSlotChange(hid, 'hid-1')).toBe(true);
    expect(resetTriggers).toHaveBeenCalledTimes(1);
    expect(resetTriggers).toHaveBeenLastCalledWith('hid-1');

    // Late write for departed hid-1 resolves true -> must send follow-up resetTriggers('hid-1')
    // and must NOT taint the newly active slot with uncertainTriggerState
    resolveHid1(true);
    const res = await pending;
    expect(res.stale).toBe(true);
    expect(res.unmounted).toBe(false);
    expect(resetTriggers).toHaveBeenCalledTimes(2);
    expect(resetTriggers).toHaveBeenLastCalledWith('hid-1');
    expect(ctrl.needsCleanup).toBe(false);
  });
});
