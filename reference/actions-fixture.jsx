import React from 'react';
import {createRoot} from 'react-dom/client';
import {
  ActionBar, ActionButton, ActionButtonGroup, Button, ButtonGroup, CloseButton, Link,
  LinkButton, Provider, SegmentedControl, SegmentedControlItem, ToggleButton, ToggleButtonGroup
} from '@react-spectrum/s2';

const trace = globalThis.actionEvents = [];
const log = (name, value) => trace.push([name, value ?? null]);
const paletteProbe = new URL(location.href).searchParams.has('palette');

function Fixture() {
  const [count, setCount] = React.useState(2);
  const [width, setWidth] = React.useState(240);
  const [rtl, setRtl] = React.useState(false);
  globalThis.actionFixture = {setCount, setWidth, setRtl};
  const report = name => ({
    onPressStart: e => log(name + '-down', e.pointerType),
    onPressEnd: e => log(name + '-up', e.pointerType),
    onPress: e => log(name + '-press', e.pointerType)
  });

  return <Provider locale={rtl ? 'ar' : 'en-US'} colorScheme="system">
    <button id="before">Before</button>
    <div className="samples">
      {['XS', 'S', 'M', 'L', 'XL'].map(size =>
        <ActionButton key={size} size={size} id={'action-' + size}
          {...(size === 'M' ? report('action') : {})}>Act</ActionButton>)}
      {['S', 'M', 'L', 'XL'].map(size =>
        <span key={size} id={'close-' + size}><CloseButton size={size} /></span>)}
      <ActionButton id="action-disabled" isDisabled>Act</ActionButton>
      <ActionButton id="action-pending" isPending>Act</ActionButton>
      <ActionButton id="action-quiet" isQuiet>Act</ActionButton>
      <ActionButton id="action-static" staticColor="white">Act</ActionButton>
    </div>
    <div className="samples">
      <ToggleButton id="toggle" onChange={value => log('toggle-change', value)} {...report('toggle')}>Pin</ToggleButton>
      <ToggleButton id="toggle-selected" defaultSelected>Pin</ToggleButton>
      <ToggleButton id="toggle-emphasized" isEmphasized defaultSelected>Pin</ToggleButton>
      <ToggleButton id="toggle-disabled" isDisabled defaultSelected>Pin</ToggleButton>
      <Link id="link" href="#route" {...report('link')}>Route</Link>
      <Link id="link-quiet" href="#route" isStandalone isQuiet>Route</Link>
      <LinkButton id="link-button" href="#route" {...report('link-button')}>Route</LinkButton>
      <LinkButton id="link-disabled" href="#route" isDisabled>Route</LinkButton>
    </div>
    <button id="group-before">Before toolbar</button>
    <ActionButtonGroup id="toolbar" aria-label="Tools" density="compact">
      <ActionButton id="first">First</ActionButton>
      <ActionButton id="skip" isDisabled>Skip</ActionButton>
      <ActionButton id="last">Last</ActionButton>
    </ActionButtonGroup>
    <button id="group-after">After toolbar</button>
    <ToggleButtonGroup id="toggle-group" aria-label="Filters" selectionMode="multiple"
      onSelectionChange={keys => log('group-change', [...keys])}>
      <ToggleButton id="filter-one">Filter One</ToggleButton>
      <ToggleButton id="filter-two">Filter Two</ToggleButton>
    </ToggleButtonGroup>
    <SegmentedControl id="segments" aria-label="View" onSelectionChange={key => log('segment-change', key)}>
      <SegmentedControlItem id="disabled" isDisabled>Off</SegmentedControlItem>
      <SegmentedControlItem id="few">Few</SegmentedControlItem>
      <SegmentedControlItem id="many">More items</SegmentedControlItem>
    </SegmentedControl>
    <div id="button-width" style={{width}}>
      <ButtonGroup><Button id="cancel">Cancel</Button><LinkButton id="continue" href="#route">Continue</LinkButton></ButtonGroup>
    </div>
    <button id="trigger" onClick={() => setCount(2)}>Open actions</button>
    <ActionBar id="bar" selectedItemCount={count}
      onClearSelection={() => {log('clear'); setCount(0);}}>
      <ActionButton id="copy" onPress={() => log('copy')}>Copy</ActionButton>
    </ActionBar>
    {paletteProbe && <>
      <ToggleButtonGroup id="palette-multiple" aria-label="Palette multiple" selectionMode="multiple"
        defaultSelectedKeys={['palette-m-selected', 'palette-m-disabled']}>
        <ToggleButton id="palette-m-selected">Selected</ToggleButton>
        <ToggleButton id="palette-m-disabled" isDisabled>Unavailable</ToggleButton>
        <ToggleButton id="palette-m-idle">Idle</ToggleButton>
      </ToggleButtonGroup>
      <ToggleButtonGroup id="palette-single" aria-label="Palette single" selectionMode="single"
        defaultSelectedKeys={['palette-s-selected']}>
        <ToggleButton id="palette-s-selected">Single selected</ToggleButton>
        <ToggleButton id="palette-s-idle">Single idle</ToggleButton>
      </ToggleButtonGroup>
      <div id="palette-close"><CloseButton aria-label="Palette close" />
        <CloseButton aria-label="Palette close disabled" isDisabled /></div>
      <ActionBar id="palette-bar" isEmphasized selectedItemCount={3}>
        <ActionButton id="palette-copy">Copy</ActionButton>
      </ActionBar>
    </>}
  </Provider>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
