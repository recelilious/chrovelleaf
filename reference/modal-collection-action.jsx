// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ActionBar, ActionButton, Button, Content, Dialog, DialogTrigger, Heading, ListView, ListViewItem, Provider, Text} from '@react-spectrum/s2';

window.actions = {copy: 0, modal: 0, sibling: 0};

function Fixture() {
  const [selection, setSelection] = useState(new Set());
  window.selectOne = () => flushSync(() => setSelection(new Set(['0'])));
  return <Provider locale="en-US" colorScheme="light">
    <button id="select" onClick={window.selectOne}>Select one</button>
    <DialogTrigger>
      <Button id="modal-origin">Open collection modal</Button>
      <Dialog>{({close}) => <>
        <Heading slot="title">Collection modal</Heading>
        <Content>
          <Button id="modal-action" onPress={() => window.actions.modal++}>Modal action</Button>
          <Button id="modal-close" onPress={close}>Close collection modal</Button>
        </Content>
      </>}</Dialog>
    </DialogTrigger>
    <div id="host" style={{width: 384, margin: 20}}>
      <ListView aria-label="Collection items" selectionMode="multiple" selectionStyle="checkbox"
        selectedKeys={selection} onSelectionChange={setSelection} UNSAFE_style={{height: 220}}
        renderActionBar={() => <ActionBar id="bar">
          <ActionButton id="copy" onPress={() => window.actions.copy++}>Collection Copy</ActionButton>
        </ActionBar>}>
        {Array.from({length: 16}, (_, i) =>
          <ListViewItem key={i} id={String(i)} textValue={"Item " + (i + 1)}><Text>{"Item " + (i + 1)}</Text></ListViewItem>)}
      </ListView>
    </div>
  </Provider>;
}

const sibling = new URL(location.href).searchParams.has('sibling');
createRoot(document.querySelector('#app')).render(sibling ?
  <button onClick={() => window.actions.sibling++}>Sibling action</button> : <Fixture />);
