// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Provider, SegmentedControl, SegmentedControlItem, ToggleButton, ToggleButtonGroup} from '@react-spectrum/s2';

const app = createRoot(document.getElementById('app'));
const children = ['A', 'B', 'C'];
const events = [];

function Sample() {
  const [single, setSingle] = useState(['A']);
  const [multiple, setMultiple] = useState(['A', 'C']);
  const [mode, setMode] = useState('single');
  const [orientation, setOrientation] = useState('horizontal');
  const [disabled, setDisabled] = useState(false);
  window.updateGroup = (field, value) => flushSync(() => ({
    single: setSingle, mode: setMode, orientation: setOrientation, disabled: setDisabled,
  })[field](value));
  const toggles = () => children.map(key => <ToggleButton key={key} id={key} isDisabled={key === 'C'}>{key}</ToggleButton>);
  return <Provider>
    <button id="before">Before</button>
    <ToggleButtonGroup aria-label="Switchable toggles" orientation={orientation} selectionMode={mode} isDisabled={disabled || undefined}
      disallowEmptySelection selectedKeys={mode === 'single' ? single : multiple}
      onSelectionChange={keys => {
        events.push([...keys]);
        (mode === 'single' ? setSingle : setMultiple)([...keys]);
      }}>
      {toggles()}
    </ToggleButtonGroup>
    <button id="after">After</button>
    <ToggleButtonGroup aria-label="Multiple comparison" selectionMode="multiple" defaultSelectedKeys={['A', 'C']}>
      {toggles()}
    </ToggleButtonGroup>
    <SegmentedControl aria-label="Segment comparison" defaultSelectedKey="B">
      {children.map(key => <SegmentedControlItem key={key} id={key} isDisabled={key === 'C'}>{key}</SegmentedControlItem>)}
    </SegmentedControl>
  </Provider>;
}

window.takeGroupEvents = () => events.splice(0);
flushSync(() => app.render(<Sample/>));
