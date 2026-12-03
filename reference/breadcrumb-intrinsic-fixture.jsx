import React from 'react';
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
const events = [];
window.breadcrumbProbe = {events};
const record = (kind, value) => events.push({kind, value});
const width = Number(query.get('width') ?? 600);
const host = document.getElementById('app');
host.style.width = width + 'px';
createRoot(host).render(
  <Provider locale={rtl ? 'ar' : 'en-US'} background="base"
    UNSAFE_style={{'--s2-font-family-sans': 'Arial'}}
    router={{navigate(value) {record('route', value);}}}>
    <Breadcrumbs aria-label="Location" size={query.get('size') ?? 'M'}
      UNSAFE_style={{width: '100%'}} isDisabled={query.has('disabled')}
      onAction={value => record('action', value)}>
      {keys.map(({key, label}) => <Breadcrumb key={key} id={key} href={'#' + key}>
        <span data-probe-key={key}>{label}</span>
      </Breadcrumb>)}
    </Breadcrumbs>
    <button id="after">After breadcrumbs</button>
  </Provider>
);
