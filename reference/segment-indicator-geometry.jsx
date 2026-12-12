// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {ActionButton, ActionButtonGroup, Provider, SegmentedControl, SegmentedControlItem, Text,
  ToggleButton, ToggleButtonGroup} from '@react-spectrum/s2';

const app = createRoot(document.getElementById('app'));
const labels = ['A', 'Medium', 'Longest label present'];
let generation = 0;
let commits = [];

function Sample({rtl, justified, width, standalone, disabled, initial, explicitText, family}) {
  const [key, setKey] = useState(initial);
  window.selectSegment = value => flushSync(() => setKey(value));
  const content = label => explicitText ? <Text>{label}</Text> : label;
  const items = labels.map((label, index) =>
    <SegmentedControlItem key={label} id={label} isDisabled={index === 2 && disabled}>{content(label)}</SegmentedControlItem>);
  let sample = standalone
    ? <div id="standalone">{items}</div>
    : <SegmentedControl aria-label="Geometry sample" isJustified={justified}
        UNSAFE_style={width ? {width} : undefined} selectedKey={key}
        onSelectionChange={value => { commits.push(value); setKey(value); }}>{items}</SegmentedControl>;
  if (family === 'action') {
    sample = <ActionButtonGroup aria-label="Geometry sample">
      {labels.map(label => <ActionButton key={label} id={label}>{content(label)}</ActionButton>)}
    </ActionButtonGroup>;
  } else if (family === 'single' || family === 'multiple') {
    sample = <ToggleButtonGroup aria-label="Geometry sample" selectionMode={family}>
      {labels.map(label => <ToggleButton key={label} id={label}>{content(label)}</ToggleButton>)}
    </ToggleButtonGroup>;
  }
  return <Provider locale={rtl ? 'ar-AE' : 'en-US'}>
    <main id="fixture">{sample}</main>
  </Provider>;
}

window.mountSegments = options => {
  commits = [];
  flushSync(() => app.render(<Sample key={++generation} {...options}/>));
};
window.segmentCommits = () => [...commits];
