import React from 'react';
import {createRoot} from 'react-dom/client';
import {DragPreview} from '@react-spectrum/s2/DragPreview';
import {Text} from '@react-spectrum/s2/Text';

const modes = ['flow', 'preferred', 'shorter', 'taller'];
const scenarios = ['short-single', 'short-stack', 'wrapped-single', 'wrapped-stack'];
const longDescription = 'A selection of transfer documents with enough short words to wrap across several lines.';

function Fixture() {
  const card = matchMedia('(pointer: coarse)').matches ? 250 : 200;
  return modes.flatMap((mode, row) => scenarios.map((scenario, column) => {
    const wrapped = scenario.startsWith('wrapped');
    const stack = scenario.endsWith('stack');
    const name = mode + '-' + scenario;
    const items = [{'text/plain': 'Transfer sample.txt'}];
    if (stack) items.push({'text/plain': 'Photo.png'});
    const tile = {position: 'absolute', left: 16 + column * 296, top: 16 + row * 152,
      width: card, isolation: 'isolate'};
    const host = {position: 'relative', height: mode === 'shorter' ? 32 : mode === 'taller' ? 136 : 'auto'};
    const marker = {position: 'absolute', top: 0, width: 16, height: 1,
      left: card + 10, background: '#ec5795'};
    return <div key={name} style={tile}>
      <div data-preview={name} style={host}>
        <DragPreview items={items} overflowMode={wrapped ? 'wrap' : 'truncate'}>
          <Text slot="label">Transfer sample.txt</Text>
          {(stack || wrapped) && <Text slot="description">
            {wrapped ? longDescription : '2 selected documents'}
          </Text>}
        </DragPreview>
      </div>
      <div data-sibling={name} style={{position: "relative", height: 1}}><span data-marker style={marker} /></div>
    </div>;
  }));
}
createRoot(document.getElementById('app')).render(<Fixture />);
