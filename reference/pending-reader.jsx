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
  useLayoutEffect(() => {
    if (state) mark(state.pending ? 'pending-on' : 'pending-off', state.name);
  }, [state]);

  async function start() {
    if (started.current) return;
    started.current = true;
    for (const entry of intervalAttribute.split(',')) {
      const [name, milliseconds] = entry.split(':');
      setState({name, pending: true});
      await wait(Number(milliseconds));
      setState({name, pending: false});
      await wait(gap);
    }
    mark('done', '');
  }

  return <Button id="subject" isPending={state?.pending} onPress={start}>Archive samples</Button>;
}

createRoot(document.getElementById('app')).render(<Fixture/>);
