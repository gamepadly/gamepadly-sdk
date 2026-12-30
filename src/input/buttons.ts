import type { ButtonName, ControllerBrand } from '../hid/index.js';

/**
 * Brand-neutral, position-based button names (the SDL / Unity Input System convention).
 * `south` is the bottom face button on every controller: Xbox A, PlayStation Cross, Nintendo B.
 */
export type ButtonAlias = 'south' | 'east' | 'west' | 'north' | 'select' | 'start' | 'home';

/** Any button name accepted by action maps and the key/mouse bridge. */
export type ButtonInput = ButtonName | ButtonAlias;

/** Position-based alias → SDK button name. SDK names follow the physical position, not the printed label. */
export const BUTTON_ALIASES: Readonly<Record<ButtonAlias, ButtonName>> = {
  south: 'cross',
  east: 'circle',
  west: 'square',
  north: 'triangle',
  select: 'create',
  start: 'options',
  home: 'ps',
};

/** Returns the SDK button name for a position-based alias, or the name itself when it is not an alias. */
export function resolveButtonName(name: ButtonInput): ButtonName;
export function resolveButtonName(name: string): string;
export function resolveButtonName(name: string): string {
  return Object.prototype.hasOwnProperty.call(BUTTON_ALIASES, name)
    ? BUTTON_ALIASES[name as ButtonAlias]
    : name;
}

type LabelFamily = 'xbox' | 'sony' | 'nintendo';

const LABELS: Record<ButtonName, Record<LabelFamily, string>> = {
  cross: { xbox: 'A', sony: 'Cross', nintendo: 'B' },
  circle: { xbox: 'B', sony: 'Circle', nintendo: 'A' },
  square: { xbox: 'X', sony: 'Square', nintendo: 'Y' },
  triangle: { xbox: 'Y', sony: 'Triangle', nintendo: 'X' },
  l1: { xbox: 'LB', sony: 'L1', nintendo: 'L' },
  r1: { xbox: 'RB', sony: 'R1', nintendo: 'R' },
  l2Btn: { xbox: 'LT', sony: 'L2', nintendo: 'ZL' },
  r2Btn: { xbox: 'RT', sony: 'R2', nintendo: 'ZR' },
  l3: { xbox: 'LS', sony: 'L3', nintendo: 'L Stick' },
  r3: { xbox: 'RS', sony: 'R3', nintendo: 'R Stick' },
  up: { xbox: 'D-pad Up', sony: 'D-pad Up', nintendo: 'D-pad Up' },
  down: { xbox: 'D-pad Down', sony: 'D-pad Down', nintendo: 'D-pad Down' },
  left: { xbox: 'D-pad Left', sony: 'D-pad Left', nintendo: 'D-pad Left' },
  right: { xbox: 'D-pad Right', sony: 'D-pad Right', nintendo: 'D-pad Right' },
  create: { xbox: 'View', sony: 'Create', nintendo: 'Minus' },
  options: { xbox: 'Menu', sony: 'Options', nintendo: 'Plus' },
  ps: { xbox: 'Guide', sony: 'Home', nintendo: 'Home' },
  touchpadClick: { xbox: 'Share', sony: 'Touchpad', nintendo: 'Capture' },
  mute: { xbox: 'Mute', sony: 'Mute', nintendo: 'Mute' },
  fnL: { xbox: 'Fn L', sony: 'Fn L', nintendo: 'Fn L' },
  fnR: { xbox: 'Fn R', sony: 'Fn R', nintendo: 'Fn R' },
  paddleL: { xbox: 'Paddle L', sony: 'Paddle L', nintendo: 'GL' },
  paddleR: { xbox: 'Paddle R', sony: 'Paddle R', nintendo: 'GR' },
  sl: { xbox: 'SL', sony: 'SL', nintendo: 'SL' },
  sr: { xbox: 'SR', sony: 'SR', nintendo: 'SR' },
  c: { xbox: 'C', sony: 'C', nintendo: 'C' },
};

/**
 * Human-readable label for on-screen prompts, matching what is printed on the player's controller.
 * Generic and unknown controllers use the Xbox-style labels most PC pads print (A/B/X/Y).
 * Plain text only: render your own icons if you want glyphs. Also accepts `'l2'` / `'r2'`; any other
 * string, such as a stick direction or a key code, is returned unchanged.
 *
 * @example getButtonLabel('south', hub.active.getCapabilities().identity.brand) // 'A' | 'Cross' | 'B'
 */
export function getButtonLabel(
  button: ButtonInput | 'l2' | 'r2' | (string & {}),
  brand: ControllerBrand
): string {
  const family: LabelFamily = brand === 'sony' ? 'sony' : brand === 'nintendo' ? 'nintendo' : 'xbox';
  const name = button === 'l2' ? 'l2Btn' : button === 'r2' ? 'r2Btn' : resolveButtonName(button);
  return (LABELS as Record<string, Record<LabelFamily, string> | undefined>)[name]?.[family] ?? button;
}
