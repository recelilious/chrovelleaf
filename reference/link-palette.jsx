// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Link, LinkButton, Provider} from '@react-spectrum/s2';

const params = new URL(location.href).searchParams;
window.linkPresses = [];
const press = key => event => window.linkPresses.push({key, control: event.ctrlKey});

createRoot(document.querySelector('#app')).render(
  <Provider colorScheme={params.get('scheme')} locale={params.get('rtl') === 'true' ? 'ar' : 'en-US'}>
    <main>
      <div><Link id="primary" href="#inline" onPress={press('primary')}>Primary route</Link></div>
      <div><Link id="secondary" variant="secondary" isQuiet onPress={press('secondary')}>Secondary action</Link></div>
      <div><Link id="quiet" href="#quiet" variant="secondary" isStandalone isQuiet onPress={press('quiet')}>Quiet route</Link></div>
      <div className="dark"><Link id="white" href="#white" staticColor="white" isStandalone>Static white</Link></div>
      <div className="light"><Link id="black" href="#black" staticColor="black">Static black</Link></div>
      <div className="light"><Link id="auto-light" href="#auto-light" staticColor="auto">Auto on light</Link></div>
      <div className="dark"><Link id="auto-dark" href="#auto-dark" staticColor="auto">Auto on dark</Link></div>
      <div><LinkButton id="button" href="#button">LinkButton control</LinkButton></div>
    </main>
  </Provider>
);
