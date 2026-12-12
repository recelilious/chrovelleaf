// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {flushSync} from 'react-dom';
import {Picker, PickerItem, useAsyncList} from '@react-spectrum/s2';

const requests = new Map();
const events = [];

function load({cursor, signal}) {
  const id = cursor ?? 'initial';
  if (requests.has(id)) throw new Error('Already pending: ' + id);
  events.push(['fetch', id]);
  return new Promise(resolve => requests.set(id, {resolve, signal}));
}

function Options({items, loadingState, loadMore, disabled, hidden}) {
  const [key, setKey] = React.useState('b');
  return <div hidden={hidden}>
    <Picker label="Destination" isDisabled={disabled} selectedKey={key} items={items}
      disabledKeys={['disabled']} loadingState={loadingState} onLoadMore={loadMore}
      onSelectionChange={value => {
        setKey(value);
        events.push(['selection', value]);
      }}>
      {item => <PickerItem id={item.id}>{item.label}</PickerItem>}
    </Picker>
  </div>;
}

export function PickerAsyncFixture({raw}) {
  const [disabled, setDisabled] = React.useState(false);
  const [hidden, setHidden] = React.useState(false);
  window.pickerPaging = {
    events,
    setPresentation(disabled, hidden) {
      flushSync(() => { setDisabled(disabled); setHidden(hidden); });
    },
    pending: id => requests.has(id),
    aborted: id => requests.get(id)?.signal.aborted ?? false,
    release(id, items, cursor) {
      const request = requests.get(id);
      if (!request) throw new Error('Missing request: ' + id);
      requests.delete(id);
      request.resolve({items, cursor});
    },
  };

  return raw ? <RawPicker disabled={disabled} hidden={hidden} />
    : <AsyncPicker disabled={disabled} hidden={hidden} />;
}

function RawPicker(presentation) {
  const [state, setState] = React.useState('idle');
  const [items, setItems] = React.useState([]);
  window.pickerPaging.patch = (next, rows) => flushSync(() => {
    setState(next);
    if (rows) setItems(rows);
  });
  return <Options {...presentation} items={items} loadingState={state}
    loadMore={() => events.push(['intent'])} />;
}

function AsyncPicker(presentation) {
  const list = useAsyncList({load});
  window.pickerPaging.reload = list.reload;
  return <Options {...presentation} items={list.items} loadingState={list.loadingState}
    loadMore={() => {
      events.push(['intent']);
      list.loadMore();
    }} />;
}
