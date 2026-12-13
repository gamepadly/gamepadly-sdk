import { GYRO_NORM_DEG_PER_SEC, type UnifiedInputState } from '../hid/index.js';

const DEFAULT_GYRO_SCALE_RAD_PER_SEC = (GYRO_NORM_DEG_PER_SEC * Math.PI) / 180;

export type FlickDirection = 'none' | 'up' | 'down' | 'left' | 'right';

export interface MotionTrackerOptions {
  /**
   * Complementary filter weight on integrated gyroscope vs gravity accelerometer (`0..1`).
   * Higher values feel snappier with less linear-acceleration wobble; lower values self-level faster.
   * Default `0.94`.
   */
  gyroWeight?: number;
  /**
   * Maps normalized `input.gyro.{x,y,z}` (`1.0 = 500 °/s`, full scale `±4.0`) to radians/sec.
   * Default `~8.727` rad/s (`GYRO_NORM_DEG_PER_SEC * Math.PI / 180`).
   */
  gyroScaleRadPerSec?: number;
  /**
   * Angle in radians mapped to `pitchNorm = ±1` / `rollNorm = ±1`.
   * Default `Math.PI / 4` (45 degrees).
   */
  fullTiltRad?: number;
  /** Combined impulse threshold triggering `justFlicked`. Default `0.62`. */
  flickThreshold?: number;
  /** Minimum cooldown (ms) between consecutive `justFlicked` events. Default `320`. */
  flickCooldownMs?: number;
  /** Shake energy decay rate per second. Default `2.4`. */
  shakeDecay?: number;
  /** Threshold (`0..1`) above which `shaking` is true. Default `0.35`. */
  shakeThreshold?: number;
}

export interface MotionState {
  /** True once connected IMU data (non-zero accel or gyro) has been observed. */
  active: boolean;
  /** Calibrated pitch angle in radians (nose up positive, relative to `recenter()`). */
  pitch: number;
  /** Calibrated roll angle in radians (tilted right positive, relative to `recenter()`). */
  roll: number;
  /** Integrated relative yaw angle in radians (relative to `recenter()`). */
  yaw: number;
  /** Normalized pitch tilt (`-1..1` at ±`fullTiltRad`). */
  pitchNorm: number;
  /** Normalized roll tilt (`-1..1` at ±`fullTiltRad`). */
  rollNorm: number;
  /** Instantaneous angular speed magnitude (`hypot(gyro.x, gyro.y, gyro.z)`). */
  angularSpeed: number;
  /** Gravity-removed high-pass linear acceleration magnitude. */
  linearAccelDelta: number;
  /** Smoothed continuous shaking energy (`0..1`). */
  shakeIntensity: number;
  /** True when `shakeIntensity >= shakeThreshold`. */
  shaking: boolean;
  /** Single-frame rising edge triggered on a brisk wrist flick (casting, throwing, whipping). */
  justFlicked: boolean;
  /** Dominant direction of the latest flick (`'none'` when `justFlicked` is false). */
  flickDirection: FlickDirection;
}

export interface MotionTracker {
  /** Advances the complementary filter and gesture detectors with the latest controller state. */
  update(input: UnifiedInputState, dtSec?: number, nowMs?: number): MotionState;
  /** Returns the latest computed motion pose and gesture snapshot. */
  getState(): MotionState;
  /** Zeroes the current physical controller orientation as the neutral `(pitch=0, roll=0, yaw=0)` pose. */
  recenter(): void;
  /** Resets all calibration offsets, filters, and gesture history. */
  reset(): void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Fuses canonical 6-axis gyroscope + accelerometer readings (PS5 DualSense / Switch Pro)
 * into drift-compensated `pitch / roll / yaw` angles plus ready-to-use `shake` and `flick` gestures.
 */
export function createMotionTracker(options: MotionTrackerOptions = {}): MotionTracker {
  const gyroWeight = clamp(options.gyroWeight ?? 0.94, 0, 0.995);
  const gyroScale = Math.max(0.5, options.gyroScaleRadPerSec ?? DEFAULT_GYRO_SCALE_RAD_PER_SEC);
  const fullTiltRad = Math.max(0.2, options.fullTiltRad ?? Math.PI / 4);
  const flickThreshold = Math.max(0.15, options.flickThreshold ?? 0.62);
  const flickCooldownMs = Math.max(80, options.flickCooldownMs ?? 320);
  const shakeDecay = Math.max(0.2, options.shakeDecay ?? 2.4);
  const shakeThreshold = clamp(options.shakeThreshold ?? 0.35, 0.05, 0.95);

  let initialized = false;
  let active = false;
  let rawPitch = 0;
  let rawRoll = 0;
  let rawYaw = 0;
  let zeroPitch = 0;
  let zeroRoll = 0;
  let zeroYaw = 0;

  let gravX = 0;
  let gravY = 1;
  let gravZ = 0;
  let shakeIntensity = 0;
  let lastFlickAt = -1e9;
  let lastNowMs = 0;

  const state: MotionState = {
    active: false,
    pitch: 0,
    roll: 0,
    yaw: 0,
    pitchNorm: 0,
    rollNorm: 0,
    angularSpeed: 0,
    linearAccelDelta: 0,
    shakeIntensity: 0,
    shaking: false,
    justFlicked: false,
    flickDirection: 'none',
  };

  function writePose() {
    const pitch = clamp(rawPitch - zeroPitch, -Math.PI / 2, Math.PI / 2);
    const roll = clamp(rawRoll - zeroRoll, -Math.PI / 2, Math.PI / 2);
    const yaw = rawYaw - zeroYaw;
    state.active = active;
    state.pitch = pitch;
    state.roll = roll;
    state.yaw = yaw;
    state.pitchNorm = clamp(pitch / fullTiltRad, -1, 1);
    state.rollNorm = clamp(roll / fullTiltRad, -1, 1);
  }

  return {
    update(
      input: UnifiedInputState,
      dtSec?: number,
      nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    ): MotionState {
      const dt =
        dtSec !== undefined
          ? clamp(dtSec, 0.001, 0.1)
          : lastNowMs > 0
            ? clamp((nowMs - lastNowMs) / 1000, 0.001, 0.1)
            : 1 / 60;
      lastNowMs = nowMs;

      const { gx, gy, gz, ax, ay, az } = {
        gx: input.gyro.x,
        gy: input.gyro.y,
        gz: input.gyro.z,
        ax: input.accel.x,
        ay: input.accel.y,
        az: input.accel.z,
      };
      const accelMag = Math.hypot(ax, ay, az);
      const angularSpeed = Math.hypot(gx, gy, gz);
      const hasSignal = input.connected && (accelMag > 0.02 || angularSpeed > 0.002);

      if (!hasSignal) {
        active = false;
        shakeIntensity = Math.max(0, shakeIntensity - shakeDecay * dt);
        state.active = false;
        state.angularSpeed = 0;
        state.linearAccelDelta = 0;
        state.shakeIntensity = shakeIntensity;
        state.shaking = shakeIntensity >= shakeThreshold;
        state.justFlicked = false;
        state.flickDirection = 'none';
        return state;
      }

      active = true;

      // Gravity-derived tilt angles (resting flat has gravity along +Y)
      const accelRoll = Math.atan2(-ax, Math.hypot(ay, az) || 1e-4);
      const accelPitch = Math.atan2(az, Math.hypot(ax, ay) || 1e-4);

      if (!initialized) {
        initialized = true;
        rawPitch = accelPitch;
        rawRoll = accelRoll;
        rawYaw = 0;
        gravX = ax;
        gravY = ay;
        gravZ = az;
      } else {
        // Complementary filter: short-term gyro integration + long-term gravity drift anchor
        // Canonical SDL3/DualSense frame has +Z toward player, so CW roll (tilt right) is -gyro.z.
        const alpha = accelMag > 0.45 && accelMag < 1.65 ? gyroWeight : 0.99;
        rawPitch = alpha * (rawPitch + gx * gyroScale * dt) + (1 - alpha) * accelPitch;
        rawRoll = alpha * (rawRoll - gz * gyroScale * dt) + (1 - alpha) * accelRoll;
        // Deadzone tiny yaw gyro bias so resting yaw stays steady
        const yawRate = Math.abs(gy) > 0.012 ? gy : 0;
        rawYaw += yawRate * gyroScale * dt;
      }

      // High-pass gravity removal for linear shake / impulse detection
      const gravAlpha = 0.84;
      gravX = gravAlpha * gravX + (1 - gravAlpha) * ax;
      gravY = gravAlpha * gravY + (1 - gravAlpha) * ay;
      gravZ = gravAlpha * gravZ + (1 - gravAlpha) * az;
      const linX = ax - gravX;
      const linY = ay - gravY;
      const linZ = az - gravZ;
      const linearDelta = Math.hypot(linX, linY, linZ);

      // Shake intensity blends sustained linear + angular agitation
      const rawAgitation = clamp((linearDelta * 1.15 + angularSpeed * 0.72 - 0.12) * 1.35, 0, 1);
      if (rawAgitation > shakeIntensity) {
        shakeIntensity = Math.min(1, shakeIntensity + (rawAgitation - shakeIntensity) * Math.min(1, dt * 16));
      } else {
        shakeIntensity = Math.max(0, shakeIntensity - shakeDecay * dt);
      }

      // Brisk wrist flick edge detection with directional classification
      const flickImpulse = angularSpeed * 0.85 + linearDelta * 0.55;
      let justFlicked = false;
      let flickDirection: FlickDirection = 'none';
      if (flickImpulse >= flickThreshold && nowMs - lastFlickAt >= flickCooldownMs) {
        lastFlickAt = nowMs;
        justFlicked = true;
        const absPitch = Math.abs(gx) + Math.abs(linY) * 0.6;
        const absSide = Math.abs(gy) + Math.abs(gz) * 0.7 + Math.abs(linX) * 0.6;
        if (absPitch >= absSide) {
          flickDirection = gx + linY * 0.5 >= 0 ? 'up' : 'down';
        } else {
          flickDirection = gy + gz * 0.5 - linX * 0.4 >= 0 ? 'right' : 'left';
        }
      }

      writePose();
      state.angularSpeed = angularSpeed;
      state.linearAccelDelta = linearDelta;
      state.shakeIntensity = shakeIntensity;
      state.shaking = shakeIntensity >= shakeThreshold;
      state.justFlicked = justFlicked;
      state.flickDirection = flickDirection;
      return state;
    },

    getState(): MotionState {
      return state;
    },

    recenter(): void {
      zeroPitch = rawPitch;
      zeroRoll = rawRoll;
      zeroYaw = rawYaw;
      writePose();
    },

    reset(): void {
      initialized = false;
      active = false;
      rawPitch = 0;
      rawRoll = 0;
      rawYaw = 0;
      zeroPitch = 0;
      zeroRoll = 0;
      zeroYaw = 0;
      gravX = 0;
      gravY = 1;
      gravZ = 0;
      shakeIntensity = 0;
      lastFlickAt = -1e9;
      lastNowMs = 0;
      state.active = false;
      state.pitch = 0;
      state.roll = 0;
      state.yaw = 0;
      state.pitchNorm = 0;
      state.rollNorm = 0;
      state.angularSpeed = 0;
      state.linearAccelDelta = 0;
      state.shakeIntensity = 0;
      state.shaking = false;
      state.justFlicked = false;
      state.flickDirection = 'none';
    },
  };
}
