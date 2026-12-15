import React, {useLayoutEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '@react-spectrum/s2/Button';
import '@react-spectrum/s2/page.css';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const intervalAttribute = document.documentElement.dataset.intervals;
const gap = Number(document.documentElement.dataset.gap);
const naming = document.documentElement.dataset.naming;
const linux = document.documentElement.dataset.rename === 'true';
const noun = naming === 'contents' ? 'samples' : 'command';
const labelFor = verb => `${verb} ${noun}`;

function mark(event, interval) {
  fetch('/event', {method: 'POST', body: JSON.stringify({
    event, interval, ms: Date.now(), focused: document.activeElement?.id === 'subject'
  })});
}

function Fixture() {
  const [state, setState] = useState(null);
  const started = useRef(false);
  const [label, setLabel] = useState({text: labelFor('Archive')});
  useLayoutEffect(() => {
    if (label.interval) mark('rename', label.interval);
  }, [label]);
  useLayoutEffect(() => {
    if (state) mark(state.pending ? 'pending-on' : 'pending-off', state.name);
  }, [state]);

  async function start() {
    if (started.current) return;
    started.current = true;
    const entries = intervalAttribute.split(',');
    for (const [index, entry] of entries.entries()) {
      const [name, milliseconds] = entry.split(':');
      setState({name, pending: true});
      if (linux && name === 'sustain') {
        setTimeout(() => setLabel({text: labelFor('Updated'), interval: 'during-progress'}), 1250);
        setTimeout(() => setLabel({text: labelFor('Archive'), interval: 'restore-progress'}), 1800);
      }
      await wait(Number(milliseconds));
      setState({name, pending: false});
      if (index === entries.length - 1 && linux) {
        setTimeout(() => setLabel({text: labelFor('Review'), interval: 'near-completion'}), 80);
        setTimeout(() => setLabel({text: labelFor('Save'), interval: 'idle'}), 650);
      }
      await wait(gap);
    }
    mark('done', '');
  }

  return <>
    {naming === 'external' && <span hidden id="command-name">{label.text}</span>}
    <Button id="subject" isPending={state?.pending} onPress={start}
      aria-label={naming === 'explicit' ? label.text : undefined}
      aria-labelledby={naming === 'external' ? 'command-name' : undefined}>
      {naming === 'contents' ? label.text : 'Archive samples'}
    </Button>
  </>;
}

createRoot(document.getElementById('app')).render(<Fixture/>);
