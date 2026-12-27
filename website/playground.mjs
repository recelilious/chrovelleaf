// SPDX-License-Identifier: Apache-2.0
// Reference: react-spectrum 064154814f6de5cd96968947b982431f8e6ff605,
// packages/dev/s2-docs/pages/s2/{Button,Switch,Divider}.mdx and
// packages/@react-spectrum/s2/src/{Button,Switch,Divider}.tsx.
const choice = (label, initial, options) => ({label, initial, options});
const staticColor = choice('Static color', '', {
  '': 'None', white: 'White', black: 'Black', auto: 'Auto'
});
const size = choice('Size', 'M', {S: 'S', M: 'M', L: 'L', XL: 'XL'});
const disabled = {label: 'Disabled', initial: false};

export const playgrounds = {
  Button: {
    children: {label: 'Label', initial: 'Save changes'},
    variant: choice('Variant', 'accent', {
      primary: 'Primary', secondary: 'Secondary', accent: 'Accent', negative: 'Negative',
      premium: 'Premium', genai: 'Generative AI'
    }),
    staticColor,
    fillStyle: choice('Fill style', 'fill', {fill: 'Fill', outline: 'Outline'}),
    size,
    isDisabled: disabled,
    isPending: {label: 'Pending', initial: false}
  },
  Switch: {
    children: {label: 'Label', initial: 'Auto-update'},
    size,
    description: {label: 'Description', initial: ''},
    isEmphasized: {label: 'Emphasized', initial: true},
    isDisabled: disabled
  },
  Divider: {
    size: choice('Size', 'M', {S: 'S', M: 'M', L: 'L'}),
    orientation: choice('Orientation', 'horizontal', {horizontal: 'Horizontal', vertical: 'Vertical'}),
    staticColor
  }
};

export const configureMessage = 'chrovelleaf:web-example-configure';
function configuredValue(control, value) {
  if (control.options) return typeof value === 'string' && Object.hasOwn(control.options, value);
  return typeof value === typeof control.initial;
}

export function exampleSettings(name, values = {}) {
  if (!Object.hasOwn(playgrounds, name)) return {};
  return Object.fromEntries(Object.entries(playgrounds[name]).map(([key, control]) => [
    key, configuredValue(control, values?.[key]) ? values[key] : control.initial
  ]));
}
