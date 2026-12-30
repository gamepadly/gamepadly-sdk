import type { ButtonName, GamepadMappingRule } from './index.js';

export const SWITCH2_PRO_PID = 0x2069;

// Physical positions in the 21-button USB Pro report (0x09). The unified report
// (0x05) uses a different bit order, even for the D-pad and the two grip buttons.
export const proButtons: ButtonName[] = [
  'cross', 'circle', 'square', 'triangle', 'r1', 'r2Btn', 'options', 'r3',
  'down', 'right', 'left', 'up', 'l1', 'l2Btn', 'create', 'l3',
  'ps', 'touchpadClick', 'paddleR', 'paddleL', 'c',
];

const rawLayout: GamepadMappingRule = {
  match: () => true,
  buttons: Object.fromEntries(proButtons.map((name, i) => [name, i])),
  axes: { ly: { index: 1, invert: true }, ry: { index: 3, invert: true } },
  triggers: { l2: { button: 13 }, r2: { button: 5 } },
};
const sparseLayout: GamepadMappingRule = {
  ...rawLayout,
  // Some browsers preserve HID usage gaps for X, Y, Rx, Rz.
  axes: { ...rawLayout.axes, rx: 3, ry: { index: 5, invert: true } },
};

export function switch2GamepadLayout(pad: Pick<Gamepad, 'mapping' | 'buttons' | 'axes'>): GamepadMappingRule | undefined {
  if (pad.mapping !== '' || pad.buttons.length !== 21) return;
  if (pad.axes.length === 4) return rawLayout;
  if (pad.axes.length === 6) return sparseLayout;
}
