// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Provider, SegmentedControl, SegmentedControlItem, ToggleButton, ToggleButtonGroup} from '@react-spectrum/s2';

const app = createRoot(document.getElementById('app'));
const children = ['A', 'B', 'C'];
const events = [];
const params = new URLSearchParams(location.search);
const segmentProbe = params.has('segment');

function Sample() {
  const [single, setSingle] = useState(['A']);
  const [multiple, setMultiple] = useState(['A', 'C']);
  const [mode, setMode] = useState('single');
  const [orientation, setOrientation] = useState('horizontal');
  const [disabled, setDisabled] = useState(false);
  const [segment, setSegment] = useState('A');
  const [includeC, setIncludeC] = useState(true);
  const [renameB, setRenameB] = useState(false);
  const [rtl, setRtl] = useState(false);
  window.updateGroup = (field, value) => flushSync(() => ({
    single: setSingle, mode: setMode, orientation: setOrientation, disabled: setDisabled,
    segment: setSegment, includeC: setIncludeC, renameB: setRenameB, rtl: setRtl,
  })[field](value));
  const toggles = () => children.map(key => <ToggleButton key={key} id={key} isDisabled={key === 'C'}>{key}</ToggleButton>);
  return <Provider locale={rtl ? 'ar-AE' : 'en-US'}>
    <button id="before">Before</button>
    <ToggleButtonGroup aria-label="Switchable toggles" orientation={orientation} selectionMode={mode}
      isDisabled={!segmentProbe && disabled || undefined}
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
    {segmentProbe && <button id="before-segment">Before segment</button>}
    <SegmentedControl aria-label="Segment comparison"
      defaultSelectedKey={segmentProbe ? undefined : 'B'} selectedKey={segmentProbe ? segment : undefined}
      isDisabled={segmentProbe && disabled || undefined}
      onSelectionChange={segmentProbe ? key => { events.push([key]); setSegment(key); } : undefined}>
      {children.filter(key => includeC || key !== 'C').map(key =>
        <SegmentedControlItem key={key} id={key} isDisabled={key === 'C'}>
          {key === 'B' && renameB ? 'B revised' : key}
        </SegmentedControlItem>)}
    </SegmentedControl>
  </Provider>;
}

window.takeGroupEvents = () => events.splice(0);
flushSync(() => app.render(params.has('isolated-segment')
  ? <Provider><div role="radiogroup" aria-label="Host segments">
    <SegmentedControlItem id="isolated">Isolated segment</SegmentedControlItem>
  </div></Provider>
  : <Sample/>));
