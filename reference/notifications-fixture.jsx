import React from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '@react-spectrum/s2/Button';
import {Provider} from '@react-spectrum/s2/Provider';
import {InlineAlert, Heading, Content} from '@react-spectrum/s2/InlineAlert';
import {ToastContainer, ToastQueue} from '@react-spectrum/s2/Toast';
import '@react-spectrum/s2/page.css';

const variants = ['neutral', 'informative', 'positive', 'notice', 'negative'];
const fills = ['border', 'subtleFill', 'boldFill'];
const closers = new Map();
const events = [];
window.notificationFixture = {
  events,
  add(id, variant, text, options = {}) {
    const {actionLabel, timeout, shouldCloseOnAction} = options;
    closers.set(id, ToastQueue[variant](text, {
      timeout, actionLabel, shouldCloseOnAction,
      onAction: () => events.push(['action', id]),
      onClose: () => events.push(['close', id])
    }));
  },
  close(id) {
    closers.get(id)?.();
  }
};

function Fixture() {
  const params = new URLSearchParams(location.search);
  const placement = params.get('placement') || 'bottom';
  const rtl = params.has('rtl');
  if (rtl) document.documentElement.dir = 'rtl';
  if (params.get('behavior')) {
    delete Document.prototype.startViewTransition;
    return <>
      <Button onPress={() => {}}>Outside</Button>
      <InlineAlert variant="negative" autoFocus>
        <Heading>Check your changes</Heading>
        <Content>Review the message.</Content>
      </InlineAlert>
      <Button onPress={() => {}}>After alert</Button>
      <ToastContainer placement={placement} />
    </>;
  }
  return <>
    {!params.get('toastOnly') && <main>
      {fills.flatMap(fill => variants.map(variant => <div key={`${fill}-${variant}`}
        data-alert={`${fill}-${variant}`}>
        <InlineAlert variant={variant} fillStyle={fill}>
          <Heading>Changes saved</Heading>
          <Content>Your document is ready.</Content>
        </InlineAlert>
      </div>))}
    </main>}
    {rtl ? <Provider locale="ar-AE"><ToastContainer placement={placement} /></Provider>
      : <ToastContainer placement={placement} />}
  </>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
