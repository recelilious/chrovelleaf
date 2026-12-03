import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ActionBar, ActionButton, ListView, ListViewItem, Provider, Text} from '@react-spectrum/s2';

const mode = new URL(location.href).searchParams.get('mode');
window.trace = [];
const log = (...values) => window.trace.push(values);
function Fixture() {
  const [keys, setKeys] = useState(new Set());
  const [origin, setOrigin] = useState(true);
  window.setSelection = state => flushSync(() => setKeys(state === 'all' ? state : new Set(state)));
  window.removeOrigin = () => flushSync(() => setOrigin(false));
  const bar = props => <ActionBar id="bar" {...props}>
    <ActionButton id="copy" onPress={() => log('copy')}>Copy</ActionButton>
  </ActionBar>;
  return <Provider colorScheme="light" locale="en-US">
    <button id="before">Before</button>
    {origin && <button id="origin" onClick={() => setKeys(new Set(['0']))}>Select one</button>}
    <div id="host" className={mode === 'standalone' ? 'standalone-host' : undefined}>
      {mode === 'standalone'
        ? bar({selectedItemCount: keys === 'all' ? keys : keys.size,
          onClearSelection: () => { log('clear'); setKeys(new Set()); }})
        : <ListView aria-label="Items" selectionMode="multiple" selectionStyle="checkbox"
            selectedKeys={keys} onSelectionChange={value => {
              log('selection', value === 'all' ? 'all' : [...value]); setKeys(value);
            }} renderActionBar={() => bar()} UNSAFE_style={{height: 220}}>
          {Array.from({length: 16}, (_, i) => <ListViewItem key={i} id={String(i)} textValue={`Item ${i + 1}`}>
            <Text>{`Item ${i + 1}`}</Text>
          </ListViewItem>)}
        </ListView>}
    </div>
    <button id="after">After</button>
  </Provider>;
}
createRoot(document.querySelector('#app')).render(<Fixture />);
