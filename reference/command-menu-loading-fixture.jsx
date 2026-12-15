// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {flushSync} from 'react-dom';
import {ActionButton, Menu, MenuItem, MenuTrigger} from '@react-spectrum/s2';

export function CommandMenuLoadingFixture({standalone, scroll, size, raw}) {
  const [state, setState] = React.useState({phase: 'loading', rows: [], paging: raw});
  const events = React.useRef([]).current;
  const record = (type, value) => events.push({type, value, at: performance.now()});
  window.commandMenuLoading = {
    events,
    patch(phase, rows, paging) {
      flushSync(() => setState({phase, rows, paging}));
      record('patch', phase);
    },
  };
  const menu = <Menu size={size} aria-label="Commands" items={state.rows} loadingState={state.phase}
    UNSAFE_style={standalone ? undefined : {width: 220}}
    onLoadMore={state.paging ? () => record('intent', state.phase) : undefined}
    onAction={key => record('action', key)}>
    {row => <MenuItem id={row.id} isDisabled={row.disabled} textValue={row.label}>{row.label}</MenuItem>}
  </Menu>;
  return <>
    <ActionButton>Before</ActionButton>
    {standalone
      ? <div id="command-scroll" style={{width: 220, ...(scroll ? {overflowY: 'auto', maxHeight: 250} : {})}}>{menu}</div>
      : <MenuTrigger onOpenChange={open => record('open', open)}>
        <ActionButton>Actions</ActionButton>
        {menu}
      </MenuTrigger>}
    <ActionButton>After</ActionButton>
  </>;
}
