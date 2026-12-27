// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {Button} from '@react-spectrum/s2/Button';
import {RangeSlider} from '@react-spectrum/s2/RangeSlider';
import {NumberField} from '@react-spectrum/s2/NumberField';
import {Divider} from '@react-spectrum/s2/Divider';
import {Checkbox} from '@react-spectrum/s2/Checkbox';
import {CheckboxGroup} from '@react-spectrum/s2/CheckboxGroup';
import {RadioGroup, Radio} from '@react-spectrum/s2/RadioGroup';
import {ActionBar} from '@react-spectrum/s2/ActionBar';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {ActionButtonGroup} from '@react-spectrum/s2/ActionButtonGroup';
import {ToggleButton} from '@react-spectrum/s2/ToggleButton';
import {ToggleButtonGroup} from '@react-spectrum/s2/ToggleButtonGroup';
import {CloseButton} from '@react-spectrum/s2/CloseButton';
import {SegmentedControl, SegmentedControlItem} from '@react-spectrum/s2/SegmentedControl';
import {Link} from '@react-spectrum/s2/Link';
import {LinkButton} from '@react-spectrum/s2/LinkButton';
import {TextField} from '@react-spectrum/s2/TextField';
import {TextArea} from '@react-spectrum/s2/TextArea';
import {Form} from '@react-spectrum/s2/Form';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {ProgressBar} from '@react-spectrum/s2/ProgressBar';
import {ProgressCircle} from '@react-spectrum/s2/ProgressCircle';
import {Meter} from '@react-spectrum/s2/Meter';

function Interval() {
  return <RangeSlider label="Price" defaultValue={{start:25,end:75}}
    formatOptions={{style:'currency',currency:'USD',maximumFractionDigits:0}}/>;
}
function Copies() {
  return <NumberField label="Copies" minValue={1} maxValue={25} defaultValue={2}/>;
}
function Rule({settings}) {
  if(!settings) return <div className="stack wide">Project <Divider/> Preferences <Divider size="L"/> Account</div>;
  const {orientation,size,staticColor}=settings;
  return <div className={'divider-specimen '+orientation}>
    <Divider orientation={orientation} size={size} staticColor={staticColor || undefined}/>
  </div>;
}
function Channels() {
  return <CheckboxGroup label="Send updates by" defaultValue={['email']}>
    <Checkbox value="email">Email</Checkbox>
    <Checkbox value="push">Push notification</Checkbox>
    <Checkbox value="sms">Text message</Checkbox>
  </CheckboxGroup>;
}
function Format() {
  return <RadioGroup label="Export format" defaultValue="pdf">
    <Radio value="pdf">PDF</Radio><Radio value="png">PNG</Radio><Radio value="svg">SVG</Radio>
  </RadioGroup>;
}
function Tools() {
  const [scale, setScale] = useState(100);
  return <div className="stack">
    <output>Zoom · {scale}%</output>
    <ActionButtonGroup aria-label="Zoom">
      <ActionButton isDisabled={scale<=25} onPress={()=>setScale(scale-25)}>Out</ActionButton>
      <ActionButton onPress={()=>setScale(100)}>Reset</ActionButton>
      <ActionButton isDisabled={scale>=200} onPress={()=>setScale(scale+25)}>In</ActionButton>
    </ActionButtonGroup>
  </div>;
}
function Selected() {
  const [count, setCount] = useState(3);
  return <div className="stack wide">
    <Checkbox isSelected={count>0} onChange={on=>setCount(on?3:0)}>Select all files</Checkbox>
    <ActionBar selectedItemCount={count} onClearSelection={()=>setCount(0)}>
      <ActionButton onPress={()=>setCount(0)}>Archive</ActionButton>
    </ActionBar>
  </div>;
}
function Toggles() {
  return <ToggleButtonGroup aria-label="Formatting" selectionMode="multiple" defaultSelectedKeys={['bold']}>
    <ToggleButton id="bold">Bold</ToggleButton><ToggleButton id="italic">Italic</ToggleButton>
  </ToggleButtonGroup>;
}
function Layout() {
  return <SegmentedControl aria-label="Layout" defaultSelectedKey="grid">
    <SegmentedControlItem id="grid">Grid</SegmentedControlItem>
    <SegmentedControlItem id="list">List</SegmentedControlItem>
  </SegmentedControl>;
}
function Dismiss() {
  const [open,setOpen] = useState(true);
  return open ? <div className="row">Changes saved <CloseButton onPress={()=>setOpen(false)}/></div>
    : <Button onPress={()=>setOpen(true)}>Show message</Button>;
}
function Links() {
  const [section, setSection] = useState('Overview');
  return <div className="stack">
    <div className="row"><Link href="#overview" onPress={()=>setSection('Overview')}>Overview</Link>
      <LinkButton href="#details" onPress={()=>setSection('Details')}>Details</LinkButton></div>
    <output>Current section · {section}</output>
  </div>;
}
function Profile() {
  const [value, setValue] = useState('');
  return <Form onSubmit={event=>{
    event.preventDefault();
    setValue(new FormData(event.currentTarget).get('title'));
  }}>
    <div className="stack">
      <TextField name="title" isRequired label="Project name" defaultValue="Autumn"/>
      <Button type="submit">Apply</Button>
      {value && <output>Project · {value}</output>}
    </div>
  </Form>;
}
function Notes() {
  return <TextArea label="Notes" defaultValue="Bring a sketchbook." description="Edit this note in the preview."/>;
}
function Search() {
  const [q,setQ] = useState('');
  const names = ['Indigo','Teal','Violet'].filter(n=>n.toLowerCase().includes(q.trim().toLowerCase()));
  return <div className="stack"><SearchField label="Find a color" value={q} onChange={setQ}/>
    <output>{names.join(', ') || 'No matches'}</output></div>;
}
function Progress() {
  const [value,setValue] = useState(65);
  return <div className="stack">
    <ProgressBar label="Export" value={value}/>
    <div className="row">
      <ProgressCircle aria-label="Export" value={value}/>
      <ActionButton onPress={()=>setValue(value>=100 ? 0 : Math.min(100,value+10))}>
        {value>=100 ? 'Reset' : 'Advance'}
      </ActionButton>
    </div>
  </div>;
}
function Storage() {
  return <Meter label="Storage used" value={72} variant="informative"/>;
}
export default {
  RangeSlider:Interval,
  NumberField:Copies, Divider:Rule, Checkbox:Channels, CheckboxGroup:Channels, Radio:Format,
  RadioGroup:Format, ActionBar:Selected, ActionButton:Tools, ActionButtonGroup:Tools, ToggleButton:Toggles,
  ToggleButtonGroup:Toggles, SegmentedControl:Layout, SegmentedControlItem:Layout, CloseButton:Dismiss,
  Link:Links, LinkButton:Links, Form:Profile, TextField:Profile, TextArea:Notes, SearchField:Search,
  ProgressBar:Progress, ProgressCircle:Progress, Meter:Storage
};
