// SPDX-License-Identifier: Apache-2.0
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {pressScale} from '@react-spectrum/s2/pressScale';
import {Divider} from '@react-spectrum/s2/Divider';
import {Link as AriaLink} from 'react-aria-components/Link';
import {Button as AriaButton} from 'react-aria-components/Button';
import {Autocomplete} from '@react-spectrum/s2/Autocomplete';
import {Content, Dialog, DialogTrigger, Heading} from '@react-spectrum/s2/Dialog';
import {Keyboard} from '@react-spectrum/s2/Keyboard';
import {Link} from '@react-spectrum/s2/Link';
import {Menu, MenuItem, MenuTrigger, Text} from '@react-spectrum/s2/Menu';
import {SearchField} from '@react-spectrum/s2/SearchField';
import ContrastIcon from '@react-spectrum/s2/icons/Contrast';
import LightenIcon from '@react-spectrum/s2/icons/Lighten';
import MenuIcon from '@react-spectrum/s2/icons/MenuHamburger';
import SearchIcon from '@react-spectrum/s2/icons/Search';
import {s} from 'site-styles';
import {icon} from './graphics.mjs';
import './chrome.css';

// Adobe s2-docs uses links with press feedback for destinations, not a tab list.
function HeaderLink({className='',styles=s.navLink,...props}) {
  const ref=useRef(null);
  return <AriaLink {...props} ref={ref} className={state=>className+' '+styles(state)} style={pressScale(ref)}/>;
}

function Brand({base,header=false,current}) {
  const content=<>
    <img alt="" width="34" height="34" src={base + 'assets/mark.svg'}/>
    <span className={s.brand}>Chrovelleaf</span>
  </>;
  return header
    ? <HeaderLink href={base} aria-current={current} className="ch-brand" styles={s.navHome}>{content}</HeaderLink>
    : <Link href={base} variant="secondary" isStandalone isQuiet UNSAFE_className="ch-brand ">{content}</Link>;
}

function ThemeButton({theme,onTheme}) {
  const ref=useRef(null);
  const next=theme==='dark'?'light':'dark';
  return <AriaButton ref={ref} className={state=>'theme js-only '+s.themeButton(state)}
    style={pressScale(ref)} aria-label={`Switch to ${next} theme`} onPress={()=>onTheme(next)}>
    <span className="ch-theme-icon">
      <ContrastIcon UNSAFE_className="ch-contrast "/>
      <LightenIcon UNSAFE_className="ch-lighten "/>
    </span>
  </AriaButton>;
}

function currentLocation(path, url) {
  if (path === url) return 'page';
  if (url && path.split('/')[0] === url.split('/')[0]) return 'location';
}

// The pinned S2 Menu.tsx owns keyboard navigation and focus restoration.
// Exercise the mobile trigger by pointer and keyboard, then activate a route or press Escape.
function MobileNavigation({base, path, nav, repo}) {
  return <div className="ch-mobile-nav js-only">
    <MenuTrigger align="end">
      <ActionButton UNSAFE_className="hamburger " aria-label="Navigation" isQuiet>
        <MenuIcon/>
      </ActionButton>
      <Menu aria-label="Navigation">
        {nav.map(([url, label]) => <MenuItem key={url} id={url || 'overview'} href={base + url}
          aria-current={currentLocation(path, url)}>{label}</MenuItem>)}
        <MenuItem id="github" href={repo}>GitHub repository</MenuItem>
      </Menu>
    </MenuTrigger>
  </div>;
}

function searchEntries(search, query) {
  const term = query.trim().toLowerCase();
  const words = term.split(/\s+/);
  function rank({name}) {
    const match = name.toLowerCase();
    if (match === term) return 0;
    if (match.startsWith(term)) return 1;
    return match.includes(term) ? 2 : 3;
  }
  return search.filter(({name, category}) => {
    const text = `${name} ${category}`.toLowerCase();
    return words.every(word => text.includes(word));
  }).sort((a, b) => rank(a) - rank(b));
}

// SearchField.tsx and the public Autocomplete export use the pinned React Aria virtual focus.
// Exercise Ctrl or Cmd+K, type a component name, move with Up/Down, and activate with Enter.
function DocumentationSearch({base, search, path}) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef(null);
  const results = useMemo(() => searchEntries(search, query), [search, query]);
  useEffect(()=>setOpen(false),[path]);

  function changeOpen(open) {
    if (open) setQuery('');
    setOpen(open);
  }

  useEffect(() => {
    function shortcut(event) {
      if (event.isComposing || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // Let open modal overlays own their input. The search shortcut may still close this dialog.
      if (!isOpen && triggerRef.current?.closest('[aria-hidden="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (!isOpen) triggerRef.current?.focus();
      changeOpen(!isOpen);
    }
    document.addEventListener('keydown', shortcut, true);
    return () => document.removeEventListener('keydown', shortcut, true);
  }, [isOpen]);

  return <DialogTrigger isOpen={isOpen} onOpenChange={changeOpen}>
    <AriaButton ref={triggerRef} aria-label="Search documentation" aria-keyshortcuts="Control+K Meta+K"
      className={state=>'search js-only '+s.searchButton(state)} onPress={event => {
        // The embedded demos forward their shortcut by invoking click() on this button.
        if (event.pointerType === 'virtual') triggerRef.current?.focus();
      }}>
      <SearchIcon/>
      <span className="ch-search-label">Search docs</span>
      <kbd className={'ch-shortcut '+s.shortcut}>Ctrl / ⌘ K</kbd>
    </AriaButton>
    <Dialog size="M" isDismissible aria-label="Search documentation">
      {({close}) => <>
        <Heading slot="title">Search documentation</Heading>
        <Content>
          <div className="ch-search-body" onKeyDownCapture={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape') {
              // SearchField normally clears a nonempty input on Escape. Dismiss the whole search instead.
              event.preventDefault();
              event.stopPropagation();
              close();
            }
            if (event.key === 'Enter' && event.target.matches('input') &&
                !event.target.getAttribute('aria-activedescendant')) {
              const first = event.currentTarget.querySelector('[role="menuitem"]');
              if (first) {
                event.preventDefault();
                event.stopPropagation();
                first.click();
              }
            }
          }}>
            <Autocomplete inputValue={query} onInputChange={setQuery}>
              <SearchField aria-label="Search guides and components" placeholder="Search guides and components…"
                autoFocus UNSAFE_className="ch-search-field "/>
              <div className="ch-search-results">
                {!results.length && <p role="status" className={s.note}>No matches. Try a guide title or a component name.</p>}
                <Menu aria-label="Search results" items={results} onAction={close}>
                  {({name, path, category}) => <MenuItem id={path} href={base + path} textValue={name}>
                    <Text slot="label">{name}</Text>
                    <Text slot="description">{category===name?'Component':category}</Text>
                  </MenuItem>}
                </Menu>
              </div>
            </Autocomplete>
            <p className={'ch-search-hint ' + s.small + ' ' + s.muted}>
              <Keyboard>↑ ↓</Keyboard> Navigate <Keyboard>Enter</Keyboard> Open <Keyboard>Esc</Keyboard> Close
            </p>
          </div>
        </Content>
      </>}
    </Dialog>
  </DialogTrigger>;
}

export function Header({base, path, nav, search, repo, theme, onTheme}) {
  return <header className={'ch-header ' + s.layer1}>
    <div className="shell ch-header-row">
      <Brand header base={base} current={currentLocation(path,'')}/>
      <DocumentationSearch base={base} search={search} path={path}/>
      <div className="ch-header-tools">
        <nav id="nav" className="ch-nav" aria-label="Site navigation">
          {nav.filter(([url])=>url).map(([url,label])=>
            <HeaderLink key={url} href={base+url} aria-current={currentLocation(path,url)}>{label}</HeaderLink>)}
        </nav>
        <HeaderLink href={repo} aria-label="GitHub repository" styles={s.navIcon} className="ch-repository">
          <span dangerouslySetInnerHTML={{__html: icon('github', 20)}}/>
        </HeaderLink>
        <Divider orientation="vertical" UNSAFE_className="ch-divider js-only "/>
        <ThemeButton theme={theme} onTheme={onTheme}/>
        <MobileNavigation base={base} path={path} nav={nav} repo={repo}/>
      </div>
    </div>
  </header>;
}

export function Footer({base, repo}) {
  const links = [
    [base + 'examples/#sources-and-credits', 'Credits'],
    [base + 'web/notices.txt', 'Web licenses'],
    [base + 'assets/license.txt', 'Apache 2.0'],
    [base + 'assets/inter-license.txt', 'Inter OFL'],
    [repo, 'GitHub']
  ];
  return <footer className={'ch-footer ' + s.layer1}>
    <div className="shell ch-footer-row">
      <div>
        <Brand base={base}/>
        <p className={'ch-footer-note ' + s.small + ' ' + s.muted}>Independent implementation of Adobe Spectrum 2.</p>
      </div>
      <nav className="ch-footer-links" aria-label="Site information">
        {links.map(([href, label]) => <Link key={href} href={href} variant="secondary"
          isStandalone isQuiet>{label}</Link>)}
      </nav>
    </div>
  </footer>;
}
