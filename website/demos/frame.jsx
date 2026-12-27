// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';
import './frame.css';
import {configureMessage, exampleSettings} from '../playground.mjs';

const container = document.getElementById('app');
const root = createRoot(container, {onUncaughtError:fail});
const scheme = () => parent.document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
const control = new URLSearchParams(location.search).get('control');
const settingsChanged = new EventTarget();
let settings;
window.addEventListener('message',event=>{
  if (event.origin!==location.origin || event.source!==parent ||
      event.data?.type!==configureMessage || event.data.name!==control) return;
  settings=exampleSettings(control,event.data.settings);
  settingsChanged.dispatchEvent(new Event('change'));
});
function subscribe(callback) {
  settingsChanged.addEventListener('change',callback);
  return ()=>settingsChanged.removeEventListener('change',callback);
}
const getSettings=()=>settings;

function fail(error) {
  console.error(error);
  container.textContent = 'Unable to load this web example. Reload the page to try again.';
  container.dataset.status = 'error';
}
function Example({component:Component}) {
  const [theme,setTheme] = React.useState(scheme);
  const props=React.useSyncExternalStore(subscribe,getSettings);
  document.documentElement.dataset.colorScheme = theme;
  React.useEffect(()=>{
    const observer = new MutationObserver(()=>setTheme(scheme()));
    observer.observe(parent.document.documentElement,{attributeFilter:['data-theme']});
    container.dataset.status = 'ready';
    return ()=>observer.disconnect();
  },[]);
  return <Provider colorScheme={theme} locale="en-US" UNSAFE_className="example ">
    <div className="stage" data-static-color={props?.staticColor || undefined}><Component settings={props}/></div>
  </Provider>;
}
async function start() {
  const group = Object.hasOwn(window.demoGroups,control) && window.demoGroups[control];
  if (!group) throw new Error('Unknown example');
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = './'+group+'.css?v='+DEMO_VERSION;
  const loaded = new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=reject;});
  document.head.append(style);
  const entry = './'+group+'.js?v='+DEMO_VERSION;
  const [module] = await Promise.all([import(entry),loaded]);
  if (typeof module.default[control] !== 'function') throw new Error('No example for '+control);
  root.render(<Example component={module.default[control]}/>);
}
document.addEventListener('keydown',event=>{
  if (parent!==window && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='k') {
    event.preventDefault();
    parent.document.querySelector('.search')?.click();
  }
});
start().catch(fail);
