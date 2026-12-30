import type { ButtonName, ControllerIdentity, UnifiedInputState } from './index.js';

// The two generations use opposite PID ordering.
export const joyConPids = [0x2006, 0x2007, 0x2067, 0x2066];

export function joyConIdentity(productId?: number, name = '') {
  let index = productId === undefined ? -1 : joyConPids.indexOf(productId);
  if (productId === undefined) {
    const match = /joy-?con\s*(2)?\s*\(?([lr])(?:eft|ight)?\b/.exec(name);
    if (match && !/\+|pair|grip/.test(name)) {
      index = (match[1] || name.includes('switch 2') ? 2 : 0) + Number(match[2] === 'r');
    }
  }
  if (index < 0) return;
  const joyCon: NonNullable<ControllerIdentity['joyCon']> = {
    generation: index >= 2 ? 2 : 1,
    side: index % 2 ? 'right' : 'left',
  };
  return {
    model: 'joycon' as const,
    productId: joyConPids[index],
    displayName: `Nintendo Joy-Con${index >= 2 ? ' 2' : ''} (${index % 2 ? 'R' : 'L'})`,
    joyCon,
  };
}

// In native 0x07 / 0x08 order, skipping reserved bits. Common to Gamepad and WebHID.
export const leftButtons: ButtonName[] = ['down', 'right', 'left', 'up', 'l1', 'l2Btn', 'create', 'l3', 'touchpadClick', 'sr', 'sl'];
export const rightButtons: ButtonName[] = ['cross', 'circle', 'square', 'triangle', 'r1', 'r2Btn', 'options', 'r3', 'ps', 'sr', 'sl', 'c'];
export const nativeBits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 14, 15, 12];

export const unifiedRight = [2, 3, 0, 1, 6, 7, 9, 10, 12, 4, 5, 14];

// Windows retains the last values for each report ID. Track the changing
// group per connection so a held button cannot leak across SDL mode changes.
export interface JoyConReports {
  mask: number;
  axes: number[];
  unified: boolean;
}

const simpleLeft = [-1, -1, -1, -1, 4, 6, 8, 10, 13, 15, 14];
const simpleRight = [0, 1, 2, 3, 5, 7, 9, 11, 12, 15, 14];
// Chromium rotates a single first-generation Joy-Con for horizontal play.
// Restore the physical controls and upright axes used by the HID reports.
const horizontalLeft = [1, 3, 0, 2, 8, 6, 9, 10, 16, 5, 4];
const horizontalRight = [2, 0, 3, 1, 8, 7, 9, 10, 16, 5, 4];

export function readJoyConGamepad(
  pad: Pick<Gamepad, 'axes' | 'buttons' | 'mapping'>,
  out: UnifiedInputState,
  session: { reports?: JoyConReports },
): boolean {
  const { generation, side } = out.identity.joyCon!;
  const right = side === 'right';
  const { axes, buttons, mapping } = pad;
  let indices: number[];
  let x = axes[0], y = axes[1];
  let hat = -1;
  let offset = 0;
  if (generation === 2 && right && mapping === '' && buttons.length === 32 && axes.length === 4) {
    const prev = session.reports ??= { mask: 0, axes: [0, 0, 0, 0], unified: false };
    const mask = buttons.reduce((bits, button, i) => button.pressed ? bits | (1 << i) : bits, 0);
    const changed = mask ^ prev.mask;
    if ((changed >>> 16) || axes[2] !== prev.axes[2] || axes[3] !== prev.axes[3]) prev.unified = true;
    else if (changed || x !== prev.axes[0] || y !== prev.axes[1]) prev.unified = false;
    prev.mask = mask;
    for (let i = 0; i < 4; i++) prev.axes[i] = axes[i];
    indices = prev.unified ? unifiedRight : nativeBits;
    if (prev.unified) {
      offset = 16;
      x = axes[2];
      y = axes[3];
    }
    y = -y;
  } else if (generation === 2 && mapping === '' && buttons.length === 16 && axes.length === 2) {
    indices = nativeBits;
    y = -y;
  } else if (generation === 1 && mapping === 'standard' && buttons.length === 17 && axes.length === 2) {
    indices = right ? horizontalRight : horizontalLeft;
    x = right ? axes[1] : -axes[1];
    y = right ? -axes[0] : axes[0];
  } else if (generation === 1 && mapping === '' && buttons.length === 16 && (axes.length === 5 || axes.length === 10)) {
    indices = right ? simpleRight : simpleLeft;
    // Simple report 0x3f has X, Y, Z, Rz, Hat. Windows can preserve HID usage gaps.
    if (right) {
      x = axes[2];
      y = axes[axes.length === 10 ? 5 : 3];
    } else {
      const v = axes[axes.length - 1];
      if (v >= -1 && v <= 1) hat = Math.round((v + 1) * 3.5);
    }
  } else {
    return false;
  }

  // The active Gamepad buffer can be reused across sides and controller models.
  for (const key of Object.keys(out.buttons) as ButtonName[]) out.buttons[key] = false;
  const keys = right ? rightButtons : leftButtons;
  // Only the second-generation right controller has a C button.
  for (let i = 0; i < Math.min(keys.length, indices.length); i++) {
    out.buttons[keys[i]] = Boolean(buttons[offset + indices[i]]?.pressed);
  }
  if (hat >= 0) {
    out.buttons.up = hat === 7 || hat <= 1;
    out.buttons.right = hat >= 1 && hat <= 3;
    out.buttons.down = hat >= 3 && hat <= 5;
    out.buttons.left = hat >= 5 && hat <= 7;
  }
  out.l2 = Number(out.buttons.l2Btn);
  out.r2 = Number(out.buttons.r2Btn);
  const clamp = (v: number) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
  out.lx = right ? 0 : clamp(x);
  out.ly = right ? 0 : clamp(y);
  out.rx = right ? clamp(x) : 0;
  out.ry = right ? clamp(y) : 0;
  return true;
}
