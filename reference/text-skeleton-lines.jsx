import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Provider, Skeleton, Text} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const initial = {
  width: 158,
  direction: 'ltr',
  lineHeight: 28,
  copy: 'Bright red leaves drift past the garden gate.',
  align: 'start',
  mode: 'wrap',
  loading: true,
  dark: false,
};
function Fixture() {
  const [sample, setSample] = useState(initial);
  window.updateSkeletonText = fields => setSample({...initial, ...fields});
  return <Provider colorScheme={sample.dark ? 'dark' : 'light'}>
    <div id="box" dir={sample.direction} style={{
      width: sample.width, position: 'absolute', top: 20, left: 20,
      font: `20px/${sample.lineHeight}px Arial`, textAlign: sample.align,
      whiteSpace: sample.mode === 'elide' ? 'nowrap' : sample.copy.includes('\n') ? 'pre-wrap' : 'normal',
      overflowWrap: sample.mode === 'character' ? 'anywhere' : 'normal',
      overflow: 'hidden', textOverflow: sample.mode === 'elide' ? 'ellipsis' : 'clip'
    }}>
      <Skeleton isLoading={sample.loading}><Text id="copy">{sample.copy}</Text></Skeleton>
    </div>
  </Provider>;
}

createRoot(document.getElementById('fixture')).render(<Fixture/>);
