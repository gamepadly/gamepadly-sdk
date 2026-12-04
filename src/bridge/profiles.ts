import type { TriggerEffectSpec } from '../hid/index.js';
import type { ButtonInput } from '../input/buttons.js';
import type { TactilePresetId, TriggerPresetId } from '../haptics/presets.js';
import type { HapticPulseSpec } from '../haptics/router.js';

export type BridgeSourceInput =
  | ButtonInput
  | 'l2'
  | 'r2'
  | 'lx+'
  | 'lx-'
  | 'ly+'
  | 'ly-'
  | 'rx+'
  | 'rx-'
  | 'ry+'
  | 'ry-';

export interface KeyMappingRule {
  /** Keyboard `event.code` (e.g. `'Space'`, `'ArrowLeft'`, `'KeyZ'`). */
  code: string;
  /** Optional `event.key` override (inferred automatically from `code` if omitted). */
  key?: string;
  /** Optional legacy `keyCode` override for older H5 games (inferred automatically if omitted). */
  keyCode?: number;
  /** Analog threshold (0..1) for triggers/sticks. Default 0.45. */
  threshold?: number;
  /** Optional key repeat interval (ms) while held (useful for puzzle/grid games like Tetris or 2048). */
  repeatMs?: number;
  /** Initial delay (ms) before key repeat begins. Default 220. */
  repeatDelayMs?: number;
  /** Optional haptic preset or pulse fired when this binding is pressed. */
  hapticOnPress?: TactilePresetId | HapticPulseSpec;
  /** Optional stereo pan (-1..+1) for `hapticOnPress` preset. */
  hapticPan?: number;
}

export interface VirtualPointerConfig {
  /** Which stick moves the virtual cursor. Default `'right'`. */
  stick?: 'left' | 'right';
  /** Cursor speed in CSS pixels per second at full stick deflection. Default 680. */
  speedPxPerSec?: number;
  /** Stick deadzone (0..1). Default 0.14. */
  deadzone?: number;
  /** Controller input triggering primary click/drag (`pointerdown`/`mousedown`). Default `'r2'`. */
  clickButton?: BridgeSourceInput;
  /** Optional secondary click button (`button: 2`). Default `'l2'`. */
  secondaryClickButton?: BridgeSourceInput;
  /** Optional haptic feedback when clicking with the virtual pointer. */
  hapticOnClick?: TactilePresetId | HapticPulseSpec;
}

export interface BridgeProfile {
  name: string;
  /** Map of controller inputs -> keyboard keys (or arrays of keys). */
  keys: Partial<Record<BridgeSourceInput, string | KeyMappingRule | Array<string | KeyMappingRule>>>;
  /** Optional virtual pointer / aiming cursor driven by an analog stick. */
  pointer?: VirtualPointerConfig;
  /** Optional DualSense adaptive trigger presets automatically applied while bridge is active. */
  triggers?: {
    left?: TriggerPresetId | TriggerEffectSpec;
    right?: TriggerPresetId | TriggerEffectSpec;
  };
}

export type BuiltinBridgeProfileId = 'platformer' | 'arcade-4way' | 'racing' | 'twin-stick';

export const BUILTIN_BRIDGE_PROFILES: Record<BuiltinBridgeProfileId, BridgeProfile> = {
  platformer: {
    name: 'Platformer (WASD / Arrows + Space Jump)',
    keys: {
      left: 'ArrowLeft',
      right: 'ArrowRight',
      up: 'ArrowUp',
      down: 'ArrowDown',
      'lx-': 'ArrowLeft',
      'lx+': 'ArrowRight',
      'ly-': 'ArrowUp',
      'ly+': 'ArrowDown',
      cross: { code: 'Space', hapticOnPress: 'click' },
      square: { code: 'KeyZ', hapticOnPress: 'recoil', hapticPan: 0.4 },
      circle: { code: 'KeyX', hapticOnPress: 'click' },
      r2: { code: 'ShiftLeft', hapticOnPress: 'boost', hapticPan: 0.6 },
      options: 'Escape',
    },
    triggers: {
      right: 'soft_wall',
    },
  },

  'arcade-4way': {
    name: 'Arcade 4-Way (Grid / Puzzle / Snake / Tetris)',
    keys: {
      left: { code: 'ArrowLeft', repeatMs: 120, hapticOnPress: 'ratchet', hapticPan: -0.5 },
      right: { code: 'ArrowRight', repeatMs: 120, hapticOnPress: 'ratchet', hapticPan: 0.5 },
      up: { code: 'ArrowUp', repeatMs: 120, hapticOnPress: 'ratchet' },
      down: { code: 'ArrowDown', repeatMs: 90, hapticOnPress: 'ratchet' },
      'lx-': { code: 'ArrowLeft', repeatMs: 140, hapticOnPress: 'ratchet', hapticPan: -0.5 },
      'lx+': { code: 'ArrowRight', repeatMs: 140, hapticOnPress: 'ratchet', hapticPan: 0.5 },
      'ly-': { code: 'ArrowUp', repeatMs: 140, hapticOnPress: 'ratchet' },
      'ly+': { code: 'ArrowDown', repeatMs: 100, hapticOnPress: 'ratchet' },
      cross: { code: 'Space', hapticOnPress: 'click' },
      circle: 'Escape',
      options: 'Enter',
    },
  },

  racing: {
    name: 'Racing (Steer + R2 Gas / L2 ABS Brake)',
    keys: {
      left: 'ArrowLeft',
      right: 'ArrowRight',
      'lx-': { code: 'ArrowLeft', threshold: 0.25 },
      'lx+': { code: 'ArrowRight', threshold: 0.25 },
      r2: { code: 'ArrowUp', threshold: 0.2 },
      l2: { code: 'ArrowDown', threshold: 0.2 },
      cross: { code: 'Space', hapticOnPress: 'boost' },
      square: { code: 'ShiftLeft', hapticOnPress: 'ratchet' },
      options: 'Escape',
    },
    triggers: {
      left: 'abs',
      right: 'bow',
    },
  },

  'twin-stick': {
    name: 'Twin-Stick Shooter (Left Stick Move + Right Stick Aim + R2 Fire)',
    keys: {
      'lx-': 'KeyA',
      'lx+': 'KeyD',
      'ly-': 'KeyW',
      'ly+': 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      up: 'KeyW',
      down: 'KeyS',
      cross: { code: 'Space', hapticOnPress: 'click' },
      square: { code: 'KeyR', hapticOnPress: 'ratchet' },
      options: 'Escape',
    },
    pointer: {
      stick: 'right',
      speedPxPerSec: 720,
      deadzone: 0.14,
      clickButton: 'r2',
      secondaryClickButton: 'l2',
      hapticOnClick: 'recoil',
    },
    triggers: {
      left: 'precision_damp',
      right: 'weapon',
    },
  },
};
