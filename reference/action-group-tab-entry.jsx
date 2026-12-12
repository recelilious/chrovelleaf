// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {ActionButton, ActionButtonGroup, Provider, SegmentedControl, SegmentedControlItem,
  ToggleButton, ToggleButtonGroup} from '@react-spectrum/s2';

const app = createRoot(document.getElementById('app'));
let current;
let generation = 0;
const events = [];
const recordPress = key => events.push('press:' + key);
const recordSelection = key => events.push('selection:' + key);

function Sample({settings, items}) {
  const {kind, rtl, vertical, disabled, selected} = settings;
  const label = kind + ' fixture';
  let group;
  if (kind === 'action') {
    group = <ActionButtonGroup aria-label={label} orientation={vertical ? 'vertical' : 'horizontal'} isDisabled={disabled || undefined}>
      {items.map(({key, disabled, pending}) => <ActionButton key={key} id={key} isDisabled={disabled || undefined}
        isPending={pending} onPress={() => recordPress(key)}>{key}</ActionButton>)}
    </ActionButtonGroup>;
  } else if (kind === 'segment') {
    group = <SegmentedControl aria-label={label} isDisabled={disabled || undefined} defaultSelectedKey={selected || undefined}
      onSelectionChange={recordSelection}>
      {items.map(({key, disabled}) => <SegmentedControlItem key={key} id={key} isDisabled={disabled || undefined}>{key}</SegmentedControlItem>)}
    </SegmentedControl>;
  } else {
    group = <ToggleButtonGroup aria-label={label} orientation={vertical ? 'vertical' : 'horizontal'} isDisabled={disabled || undefined}
      selectionMode={kind} defaultSelectedKeys={selected ? [selected] : undefined}
      onSelectionChange={keys => recordSelection([...keys].join(','))}>
      {items.map(({key, disabled}) => <ToggleButton key={key} id={key} isDisabled={disabled || undefined}
        onPress={() => recordPress(key)}>{key}</ToggleButton>)}
    </ToggleButtonGroup>;
  }
  return <Provider locale={rtl ? 'ar-AE' : 'en-US'}>
    <button id="before">before</button>
    <div id="group">{group}</div>
    <button id="after">after</button>
  </Provider>;
}

function render() {
  flushSync(() => app.render(<Sample key={generation} {...current} />));
}

window.resetSample = (settings, items) => {
  events.length = 0;
  current = {settings, items};
  generation++;
  render();
};
window.updateSample = items => { current.items = items; render(); };
window.readSample = () => {
  const focused = document.activeElement;
  return {
    focused: focused?.id || (focused?.closest('#group') ? focused.textContent.trim() : ''),
    events: events.splice(0),
    selected: [...document.querySelectorAll('#group [aria-checked="true"], #group [aria-pressed="true"]')]
      .map(node => node.id || node.textContent.trim()),
  };
};
