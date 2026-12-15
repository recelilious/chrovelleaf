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
function loadProbeFont(batch) {
  const face = new FontFace('Breadcrumb mount probe ' + batch, `url(/mount-font?batch=${batch})`);
  document.fonts.add(face);
  return face.load();
}
if (query.has('held-font')) {
  window.breadcrumbProbe.firstFaces = [loadProbeFont(1)];
  if (query.has('font-batch')) window.breadcrumbProbe.firstFaces.push(loadProbeFont(2));
  window.breadcrumbProbe.fontRequested = Promise.all(window.breadcrumbProbe.firstFaces);
}
window.breadcrumbProbe.loadAgain = () => { window.breadcrumbProbe.secondFont = loadProbeFont(3); };
const record = (kind, value) => events.push({kind, value});
const width = Number(query.get('width') ?? 600);
const host = document.getElementById('app');
const captionEdge = query.get('caption-edge');
host.style.width = (captionEdge ? 580 : width) + 'px';

function EdgeHost({children}) {
  const outer = captionEdge === 'embedded' ? 420 : width;
  const clip = query.get('clip');
  return <div id="edge-stage" style={{position: 'relative', height: 100, marginInlineStart: 24}}>
    <button id="before" style={{position: 'absolute', top: 54}}>Before breadcrumbs</button>
    <div id="edge-outer" style={{position: 'relative', zIndex: 1, inlineSize: outer, blockSize: 44, pointerEvents: 'none',
      overflow: clip === 'outer' ? 'clip' : 'visible'}}>
      <div id="edge-host" style={{inlineSize: width, blockSize: 44, overflow: clip === 'host' ? 'clip' : 'visible'}}>
        {children}
      </div>
    </div>
    <button id="neighbor" aria-label="Adjacent control" onClick={() => record('neighbor', 'adjacent')}
      style={{position: 'absolute', zIndex: query.has('front') ? 2 : 0, insetInlineStart: width, top: 0,
        width: 24, height: 32, border: 'none', padding: 0, background: 'transparent'}}/>
    <button id="after" style={{position: 'absolute', top: 80}}>After breadcrumbs</button>
  </div>;
}

function trail(items) {
  const breadcrumbs = <Breadcrumbs aria-label="Location" size={query.get('size') ?? 'M'}
    UNSAFE_style={{width: '100%', ...(captionEdge ? {pointerEvents: 'auto'} : {})}} isDisabled={query.has('disabled')}
    onAction={value => record('action', value)}>
    {items.map(({key, label}) => <Breadcrumb key={key} id={key} href={'#' + key}
      {...(disabledKeys.has(key) ? {isDisabled: true} : {})}>
      <span data-probe-key={key}>{label}</span>
    </Breadcrumb>)}
  </Breadcrumbs>;
  return <Provider locale={query.get('locale') ?? (rtl ? 'ar' : 'en-US')} background="base"
    UNSAFE_style={{'--s2-font-family-sans': 'Arial', ...(query.has('locale') ? {direction: rtl ? 'rtl' : 'ltr'} : {})}}
    router={{navigate(value) {record('route', value);}}}>
    {captionEdge ? <EdgeHost>{breadcrumbs}</EdgeHost> : <>
      {query.has('folder-keys') && <button id="before" style={{position: 'absolute', top: 300}}>Before breadcrumbs</button>}
      {breadcrumbs}
      <button id="after">After breadcrumbs</button>
    </>}
  </Provider>;
}

function ControlledTrail() {
  const [items, setItems] = useState(query.has('deferred') ? [] : keys);
  useLayoutEffect(() => {
    window.breadcrumbProbe.assign = () => setItems(keys);
    window.breadcrumbProbe.replaceLabel = () => setItems(items => items.map((row, index) =>
      index === 1 ? {...row, label: 'Documents and the extended filing index'} : row));
    window.breadcrumbProbe.append = () => setItems(items => [...items, {key: 'added', label: 'Final'}]);
  }, []);
  return trail(items);
}

createRoot(host).render(<ControlledTrail />);
