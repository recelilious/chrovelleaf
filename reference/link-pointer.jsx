// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Link, LinkButton, Provider} from '@react-spectrum/s2';

const routed = new URLSearchParams(location.search).has('router');
const list = window.pointerTrace = [];
const modifiers = ({ctrlKey, shiftKey, altKey, metaKey}) =>
  [ctrlKey && 'C', shiftKey && 'S', altKey && 'A', metaKey && 'M'].filter(Boolean).join('');
const navigate = (href, options) => list.push({type: 'route', href, options});
const press = (id, event) => list.push({
  type: 'press', id, pointerType: event.pointerType, modifiers: modifiers(event),
});
const app = document.getElementById('app');
// Capture events before the press handlers can stop propagation.
for (const type of ['pointerdown', 'pointerup', 'click', 'auxclick', 'contextmenu', 'dragstart']) {
  document.addEventListener(type, event => {
    const control = event.target.closest('[data-sample]')?.dataset.sample ?? null;
    list.push({type, id: control, button: event.button, modifiers: modifiers(event),
      trusted: event.isTrusted});
  }, {capture: true});
}
const samples = [
  {id: 'inline-route', href: '/route/inline-route'},
  {id: 'standalone-route', href: '/route/standalone-route', isStandalone: true},
  {id: 'inline-action'},
  {id: 'standalone-action', isStandalone: true},
  {id: 'button', href: '/route/button', target: '_blank', Component: LinkButton},
  {id: 'current-button', href: '/route/current-button', target: '_self', Component: LinkButton},
  {id: 'disabled-button', href: '/route/disabled-button', isDisabled: true, Component: LinkButton},
];

createRoot(app).render(
  <Provider router={routed ? {navigate} : undefined}>
    <main>
      {samples.map(({id, Component = Link, ...props}) => (
        <div key={id} data-sample={id}>
          <Component {...props} onPress={event => press(id, event)}>Open details</Component>
        </div>
      ))}
    </main>
    <div id="outside">Outside</div>
  </Provider>,
);
