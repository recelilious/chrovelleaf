import React from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '@react-spectrum/s2/Button';
import {Divider} from '@react-spectrum/s2/Divider';
import '@react-spectrum/s2/page.css';

createRoot(document.getElementById('app')).render(
  <main>
    <Divider id="regular" />
    <Divider id="white" size="L" staticColor="white" />
    <Divider id="black" size="S" staticColor="black" />
    <div style={{height: 24, display: 'flex'}}>
      <Divider id="vertical" orientation="vertical" staticColor="auto" />
    </div>
    <Button id="contrast-button" fillStyle="outline">Contrast</Button>
  </main>
);
