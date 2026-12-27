// SPDX-License-Identifier: Apache-2.0
import React, {useLayoutEffect, useState} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {Provider} from '@react-spectrum/s2/Provider';
import {Link} from '@react-spectrum/s2/Link';
import {Heading} from '@react-spectrum/s2/Heading';
import {Text} from '@react-spectrum/s2/Text';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {ToastContainer} from '@react-spectrum/s2/Toast';
import {Divider} from '@react-spectrum/s2/Divider';
import {SideNav, SideNavItem, SideNavItemContent, SideNavItemLink, SideNavSection, SideNavHeader} from '@react-spectrum/s2/SideNav';
import {Breadcrumbs, Breadcrumb} from '@react-spectrum/s2/Breadcrumbs';
import {s} from 'site-styles';
import '@react-spectrum/s2/page.css';
import './site.css';
import {Header, Footer} from './chrome.jsx';
import {Home} from './home.jsx';
import {Article} from './article.jsx';
import {usePage,validPage} from './navigation.jsx';

function Directory({base,groups}) {
  const [query,setQuery]=useState('');
  const words=query.trim().toLowerCase().split(/\s+/);
  const results=groups.map(({title,id,names})=>({
    title,id,names:names.filter(n=>words.every(w=>(n+' '+title).toLowerCase().includes(w)))
  })).filter(group=>group.names.length);
  const count=results.reduce((n,g)=>n+g.names.length,0);
  return <section className="shell directory">
    <Text UNSAFE_className={s.detail}>Preview 8 · Reference</Text>
    <Heading level={1} UNSAFE_className={s.h1}>Components</Heading>
    <p className={s.lead}>Explore 136 visual controls and the Collection model. Try the original Adobe web behavior, then see the native Slint API, example command and platform evidence.</p>
    <div className="filter js-only">
      <SearchField aria-label="Filter components" size="L" value={query} onChange={setQuery}
        UNSAFE_style={{width:'100%'}} label="Filter by name or family" />
      <output className={s.small} aria-live="polite">{count} {count===1?'import':'imports'}</output>
    </div>
    <div className="catalog">{results.map(({title,id,names})=><section key={id} id={id}>
      <Heading level={2} UNSAFE_className={s.h3}>{title}</Heading>
      <div className={'names '+s.grid}>{names.map(n=>
        <Link key={n} href={base+'components/'+n+'/'} isQuiet isStandalone variant="secondary"
          UNSAFE_className={s.note+' '+s.ui}>{n}</Link>)}</div>
    </section>)}</div>
    {!count && <p id="empty">No matching imports. Try “Button” or “Text”.</p>}
  </section>;
}

function destination(base,url,title) {
  return <SideNavItem key={url} id={url} href={base+url} textValue={title}>
    <SideNavItemContent><SideNavItemLink><Text>{title}</Text></SideNavItemLink></SideNavItemContent>
  </SideNavItem>;
}

function Sidebar({base,path,family,guides,groups}) {
  return <aside className="sidebar">
    <SideNav aria-label="Documentation" selectedRoute={base+path} defaultExpandedKeys={family?[family]:[]}>
      <SideNavSection id="learn">
        <SideNavHeader>Learn</SideNavHeader>
        {guides.map(([to,title])=>destination(base,to,title))}
      </SideNavSection>
      <SideNavSection id="reference">
        <SideNavHeader>Reference</SideNavHeader>
        {destination(base,'components/','All components')}
        {groups.map(group=><SideNavItem key={group.id} id={group.id} textValue={group.title} hasChildItems>
          <SideNavItemContent><Text>{group.title}</Text></SideNavItemContent>
          {group.names.map(name=>destination(base,'components/'+name+'/',name))}
        </SideNavItem>)}
      </SideNavSection>
    </SideNav>
  </aside>;
}

function Guide(props) {
  const {base,title,category,family,sections,blocks,release}=props;
  return <div className="shell doc">
    <Sidebar {...props}/>
    <article className="prose">
      <Breadcrumbs aria-label="Location">
        <Breadcrumb href={base+(family?'components/':'guides/first-window/')}>{family?'Components':'Guides'}</Breadcrumb>
        <Breadcrumb>{category}</Breadcrumb>
      </Breadcrumbs>
      <Heading level={1} UNSAFE_className={s.h1}>{title}</Heading>
      <Article blocks={blocks} base={base} title={title}/>
    </article>
    <aside className={'toc '+s.small}>
      <Text UNSAFE_className={s.detail}>On this page</Text>
      {sections.map(([id,label])=><Link key={id} href={'#'+id} isQuiet variant="secondary">{label}</Link>)}
      <Divider size="S"/>
      <Link href={release} isStandalone>Preview 8</Link>
    </aside>
  </div>;
}

export function Site(initial) {
  const {page:props,router}=usePage(initial);
  const {base,path,repo}=props;
  // Inherit page.css and the pre-paint scheme during SSR and hydration.
  // An explicit light Provider here would override a saved dark preference.
  const [theme,setTheme]=useState();
  function change(next) {
    document.documentElement.dataset.theme=next;
    document.documentElement.dataset.colorScheme=next;
    setTheme(next);
    try { localStorage.setItem('chrovelleaf.theme',next); } catch {}
  }
  useLayoutEffect(()=>{
    setTheme(document.documentElement.dataset.colorScheme);
    document.documentElement.classList.add('js');
    document.documentElement.dataset.ready='true';
  },[]);
  return <Provider router={router} colorScheme={theme} locale="en-US" background="base" UNSAFE_className={'site-provider '+s.body}>
    <Link href="#main" UNSAFE_className={'skip '+s.note}>Skip to content</Link>
    <Header {...props} theme={theme} onTheme={change}/>
    <main id="main" key={path} tabIndex={-1}>
      {!path?<Home base={base} release={props.release}/>:path==='components/'?<Directory {...props}/>:<Guide {...props}/>}
    </main>
    <Footer base={base} repo={repo}/>
    <ToastContainer/>
  </Provider>;
}

function start() {
  const root=document.getElementById('docs');
  if (!root) return;
  const html=document.documentElement;
  // React can remove the entire server tree on an uncaught render error.
  // Retain an inert snapshot so that even then the links and guides work.
  const backup=root.cloneNode(true);
  const originalPath=location.pathname;
  function recover(error) {
    // A later route has its own self-contained static document and snapshot.
    if (location.pathname!==originalPath) return location.reload();
    html.classList.remove('js');
    html.dataset.ready='static';
    if (root.isConnected) root.replaceWith(backup);
    console.error('Interactive documentation unavailable. Restored the static page.',error);
  }
  try {
    const data=JSON.parse(document.getElementById('page-data').textContent);
    // Old HTML supplied the shared data separately. Never hydrate an
    // incomplete tree, even if a previously cached script has the old shape.
    const props=data.nav ? data : {...window.docs,...data};
    if (!validPage(props)) {
      throw new Error('Missing documentation data');
    }
    hydrateRoot(root,<Site {...props}/>,{onUncaughtError:recover});
  } catch(error) {
    recover(error);
  }
}
if (typeof document!=='undefined') start();
