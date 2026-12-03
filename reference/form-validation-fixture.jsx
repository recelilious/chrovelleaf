import React from 'react';
import {createRoot} from 'react-dom/client';
import {Form} from '@react-spectrum/s2/Form';
import {TextArea} from '@react-spectrum/s2/TextArea';
import {TextField} from '@react-spectrum/s2/TextField';
import '@react-spectrum/s2/page.css';

window.validationTrace = [];
const mode = new URLSearchParams(location.search).get('mode') ?? 'native';

function Fixture() {
  const [serverError, setServerError] = React.useState(false);
  const [constraint, setConstraint] = React.useState('required');
  window.setValidationConstraint = setConstraint;
  return <Form aria-label="Validation form" validationBehavior={mode}
    validationErrors={serverError ? {title: 'Already assigned.'} : undefined}
    onInvalid={event => window.validationTrace.push(['invalid', event.target.name])}
    onReset={() => { setServerError(false); window.validationTrace.push(['reset']); }}
    onSubmit={event => {
      event.preventDefault();
      window.validationTrace.push(['submit', [...new FormData(event.currentTarget)]]);
    }}>
    <TextField name="disabled" label="Disabled required" isDisabled isRequired />
    <TextField name="readonly" label="Read-only required" isReadOnly isRequired />
    <TextField name="title" label="Title" isRequired={constraint !== 'optional'}
      isDisabled={constraint === 'disabled'} isReadOnly={constraint === 'readonly'}
      description="Shown in your library."
      errorMessage={({validationErrors}) => validationErrors.includes('Already assigned.')
        ? 'Already assigned.' : 'Enter a title.'} />
    <TextArea name="notes" label="Notes" isRequired description="Shared with your team."
      errorMessage="Enter notes." />
    <button type="submit">Submit</button>
    <button type="reset">Reset</button>
    <button type="button" onClick={() => setServerError(true)}>Reject title</button>
  </Form>;
}

createRoot(document.getElementById('app')).render(<Fixture/>);
