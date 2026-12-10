import React, {useLayoutEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Breadcrumb, Breadcrumbs, Provider} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const query = new URLSearchParams(location.search);
const rtl = query.has('rtl');
document.documentElement.dir = rtl ? 'rtl' : 'ltr';
const original = ['Home', 'Documents', 'Shared', 'Reports', 'Summary', 'Details'];
const labels = query.has('long')
  ? ['Start', 'A long project library', 'Quarterly archive for the whole organization',
    'One more long folder', 'Final review and supporting records', 'Published details for this report',
    'Revisions for the next release', 'Supporting decisions and notes', 'Final published version']
  : original;
const count = Number(query.get('count') ?? labels.length);
const keys = labels.slice(0, count).map((label, index) => ({key: `k${index}`, label}));
const disabledKeys = new Set(query.get('disabled-keys')?.split(','));
const events = [];
window.breadcrumbProbe = {events};
if (query.has('held-font')) {
  const face = new FontFace('Breadcrumb mount probe', 'url(/mount-font)');
  document.fonts.add(face);
  face.load();
  window.breadcrumbProbe.fontRequested = true;
}
const record = (kind, value) => events.push({kind, value});
const width = Number(query.get('width') ?? 600);
const host = document.getElementById('app');
host.style.width = width + 'px';
function trail(items) {
  return <Provider locale={query.get('locale') ?? (rtl ? 'ar' : 'en-US')} background="base"
    UNSAFE_style={{'--s2-font-family-sans': 'Arial', ...(query.has('locale') ? {direction: rtl ? 'rtl' : 'ltr'} : {})}}
    router={{navigate(value) {record('route', value);}}}>
    {query.has('folder-keys') && <button id="before" style={{position: 'absolute', top: 300}}>Before breadcrumbs</button>}
    <Breadcrumbs aria-label="Location" size={query.get('size') ?? 'M'}
      UNSAFE_style={{width: '100%'}} isDisabled={query.has('disabled')}
      onAction={value => record('action', value)}>
      {items.map(({key, label}) => <Breadcrumb key={key} id={key} href={'#' + key}
        {...(disabledKeys.has(key) ? {isDisabled: true} : {})}>
        <span data-probe-key={key}>{label}</span>
      </Breadcrumb>)}
    </Breadcrumbs>
    <button id="after">After breadcrumbs</button>
  </Provider>;
}

function DeferredTrail() {
  const [items, setItems] = useState([]);
  useLayoutEffect(() => {
    window.breadcrumbProbe.assign = () => setItems(keys);
  }, []);
  return trail(items);
}

createRoot(host).render(query.has('deferred') ? <DeferredTrail /> : trail(keys));
