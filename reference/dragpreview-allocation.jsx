import React from 'react';
import {createRoot} from 'react-dom/client';
import {DragPreview} from '@react-spectrum/s2/DragPreview';
import {Text} from '@react-spectrum/s2/Text';

const scenarios = ['natural', 'direct', 'fixed-narrow', 'fixed-equal', 'fixed-six',
  'fixed-wide', 'layout-narrow', 'layout-equal', 'layout-wide'];
const label = 'Transfer sample.txt';

function Fixture() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const card = coarse ? 250 : 200;
  const widths = {narrow: card - 32, equal: card, six: card + 6, wide: 288};
  return scenarios.flatMap((scenario, group) => [false, true].map((stack, kind) => {
    const index = group * 2 + kind;
    const [mode, size] = scenario.split('-');
    const width = widths[size] ?? 'max-content';
    const name = scenario + (stack ? '-stack' : '-single');
    const tile = {position: 'absolute', left: 64 + index % 3 * 360,
      top: 16 + Math.floor(index / 3) * 82, width: 312, height: 76};
    const host = {display: mode === 'layout' ? 'grid' : 'block',
      gridTemplateColumns: mode === 'layout' ? width + 'px' : undefined,
      position: 'absolute', left: 0, top: 0,
      right: mode === 'direct' ? 0 : undefined,
      isolation: 'isolate', width: mode === 'direct' ? 'auto' : width};
    const items = [{'text/plain': label}];
    if (stack) items.push({'text/plain': 'Photo.png'});
    return <div key={name} style={tile}>
      <div data-preview={name} style={host}>
        <DragPreview items={items}>
          <Text slot="label">{label}</Text>
          {stack && <Text slot="description">2 selected documents</Text>}
        </DragPreview>
      </div>
    </div>;
  }));
}
createRoot(document.getElementById('app')).render(<Fixture />);
