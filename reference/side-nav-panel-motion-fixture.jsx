import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  createIcon, Provider, SideNav, SideNavHeader, SideNavItem,
  SideNavItemContent, SideNavItemLink, SideNavPanel, SideNavSection, Text,
} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const Marker = createIcon(props => <svg viewBox="0 0 14 14" {...props}>
  <path fill="var(--iconPrimary)" fillRule="evenodd" d="M3 3h8v8H3z M4 4v6h6V4z" />
</svg>);

window.sideNavMotion = {
  react: React.version,
  viewTransitions: typeof React.ViewTransition !== 'undefined',
  events: [],
};

function Fixture() {
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(new Set(['reports']));
  const [route, setRoute] = useState('#usage');
  window.sideNavMotion.route = route;
  const record = (kind, value) => window.sideNavMotion.events.push({kind, value, time: performance.now()});
  return <Provider locale="en-US" background="base"
    UNSAFE_style={{'--s2-font-family-sans': 'Arial', height: 560, padding: 16}}
    router={{navigate(target) {record('route', target); setRoute(target);}}}>
    <SideNavPanel aria-label="Workspace panel" UNSAFE_className="motion-panel" UNSAFE_style={{height: 300}}
      isCollapsed={collapsed} onCollapsedChange={value => {record('panel', value); setCollapsed(value);}}>
      <SideNav aria-label="Workspace" selectedRoute={route} expandedKeys={expanded}
        onExpandedChange={setExpanded} disabledKeys={new Set(['blocked'])}>
        <SideNavSection id="workspace">
          <SideNavHeader><span data-motion-header>Workspace</span></SideNavHeader>
          <SideNavItem id="home" href="#home" textValue="Home">
            <SideNavItemContent><SideNavItemLink><Marker /><Text>Home</Text></SideNavItemLink></SideNavItemContent>
          </SideNavItem>
          <SideNavItem id="reports" textValue="Reports" hasChildItems>
            <SideNavItemContent><Marker /><Text>Reports</Text></SideNavItemContent>
            <SideNavItem id="usage" href="#usage" textValue="Usage">
              <SideNavItemContent><SideNavItemLink><Marker /><Text>Usage</Text></SideNavItemLink></SideNavItemContent>
            </SideNavItem>
          </SideNavItem>
        </SideNavSection>
        <SideNavSection id="admin">
          <SideNavHeader><span data-motion-header>Administration</span></SideNavHeader>
          <SideNavItem id="blocked" href="#blocked" textValue="Blocked">
            <SideNavItemContent><SideNavItemLink><Marker /><Text>Blocked</Text></SideNavItemLink></SideNavItemContent>
          </SideNavItem>
          <SideNavItem id="settings" href="#settings" textValue="Settings">
            <SideNavItemContent><SideNavItemLink><Marker /><Text>Settings</Text></SideNavItemLink></SideNavItemContent>
          </SideNavItem>
        </SideNavSection>
      </SideNav>
    </SideNavPanel>
  </Provider>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
