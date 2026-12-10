import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Checkbox} from '@react-spectrum/s2/Checkbox';
import {CheckboxGroup} from '@react-spectrum/s2/CheckboxGroup';
import {Switch} from '@react-spectrum/s2/Switch';
import {Radio, RadioGroup} from '@react-spectrum/s2/RadioGroup';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';
import {SelectionRows} from './selection-rows-fixture.jsx';

const paletteStates = ['off', 'on', 'invalid', 'on-invalid', 'disabled', 'on-disabled',
  'invalid-disabled', 'on-invalid-disabled', 'emphasized', 'on-read-only',
  'mixed', 'mixed-on', 'mixed-invalid', 'mixed-disabled', 'mixed-invalid-disabled'];

function Palette() {
  return <main className="palette-matrix">
    {['checkbox', 'switch', 'radio', 'checkbox-group', 'radio-group'].flatMap(kind =>
      ['S', 'M', 'L', 'XL'].flatMap(size => paletteStates.filter(state =>
        kind.startsWith('checkbox') || !state.startsWith('mixed')).map(state => {
        const checked = state.startsWith('on') || state === 'emphasized' || state === 'mixed-on';
        const mixed = state.startsWith('mixed');
        const invalid = state.includes('invalid');
        const shared = {size, isInvalid: invalid, isDisabled: state.includes('disabled'),
          isReadOnly: state.includes('read-only'), isEmphasized: state === 'emphasized'};
        const text = <span data-palette-label>Keep these account notification preferences</span>;
        const help = {description: <span data-palette-help>Use these preferences on every device.</span>,
          errorMessage: <span data-palette-help>Choose a valid setting to continue setup.</span>};
        return <div className="palette-cell" data-kind={kind} data-size={size} data-state={state}
          key={kind + size + state}>
          {kind === 'checkbox' ? <Checkbox {...shared} {...help} isSelected={checked}
            isIndeterminate={mixed}>{text}</Checkbox>
          : kind === 'switch' ? <Switch {...shared} {...help} isSelected={checked}>{text}</Switch>
          : kind === 'checkbox-group' ? <CheckboxGroup {...shared} {...help} isRequired
                label={<span data-palette-caption>Notification delivery preferences for this account</span>} defaultValue={checked ? ['sample'] : []}>
              <Checkbox isIndeterminate={mixed} value="sample">{text}</Checkbox>
            </CheckboxGroup>
          : <RadioGroup {...shared} {...help} label={kind === 'radio' ? undefined
                : <span data-palette-caption>Notification delivery preferences for this account</span>} aria-label={kind === 'radio' ? 'Sample group' : undefined}
              defaultValue={checked ? 'sample' : undefined}><Radio value="sample">{text}</Radio></RadioGroup>}
        </div>;
      })))}
  </main>;
}

const query = new URLSearchParams(location.search);
const direction = query.get('dir') || 'ltr';
const theme = query.get('theme') || 'light';
const orientation = query.get('orientation') || 'vertical';
const changes = [];
window.selectionChanges = changes;

function Behavior() {
  const [checked, setChecked] = useState(false);
  const [mixed, setMixed] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [radio, setRadio] = useState(null);
  const [boxes, setBoxes] = useState([]);
  const [on, setOn] = useState(false);
  window.setMixed = setMixed;
  window.setReadOnly = setReadOnly;
  window.setRadio = setRadio;
  return <>
    <button>Before</button>
    <Checkbox isSelected={checked} isIndeterminate={mixed} isReadOnly={readOnly}
      onChange={value => {setChecked(value); changes.push(['checkbox', value]);}}>Checkbox</Checkbox>
    <Switch isSelected={on} isReadOnly={readOnly}
      onChange={value => {setOn(value); changes.push(['switch', value]);}}>Switch</Switch>
    <CheckboxGroup label="Checkbox group" value={boxes} orientation={orientation}
      onChange={value => {setBoxes(value); changes.push(['checkboxes', value]);}}>
      <Checkbox value="a">Checkbox A</Checkbox>
      <Checkbox value="b" isDisabled>Checkbox B</Checkbox>
      <Checkbox value="c">Checkbox C</Checkbox>
    </CheckboxGroup>
    <RadioGroup label="Radio group" value={radio} orientation={orientation} isReadOnly={readOnly}
      onChange={value => {setRadio(value); changes.push(['radios', value]);}}>
      <Radio value="a">Radio A</Radio>
      <Radio value="b" isDisabled>Radio B</Radio>
      <Radio value="c">Radio C</Radio>
      <Radio value="d">Radio D</Radio>
    </RadioGroup>
    <button>After</button>
  </>;
}

const matrixStates = [
  'off', 'on', 'emphasized', 'mixed', 'invalid', 'on-invalid',
  'disabled', 'on-disabled', 'focus', 'hover', 'on-hover', 'pressed', 'on-pressed'
];
function Matrix() {
  return <main className="matrix">
    {['checkbox', 'switch', 'radio'].flatMap(kind => ['S', 'M', 'L', 'XL'].flatMap(size =>
      matrixStates.filter(state => (state !== 'mixed' || kind === 'checkbox')
        && (size === 'M' || !/(?:focus|hover|pressed)$/.test(state))).map(state => {
        const checked = state === 'on' || state.startsWith('on-') || state === 'emphasized';
        const shared = {size, isDisabled: state.includes('disabled'),
          isInvalid: state.includes('invalid'), isEmphasized: state === 'emphasized'};
        return <div className="cell" data-kind={kind} data-size={size} data-state={state}
          key={kind + size + state}>
          {kind === 'checkbox' ? <Checkbox {...shared} isSelected={checked}
            isIndeterminate={state === 'mixed'}>Sample</Checkbox>
            : kind === 'switch' ? <Switch {...shared} isSelected={checked}>Sample</Switch>
            : <RadioGroup {...shared} value={checked ? 'sample' : null} onChange={() => {}}>
                <Radio value="sample">Sample</Radio>
              </RadioGroup>}
        </div>;
      })))}
  </main>;
}

function Motion() {
  const [checked, setChecked] = useState(false);
  window.setMotion = value => flushSync(() => setChecked(value));
  return <div style={{margin: 48}} data-kind="switch" data-size="M">
    <Switch isSelected={checked}>Sample</Switch>
  </div>;
}

function Live() {
  const [checked, setChecked] = useState(false);
  window.setMotion = value => flushSync(() => setChecked(value));
  return <>
    <div id="live-switch" style={{position: 'absolute', display: 'flex', width: 128, top: 39,
      left: direction === 'rtl' ? 45 : 147}}>
      <Switch isSelected={checked} onChange={value => {
        setChecked(value);
        changes.push(value);
      }}>Sample</Switch>
    </div>
    <div id="phase" style={{position: 'absolute', left: 136, top: 72, width: 12, height: 8,
      background: 'rgb(12, 12, 12)'}} />
  </>;
}

document.documentElement.dir = direction;
createRoot(document.getElementById('app')).render(
  <Provider colorScheme={theme} locale={direction === 'rtl' ? 'ar-AE' : 'en-US'}>
    {query.has('system-palette') ? <Palette /> : query.has('rows') ? <SelectionRows width={Number(query.get('width'))} theme={theme} />
      : query.has('live') ? <Live /> : query.has('matrix') ? <Matrix /> : query.has('motion') ? <Motion /> : <Behavior />}
  </Provider>
);
