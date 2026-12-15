import React from 'react';
import {createRoot} from 'react-dom/client';
import {DragPreview} from '@react-spectrum/s2/DragPreview';
import {Text} from '@react-spectrum/s2/Text';
import Checkmark from '@react-spectrum/s2/icons/Checkmark';

const cases = ['single', 'multiple', 'graphic', 'allocated-stack', 'wrap', 'truncate'];
const normal = 'Transfer sample.txt';
const long = 'A descriptive source label with more than one line and several words to wrap';

function Fixture() {
  return cases.map((name, index) => {
    const multi = name === 'multiple' || name === 'allocated-stack';
    const graphic = name === 'graphic' || name === 'allocated-stack';
    const label = name === 'wrap' || name === 'truncate' ? long : normal;
    const items = [{'text/plain': label}];
    if (multi) items.push({'text/plain': 'Photo.png'});
    const host = {
      position: 'absolute', isolation: 'isolate',
      left: 16 + index % 3 * 312, top: 16 + Math.floor(index / 3) * 192,
      width: name === 'allocated-stack' ? 288 : 'max-content',
      height: name === 'allocated-stack' ? 144 : 'auto',
    };
    return <div key={name} data-preview={name} style={host}>
      <DragPreview items={items} overflowMode={name === 'wrap' ? 'wrap' : 'truncate'}>
        {graphic && <Checkmark slot="icon" UNSAFE_style={{background: '#ec5795', color: 'transparent'}} />}
        <Text slot="label">{label}</Text>
        {multi && <Text slot="description">2 selected documents</Text>}
      </DragPreview>
    </div>;
  });
}
createRoot(document.getElementById('app')).render(<Fixture />);
