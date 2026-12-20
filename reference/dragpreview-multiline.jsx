import React from 'react';
import {createRoot} from 'react-dom/client';
import {DragPreview} from '@react-spectrum/s2/DragPreview';
import {Text} from '@react-spectrum/s2/Text';

function Fixture() {
  const card = matchMedia('(pointer: coarse)').matches ? 250 : 200;
  return window.multilineCases.trim().split(/\r?\n/).map((line, index) => {
    const [name, slot, stack, count, word] = line.split('|');
    const text = Array(Number(count)).fill(word).join(' ');
    const tile = {position: 'absolute', left: 16 + index % 4 * 272,
      top: 12 + Math.floor(index / 4) * 184, width: card, isolation: 'isolate'};
    const marker = {position: 'absolute', top: 0, left: card + 10,
      width: 8, height: 1, background: '#ec5795'};
    const items = [{'text/plain': 'ID'}];
    if (stack === 'stack') items.push({'text/plain': 'ID'});
    return <div key={name} style={tile}>
      <div data-preview={name}>
        <DragPreview items={items} overflowMode="wrap">
          <Text slot="label">{slot === 'label' ? text : 'ID'}</Text>
          {slot === 'description' && <Text slot="description">{text}</Text>}
        </DragPreview>
      </div>
      <div data-sibling style={{position: 'relative', height: 1}}><span data-marker style={marker} /></div>
    </div>;
  });
}
createRoot(document.getElementById('app')).render(<Fixture />);
