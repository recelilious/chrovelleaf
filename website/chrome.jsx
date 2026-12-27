// SPDX-License-Identifier: Apache-2.0
import React, {useRef} from 'react';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {pressScale} from '@react-spectrum/s2/pressScale';
import {Divider} from '@react-spectrum/s2/Divider';
import {Link as AriaLink} from 'react-aria-components/Link';
import {Button as AriaButton} from 'react-aria-components/Button';
import {Link} from '@react-spectrum/s2/Link';
import {Menu, MenuItem, MenuTrigger, Text} from '@react-spectrum/s2/Menu';
import ContrastIcon from '@react-spectrum/s2/icons/Contrast';
import LightenIcon from '@react-spectrum/s2/icons/Lighten';
import MenuIcon from '@react-spectrum/s2/icons/MenuHamburger';
import {s} from 'site-styles';
import {icon} from './graphics.mjs';
import {DocumentationSearch} from './search.jsx';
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

export function Header({base, path, nav, search, groups, repo, theme, onTheme, children}) {
  return <header className={'ch-header ' + s.layer1}>
    <div className="shell ch-header-row">
      <Brand header base={base} current={currentLocation(path,'')}/>
      {children}
      <DocumentationSearch base={base} search={search} groups={groups} path={path}/>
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
