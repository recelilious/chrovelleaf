// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Collection} from '@react-spectrum/s2/ActionMenu';
import {ListView, ListViewItem} from '@react-spectrum/s2/ListView';
import {Text} from '@react-spectrum/s2/Text';
import '@react-spectrum/s2/page.css';

const items = [{id: 'a', name: 'Alpha'}, {id: 'b', name: 'Bravo'}];

function Fixture() {
  const [pair, setPair] = React.useState([false, false]);
  window.setTwinKeys = setPair;
  return <>
    <button>Copy</button>
    {['Left collection', 'Right collection'].map((name, index) => (
      <div key={name} style={{width: 300, height: 100}}>
        <ListView aria-label={name} selectionMode="multiple" selectedKeys={pair[index] ? ['a'] : []}>
          <Collection items={items}>{item => (
            <ListViewItem id={item.id} textValue={item.name}>
              <Text slot="label">{item.name}</Text>
            </ListViewItem>
          )}</Collection>
        </ListView>
      </div>
    ))}
  </>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
