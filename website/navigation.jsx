// SPDX-License-Identifier: Apache-2.0
import {useLayoutEffect, useState} from 'react';
import {flushSync} from 'react-dom';

export function validPage(page) {
  return typeof page?.path==='string' && typeof page.base==='string' &&
    ['nav','guides','search','groups'].every(k=>Array.isArray(page[k])) &&
    (!page.path || page.path==='components/' || Array.isArray(page.blocks));
}

// React Aria handles modifiers, downloads and external links. Reuse the static
// payload for the destination, keeping the old page visible until it is ready.
// A different bundle or a missing payload requires an ordinary document load.
function createRouter(initial,setPage) {
  let root, canonical, canonicalRoot, pending, active, saved;
  let sequence=0;
  const positions=new Map();
  function scroller() {
    const panel=document.querySelector('.doc-panel');
    return panel && getComputedStyle(panel).overflowY==='auto' ? panel : document.scrollingElement;
  }
  // The same URL can occur repeatedly in history with different scroll offsets.
  function entry() {
    if (!history.state?.docsEntry) {
      history.replaceState({...history.state,docsEntry:performance.timeOrigin+'-'+sequence++},'');
    }
    return history.state.docsEntry;
  }
  function position(url,back) {
    const target=document.getElementById(decodeURIComponent(url.hash.slice(1)));
    const view=scroller();
    if (view!==document.scrollingElement) window.scrollTo(0,0);
    if (back && positions.has(active)) view.scrollTo(0,positions.get(active));
    else if (target && target.id!=='top' && target.id!=='main') target.scrollIntoView();
    else view.scrollTo(0,0);
    const focus=target || document.getElementById('main');
    if (focus && !document.activeElement?.closest('header')) {
      if (!focus.hasAttribute('tabindex')) focus.tabIndex=-1;
      focus.focus({preventScroll:true});
    }
  }
  async function open(url,back=false) {
    pending?.abort();
    if (!root || url.origin!==root.origin || !url.pathname.startsWith(root.pathname) ||
        !url.pathname.endsWith('/')) return location.assign(url);
    const controller=pending=new AbortController();
    const path=url.pathname.slice(root.pathname.length);
    try {
      const data=document.getElementById('page-data');
      let payload, next;
      if (path!==saved) {
        const response=await fetch(url,{signal:controller.signal});
        if (!response.ok || response.redirected) throw Error('Unexpected document');
        // Extract only JSON. Never execute fetched scripts or instantiate media.
        payload=/<script type="application\/json" id="page-data">([^<]*)<\/script>/.exec(await response.text())?.[1];
        next=JSON.parse(payload);
        if (!validPage(next) || next.path!==path || next.siteJS!==initial.siteJS)
          throw Error('Incompatible document');
      }
      if (controller.signal.aborted) return;
      positions.set(active,scroller().scrollTop);
      if (!back && location.href!==url.href) history.pushState(null,'',url);
      active=entry();
      if (next) {
        saved=path;
        data.textContent=payload;
        document.body.dataset.base=next.base;
        document.title=next.title+' · Chrovelleaf';
        document.querySelector('meta[name=description]').content=next.description;
        if (canonical) canonical.href=new URL(path,canonicalRoot);
        flushSync(()=>setPage(next));
      }
      position(url,back);
    } catch {
      if (!controller.signal.aborted) {
        if (back || location.href===url.href) location.reload();
        else location.assign(url);
      }
    }
  }
  const pop=()=>open(new URL(location.href),true);
  return {
    navigate:href=>open(new URL(href,href.startsWith('#')?location.href:new URL(saved,root))),
    mount() {
      root=new URL(initial.base,location.href);
      // Local candidates deliberately omit the public canonical link.
      canonical=document.querySelector('link[rel=canonical]');
      if (canonical) canonicalRoot=new URL(initial.base,canonical.href);
      saved=initial.path;
      active=entry();
      const restoration=history.scrollRestoration;
      history.scrollRestoration='manual';
      window.addEventListener('popstate',pop);
      // The initial fragment may have scrolled the static document before
      // hydration switched the reading panel to its own scroll container.
      const original=location.href;
      const frame=requestAnimationFrame(()=>{
        if (location.hash && location.href===original && !pending) position(new URL(original),false);
      });
      return ()=>{
        cancelAnimationFrame(frame);
        pending?.abort();
        window.removeEventListener('popstate',pop);
        history.scrollRestoration=restoration;
      };
    }
  };
}

export function usePage(initial) {
  const [page,setPage]=useState(initial);
  const [router]=useState(()=>createRouter(initial,setPage));
  useLayoutEffect(()=>router.mount(),[router]);
  return {page,router};
}
