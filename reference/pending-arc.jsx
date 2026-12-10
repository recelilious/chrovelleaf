import React from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {Button} from '@react-spectrum/s2/Button';
import '@react-spectrum/s2/page.css';

const controls = [
  [Button, 'button', ['S', 'M', 'L', 'XL']],
  [ActionButton, 'action', ['XS', 'S', 'M', 'L', 'XL']],
];
const palettes = [['regular'], ['white', '#303030'], ['black', '#f4f4f4']];
const app = createRoot(document.getElementById('app'));
const counts = {};

function Fixture({pending}) {
  return <main style={{display: 'grid', gridTemplateColumns: 'repeat(9, 80px)', gridAutoRows: '76px'}}>
    {palettes.flatMap(([palette, surface]) => controls.flatMap(([Control, type, sizes]) => sizes.map(size => {
      const id = `${palette}-${type}-${size.toLowerCase()}`;
      return <div className="sample" key={id} style={{display: 'grid', placeItems: 'center', backgroundColor: surface}}>
        <Control id={id} isPending={pending} size={size} staticColor={surface ? palette : undefined}
          onPress={() => { counts[id] = (counts[id] ?? 0) + 1; }}>A</Control>
      </div>;
    })))}
  </main>;
}

window.pendingArcSet = pending => flushSync(() => app.render(<Fixture pending={pending}/>));
window.pendingArcCounts = counts;
window.pendingArcSet(false);
