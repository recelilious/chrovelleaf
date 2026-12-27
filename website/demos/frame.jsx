// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';
import './frame.css';

const container = document.getElementById('app');
const root = createRoot(container, {onUncaughtError:fail});
const scheme = () => parent.document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
function fail(error) {
  console.error(error);
  container.textContent = 'Unable to load this web example. Reload the page to try again.';
  container.dataset.status = 'error';
}
function Example({component:Component}) {
  const [theme,setTheme] = React.useState(scheme);
  document.documentElement.dataset.colorScheme = theme;
  React.useEffect(()=>{
    const observer = new MutationObserver(()=>setTheme(scheme()));
    observer.observe(parent.document.documentElement,{attributeFilter:['data-theme']});
    container.dataset.status = 'ready';
    return ()=>observer.disconnect();
  },[]);
  return <Provider colorScheme={theme} locale="en-US" UNSAFE_className="example ">
    <div className="stage"><Component/></div>
  </Provider>;
}
async function start() {
  const name = new URLSearchParams(location.search).get('control');
  const group = Object.hasOwn(window.demoGroups,name) && window.demoGroups[name];
  if (!group) throw new Error('Unknown example');
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = './'+group+'.css';
  const loaded = new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=reject;});
  document.head.append(style);
  const entry = './'+group+'.js';
  const [module] = await Promise.all([import(entry),loaded]);
  if (typeof module.default[name] !== 'function') throw new Error('No example for '+name);
  root.render(<Example component={module.default[name]}/>);
}
document.addEventListener('keydown',event=>{
  if (parent!==window && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='k') {
    event.preventDefault();
    parent.document.querySelector('.search')?.click();
  }
});
start().catch(fail);
