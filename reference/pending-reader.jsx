import React, {useLayoutEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '@react-spectrum/s2/Button';
import '@react-spectrum/s2/page.css';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const intervalAttribute = document.documentElement.dataset.intervals;
const gap = Number(document.documentElement.dataset.gap);

function mark(event, interval) {
  fetch('/event', {method: 'POST', body: JSON.stringify({
    event, interval, ms: Date.now(), focused: document.activeElement?.id === 'subject'
  })});
}

function Fixture() {
  const [state, setState] = useState(null);
  const started = useRef(false);
  const [label, setLabel] = useState({text: 'Archive samples'});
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
      await wait(Number(milliseconds));
      setState({name, pending: false});
      if (index === entries.length - 1 && document.documentElement.dataset.rename === 'true') {
        setTimeout(() => setLabel({text: 'Review samples', interval: 'near-completion'}), 80);
        setTimeout(() => setLabel({text: 'Save samples', interval: 'idle'}), 650);
      }
      await wait(gap);
    }
    mark('done', '');
  }

  return <Button id="subject" isPending={state?.pending} onPress={start}>{label.text}</Button>;
}

createRoot(document.getElementById('app')).render(<Fixture/>);
