import React from 'react';
import {createRoot} from 'react-dom/client';
import {Form} from '@react-spectrum/s2/Form';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {TextArea} from '@react-spectrum/s2/TextArea';
import {TextField} from '@react-spectrum/s2/TextField';
import '@react-spectrum/s2/page.css';
import './text-fields-fixture.css';

const events = [];
window.fieldEvents = events;

function Fixture() {
  const [invalid, setInvalid] = React.useState(false);
  const [readOnly, setReadOnly] = React.useState(false);
  const [matrixState, setMatrixState] = React.useState(0);
  window.selectReadOnly = setReadOnly;
  window.setMatrixState = setMatrixState;
  return <>
    <Form aria-label="Map details" UNSAFE_className="details"
      onSubmit={event => {
        event.preventDefault();
        events.push(['form-submit', [...new FormData(event.currentTarget)]]);
      }}
      onInvalid={() => { setInvalid(true); }}
      onReset={() => { setInvalid(false); events.push(['form-reset']); }}>
      <TextField name="title" label="Title" prefix="Map" placeholder="Add a title"
        isRequired isInvalid={invalid || undefined} errorMessage="Enter a title."
        description="Shown in your library" onChange={value => {
          if (value) setInvalid(false);
          events.push(['title-edit', value]);
        }}/>
      <TextArea name="notes" label="Notes" placeholder="Add notes" UNSAFE_className="notes"
        defaultValue={'First line\nSecond line'} onChange={value => events.push(['note-edit', value])}/>
      <SearchField name="query" label="Search" placeholder="Search places" description="Search by place."
        isReadOnly={readOnly} defaultValue="maps"
        onChange={value => events.push(['search-edit', value])}
        onSubmit={value => events.push(['search-submit', value])}
        onClear={() => events.push(['search-clear'])}/>
      <input type="hidden" name="title" value="original"/>
      <input type="hidden" name="disabled" value="excluded" disabled/>
      <div className="actions">
        <button type="submit">Submit</button>
        <button type="reset">Reset</button>
      </div>
    </Form>
    <section className="matrix" data-state={matrixState} aria-label="States by size">
      {['S', 'M', 'L', 'XL'].map((size, index) =>
        <div className="case" data-size={size} key={size}>
          <TextField size={size} label="Account" labelPosition={matrixState === 1 ? "top" : "side"} labelAlign="end"
            necessityIndicator={index === 0 || index === 2 ? 'label' : 'icon'}
            isRequired={matrixState === 1 || index !== 0}
            isInvalid={matrixState === 1 || (matrixState === 0 && index === 2)}
            isDisabled={matrixState === 2 || (matrixState === 0 && index === 3)}
            placeholder="Enter an account" description="Help text." errorMessage="Error text."/>
        </div>)}
    </section>
  </>;
}

createRoot(document.getElementById('app')).render(<Fixture/>);
