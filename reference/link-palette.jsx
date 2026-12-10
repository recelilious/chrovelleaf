// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Link, LinkButton, Provider} from '@react-spectrum/s2';

const params = new URL(location.href).searchParams;
window.linkPresses = [];
const press = key => event => window.linkPresses.push({key, control: event.ctrlKey});
const pairs = [
  {key: 'primary-inline', variant: 'primary', isQuiet: true},
  {key: 'secondary-inline', variant: 'secondary', isQuiet: true},
  {key: 'primary-standalone', variant: 'primary', isStandalone: true},
  {key: 'secondary-standalone', variant: 'secondary', isStandalone: true},
  {key: 'primary-quiet-static', variant: 'primary', isStandalone: true, isQuiet: true, staticColor: 'white'},
  {key: 'secondary-quiet-static', variant: 'secondary', isStandalone: true, isQuiet: true, staticColor: 'auto'},
];

createRoot(document.querySelector('#app')).render(
  <Provider colorScheme={params.get('scheme')} locale={params.get('rtl') === 'true' ? 'ar' : 'en-US'}>
    {params.has('pairs') ? <main className="pairs">
      {pairs.flatMap(({key, ...props}) => [true, false].map(href => (
        <div key={`${key}-${href}`} className={props.staticColor ? 'dark' : undefined}>
          <Link id={`${key}-${href ? 'href' : 'action'}`} {...props} href={href ? '#pair' : undefined} onPress={press(key)}>Pair link</Link>
        </div>
      )))}
    </main> : <main>
      <div><Link id="primary" href="#inline" onPress={press('primary')}>Primary route</Link></div>
      <div><Link id="secondary" variant="secondary" isQuiet onPress={press('secondary')}>Secondary action</Link></div>
      <div><Link id="quiet" href="#quiet" variant="secondary" isStandalone isQuiet onPress={press('quiet')}>Quiet route</Link></div>
      <div className="dark"><Link id="white" href="#white" staticColor="white" isStandalone>Static white</Link></div>
      <div className="light"><Link id="black" href="#black" staticColor="black">Static black</Link></div>
      <div className="light"><Link id="auto-light" href="#auto-light" staticColor="auto">Auto on light</Link></div>
      <div className="dark"><Link id="auto-dark" href="#auto-dark" staticColor="auto">Auto on dark</Link></div>
      <div><LinkButton id="button" href="#button">LinkButton control</LinkButton></div>
    </main>}
  </Provider>
);
