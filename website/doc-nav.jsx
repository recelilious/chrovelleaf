// SPDX-License-Identifier: Apache-2.0
// Adapted from Adobe s2-docs Nav, OptimisticToc, MobileHeader and ScrollableToc.
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {SideNav, SideNavItem, SideNavItemContent, SideNavItemLink, SideNavSection, SideNavHeader} from '@react-spectrum/s2/SideNav';
import {Picker, PickerItem} from '@react-spectrum/s2/Picker';
import {Divider} from '@react-spectrum/s2/Divider';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {Menu,MenuItem,MenuTrigger,Text} from '@react-spectrum/s2/Menu';
import {ToastQueue} from '@react-spectrum/s2/Toast';
import Checkmark from '@react-spectrum/s2/icons/CheckmarkCircle';
import Copy from '@react-spectrum/s2/icons/Copy';
import More from '@react-spectrum/s2/icons/More';
import {Link} from 'react-aria-components/Link';
import {pressScale} from '@react-spectrum/s2/pressScale';
import {s} from 'site-styles';
import './doc-nav.css';

function updateMask(element,bottom) {
  const top=Math.min(32,Math.max(0,element.scrollTop));
  const end=bottom ? Math.min(32,Math.max(0,element.scrollHeight-element.scrollTop-element.clientHeight)) : 0;
  element.style.maskImage=top||end ?
    `linear-gradient(transparent,black ${top}px,black calc(100% - ${end}px),transparent)` : '';
}

function destination(base,url,title) {
  return <SideNavItem key={url} id={url} href={base+url} textValue={title}>
    <SideNavItemContent><SideNavItemLink>{title}</SideNavItemLink></SideNavItemContent>
  </SideNavItem>;
}

const alphabetic=(a,b)=>a.localeCompare(b,'en');
export function Sidebar({base,path,family,guides,groups}) {
  const nav=useRef(null);
  const [expanded,setExpanded]=useState(()=>new Set(family?[family]:[]));
  useLayoutEffect(()=>{
    if (family) setExpanded(keys=>keys.has(family)?keys:new Set([...keys,family]));
  },[family,path]);
  useLayoutEffect(()=>{
    const tree=nav.current.querySelector('[role=treegrid]');
    if (!tree) return;
    const reveal=()=>{
      const current=tree.querySelector('[aria-current=page]');
      if (current && tree.clientHeight) {
        const item=current.getBoundingClientRect(), bounds=tree.getBoundingClientRect();
        if (item.top<bounds.top+32 || item.bottom>bounds.bottom)
          tree.scrollTop+=item.top-bounds.top-tree.clientHeight/2;
      }
      updateMask(tree,false);
    };
    const frame=requestAnimationFrame(reveal);
    const resize=new ResizeObserver(reveal);
    resize.observe(tree);
    return ()=>{cancelAnimationFrame(frame);resize.disconnect();};
  },[path]);
  function toggle(keys) {
    // Stable React 19.2 has no ViewTransition component. Run the same 200ms
    // row movement with the browser API when match-element is available.
    if (React.ViewTransition || !document.startViewTransition ||
        !CSS.supports('view-transition-name: match-element') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return setExpanded(keys);
    const root=document.documentElement;
    root.classList.add('nav-motion');
    const transition=document.startViewTransition(()=>flushSync(()=>setExpanded(keys)));
    transition.finished.finally(()=>root.classList.remove('nav-motion'));
  }
  return <nav ref={nav} className="sidebar" aria-label="Documentation sections"
    onScrollCapture={e=>updateMask(e.target,false)}>
    <SideNav aria-label="Documentation" selectedRoute={base+path} expandedKeys={expanded} onExpandedChange={toggle}>
      <SideNavSection id="learn">
        <SideNavHeader>Overview</SideNavHeader>
        {guides.map(([to,title])=>destination(base,to,title))}
      </SideNavSection>
      <SideNavSection id="reference" aria-label="Components">
        {destination(base,'components/','All components')}
        {[...groups].sort((a,b)=>alphabetic(a.title,b.title)).map(group=>
          group.names.length===1 ? destination(base,'components/'+group.names[0]+'/',group.names[0]) :
          <SideNavItem key={group.id} id={group.id} textValue={group.title} hasChildItems>
            <SideNavItemContent>{group.title}</SideNavItemContent>
            {[...group.names].sort(alphabetic).map(name=>destination(base,'components/'+name+'/',name))}
          </SideNavItem>)}
      </SideNavSection>
    </SideNav>
  </nav>;
}

// On desktop, the first heading in the upper half of the reading panel
// wins. On phones the picker follows the last heading past the header.
function useSection(sections,mobile) {
  const [current,setCurrent]=useState('top');
  useLayoutEffect(()=>{
    if (!sections?.length) return;
    const headings=sections.map(([id])=>document.getElementById(id)).filter(Boolean);
    const panel=document.querySelector('.doc-panel');
    const update=()=>{
      if (mobile) {
        const heading=headings.findLast(h=>h.getBoundingClientRect().top<=97);
        setCurrent(heading?.id||'top');
      } else {
        const top=panel.getBoundingClientRect().top;
        const bounds=headings.map(h=>h.getBoundingClientRect());
        const index=bounds.findIndex(r=>r.bottom>top && r.top<=top+panel.clientHeight/2);
        const before=bounds.findLastIndex(r=>r.top<=top);
        setCurrent(headings[index<0?before:index]?.id||'top');
      }
    };
    const scroller=mobile?window:panel;
    scroller.addEventListener('scroll',update,{passive:true});
    const resize=new ResizeObserver(update);
    resize.observe(document.querySelector('.prose'));
    update();
    return ()=>{resize.disconnect();scroller.removeEventListener('scroll',update);};
  },[sections,mobile]);
  return current;
}

function SectionLink({id,label,selected}) {
  const ref=useRef(null);
  return <Link ref={ref} href={'#'+id} aria-current={selected?'location':undefined}
    style={pressScale(ref)} className={state=>s.tocLink({...state,isCurrent:selected})}>
    {state=><><span aria-hidden="true" className={s.tocMark({...state,isCurrent:selected})}/><span>{label}</span></>}
  </Link>;
}

function MarkdownActions({base,path}) {
  const [copied,setCopied]=useState(false);
  const [pending,setPending]=useState(false);
  const timer=useRef();
  const href=base+path+'page.md';
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  async function copy() {
    try {
      setPending(true);
      const response=await fetch(href);
      if (!response.ok) throw Error();
      await navigator.clipboard.writeText(await response.text());
      clearTimeout(timer.current);
      setCopied(true);
      timer.current=setTimeout(()=>setCopied(false),2000);
    } catch {
      ToastQueue.negative('Could not copy Markdown. Use Markdown options to open the file.');
    } finally {
      setPending(false);
    }
  }
  return <div className="markdown-tools js-only">
    <ActionButton isQuiet isPending={pending} onPress={copy} aria-label={copied?'Copied Markdown':'Copy for LLM'}>
      {copied?<Checkmark/>:<Copy/>}<Text>Copy for LLM</Text>
    </ActionButton>
    <MenuTrigger align="end">
      <ActionButton isQuiet aria-label="Markdown options"><More/></ActionButton>
      <Menu>
        <MenuItem id="view" href={href} target="_blank">View as Markdown</MenuItem>
        <MenuItem id="download" href={href} download>Download Markdown</MenuItem>
        <MenuItem id="agents" href={base+'agents/'}>Use with your agent</MenuItem>
      </Menu>
    </MenuTrigger>
  </div>;
}

export function Contents({sections,base,path}) {
  const ref=useRef(null);
  const current=useSection(sections,false);
  useLayoutEffect(()=>{
    const list=ref.current;
    if (!list) return;
    const update=()=>updateMask(list,true);
    const resize=new ResizeObserver(update);
    resize.observe(list);
    const active=list.querySelector('[aria-current]');
    if (active) {
      const item=active.getBoundingClientRect(), bounds=list.getBoundingClientRect();
      if (item.top<bounds.top || item.bottom>bounds.bottom)
        list.scrollTop+=item.top-bounds.top-list.clientHeight/2;
    }
    update();
    return ()=>resize.disconnect();
  },[current]);
  if (!sections.length) return null;
  return <aside className="toc">
    <div className={'toc-heading '+s.tocTitle}>On this page</div>
    <nav ref={ref} aria-label="On this page" onScroll={e=>updateMask(e.currentTarget,true)}>
      {sections.map(([id,label])=><SectionLink key={id} id={id} label={label} selected={current===id}/>)}
    </nav>
    <Divider size="S" UNSAFE_style={{marginBlock:12}}/>
    <MarkdownActions base={base} path={path}/>
    <Link className={'static-markdown '+s.navLink({})} href={base+path+'page.md'}>View as Markdown</Link>
  </aside>;
}

export function MobileContents({sections,title}) {
  const current=useSection(sections,true);
  const ref=useRef(null);
  useLayoutEffect(()=>{
    const element=ref.current;
    const header=element.closest('header');
    const update=()=>{
      const progress=Math.max(0,Math.min(1,(scrollY-24)/40));
      header.style.setProperty('--toc-progress',progress);
      header.toggleAttribute('data-toc',progress>=0.5);
      element.inert=progress<0.5;
    };
    update();
    window.addEventListener('scroll',update,{passive:true});
    return ()=>{
      window.removeEventListener('scroll',update);
      header.removeAttribute('data-toc');
      header.style.removeProperty('--toc-progress');
    };
  },[]);
  return <div className="mobile-contents js-only" ref={ref}>
    <Picker aria-label="Table of contents" value={current} isQuiet size="L" UNSAFE_style={{width:'100%'}}>
      {[['top',title],...sections].map(([id,label])=>
        <PickerItem key={id} id={id} href={'#'+id}>{label}</PickerItem>)}
    </Picker>
  </div>;
}
