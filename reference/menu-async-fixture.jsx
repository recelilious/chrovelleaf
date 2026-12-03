// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {ComboBox, ComboBoxItem, Menu, MenuItem, SearchField, useAsyncList} from '@react-spectrum/s2';
import {Autocomplete} from '@react-spectrum/s2/Autocomplete';

const requests = new Map();
const events = [];
const filters = new Set(['a', 'ab', 'none', 'abc']);

window.asyncMenu = {
  events,
  pending(id) { return requests.has(id); },
  aborted(id) { return requests.get(id)?.signal.aborted ?? false; },
  release(id, items, cursor) {
    const request = requests.get(id);
    if (!request) throw new Error('No pending request ' + id);
    requests.delete(id);
    request.resolve({items, cursor});
  },
};

function load({filterText, cursor, signal}) {
  const id = cursor ?? (filterText || 'initial');
  if (requests.has(id)) throw new Error('Duplicate pending request ' + id);
  events.push(['request', id]);
  // Intentionally resolve even if superseded, as a service might do after cancellation.
  return new Promise(resolve => requests.set(id, {resolve, signal}));
}

export function AsyncMenuFixture({inline}) {
  const [query, setQuery] = React.useState('');
  const list = useAsyncList({load});
  React.useEffect(() => { window.asyncMenu.loadingState = list.loadingState; }, [list.loadingState]);
  function edit(value) {
    setQuery(value);
    if (filters.has(value) && list.filterText !== value) list.setFilterText(value);
  }
  const action = key => events.push(['action', key]);
  if (inline) return <Autocomplete inputValue={query} onInputChange={edit} disableAutoFocusFirst>
    <SearchField label="Async results" />
    <div style={{width: 192, maxHeight: 128, overflow: 'auto'}}>
      <Menu aria-label="Async options" items={list.items} loadingState={list.loadingState} onLoadMore={list.loadMore} onAction={action}>
        {item => <MenuItem id={item.id}>{item.label}</MenuItem>}
      </Menu>
    </div>
  </Autocomplete>;
  return <ComboBox label="Async results" inputValue={query} onInputChange={edit} items={list.items}
    loadingState={list.loadingState} onLoadMore={list.loadMore} onSelectionChange={key => key != null && action(key)}>
    {item => <ComboBoxItem id={item.id}>{item.label}</ComboBoxItem>}
  </ComboBox>;
}
