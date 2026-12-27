// SPDX-License-Identifier: Apache-2.0
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {Autocomplete} from '@react-spectrum/s2/Autocomplete';
import {Content, Dialog, DialogTrigger, Heading} from '@react-spectrum/s2/Dialog';
import {Keyboard} from '@react-spectrum/s2/Keyboard';
import {Link} from '@react-spectrum/s2/Link';
import {Menu, MenuItem, MenuTrigger, Text} from '@react-spectrum/s2/Menu';
import {SearchField} from '@react-spectrum/s2/SearchField';
import ContrastIcon from '@react-spectrum/s2/icons/Contrast';
import MenuIcon from '@react-spectrum/s2/icons/MenuHamburger';
import SearchIcon from '@react-spectrum/s2/icons/Search';
import {s} from 'site-styles';
import {icon} from './graphics.mjs';
import './chrome.css';

function Brand({base}) {
  return <Link href={base} variant="secondary" isStandalone isQuiet UNSAFE_className="ch-brand ">
    <img alt="" width="34" height="34" src={base + 'assets/mark.svg'}/>
    <span className={s.brand}>Chrovelleaf</span>
  </Link>;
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
function DocumentationSearch({base, search}) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef(null);
  const results = useMemo(() => searchEntries(search, query), [search, query]);

  function changeOpen(open) {
    if (open) setQuery('');
    setOpen(open);
  }

  useEffect(() => {
    function shortcut(event) {
      if (event.isComposing || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // Let open modal overlays own their input. The search shortcut may still close this dialog.
      if (!isOpen && triggerRef.current?.UNSAFE_getDOMNode()?.closest('[aria-hidden="true"]')) return;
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
    <ActionButton ref={triggerRef} aria-label="Search documentation" aria-keyshortcuts="Control+K Meta+K"
      UNSAFE_className="search js-only " onPress={event => {
        // The embedded demos forward their shortcut by invoking click() on this button.
        if (event.pointerType === 'virtual') triggerRef.current?.focus();
      }}>
      <SearchIcon/>
      <Text UNSAFE_className="ch-search-label ">
        Search docs <Keyboard UNSAFE_className={'ch-shortcut ' + s.detail}>Ctrl / ⌘ K</Keyboard>
      </Text>
    </ActionButton>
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
                <Menu aria-label="Search results" items={results}>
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
  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  return <header className={'ch-header ' + s.layer1}>
    <div className="shell ch-header-row">
      <Brand base={base}/>
      <nav id="nav" className="ch-nav" aria-label="Site navigation">
        {nav.map(([url, label]) => {
          const current = currentLocation(path, url);
          return <Link key={url} href={base + url} aria-current={current}
            variant={current ? 'primary' : 'secondary'} isStandalone isQuiet={!current}>{label}</Link>;
        })}
      </nav>
      <div className="ch-header-tools">
        <DocumentationSearch base={base} search={search}/>
        <ActionButton UNSAFE_className="theme js-only " isQuiet aria-label={`Switch to ${nextTheme} theme`}
          onPress={() => onTheme(nextTheme)}>
          <ContrastIcon/>
        </ActionButton>
        <Link href={repo} aria-label="GitHub repository" variant="secondary" isStandalone isQuiet
          UNSAFE_className="ch-repository ">
          <span dangerouslySetInnerHTML={{__html: icon('github', 22)}}/>
        </Link>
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
