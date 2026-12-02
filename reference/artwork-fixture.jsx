import React from 'react';
import {createRoot} from 'react-dom/client';
import {Checkbox} from '@react-spectrum/s2/Checkbox';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {TextArea, TextField} from '@react-spectrum/s2';
import AlertTriangle from '@react-spectrum/s2/icons/AlertTriangle';
import Search from '@react-spectrum/s2/icons/Search';
import Asterisk from 'artwork-s2/Asterisk.mjs';
import Checkmark from 'artwork-s2/Checkmark.mjs';
import Cross from 'artwork-s2/Cross.mjs';
import Dash from 'artwork-s2/Dash.mjs';
import '@react-spectrum/s2/page.css';

const sizes = ['S', 'M', 'L', 'XL'];
const exact = [
  [Asterisk, 'asterisk', ['M', 'L', 'XL']],
  [Checkmark, 'checkmark', ['XS', ...sizes, 'XXL']],
  [Cross, 'cross', [...sizes, 'XXL', 'XXXL', 'XXXXL']],
  [Dash, 'dash', ['XS', ...sizes]]
];

function Sample({id, children}) {
  return <div data-artwork={id}>{children}</div>;
}

function Fixture() {
  return <>
    {sizes.map(size => <React.Fragment key={size}>
      <Sample id={`checkbox-empty-${size}`}><Checkbox size={size}>Choice</Checkbox></Sample>
      <Sample id={`checkbox-checked-${size}`}><Checkbox size={size} isSelected>Choice</Checkbox></Sample>
      <Sample id={`checkbox-mixed-${size}`}><Checkbox size={size} isSelected isIndeterminate>Choice</Checkbox></Sample>
      <Sample id={`checkbox-disabled-${size}`}><Checkbox size={size} isSelected isDisabled>Choice</Checkbox></Sample>
      <Sample id={`checkbox-invalid-${size}`}><Checkbox size={size} isSelected isInvalid>Choice</Checkbox></Sample>
      <Sample id={`search-empty-${size}`}><SearchField size={size} label="Search" /></Sample>
      <Sample id={`search-filled-${size}`}><SearchField size={size} label="Search" defaultValue="Query" /></Sample>
      <Sample id={`search-readonly-${size}`}><SearchField size={size} label="Search" defaultValue="Query" isReadOnly /></Sample>
      <Sample id={`search-disabled-${size}`}><SearchField size={size} label="Search" defaultValue="Query" isDisabled /></Sample>
      <Sample id={`search-invalid-${size}`}><SearchField size={size} label="Search" errorMessage="Error" isInvalid /></Sample>
      <Sample id={`field-optional-${size}`}><TextField size={size} label="Field" /></Sample>
      <Sample id={`field-required-${size}`}><TextField size={size} label="Field" isRequired /></Sample>
      <Sample id={`field-disabled-${size}`}><TextField size={size} label="Field" isRequired isInvalid isDisabled /></Sample>
      <Sample id={`field-invalid-${size}`}><TextField size={size} label="Field" errorMessage="Error" isInvalid /></Sample>
      <Sample id={`textarea-invalid-${size}`}><TextArea size={size} label="Area" errorMessage="Error" isInvalid /></Sample>
    </React.Fragment>)}
    {exact.flatMap(([Icon, kind, variants]) => variants.map(size => (
      <Sample key={`${kind}-${size}`} id={`exact-${kind}-${size}`}><Icon size={size} /></Sample>
    )))}
    <Sample id="exact-search-CONTROL"><Search /></Sample>
    <Sample id="exact-alert-triangle-CONTROL"><AlertTriangle /></Sample>
  </>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
