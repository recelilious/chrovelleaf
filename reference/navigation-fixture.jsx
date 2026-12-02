import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  Breadcrumb, Breadcrumbs, createIcon, Provider, SideNav, SideNavHeader, SideNavItem, SideNavItemContent,
  SideNavItemLink, SideNavPanel, SideNavSection, Tag, TagGroup, Text,
} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';
import './navigation-fixture.css';

const crumbs = ['Home', 'Documents', 'Shared', 'Reports', 'Summary', 'Details'];
const query = new URLSearchParams(location.search);
const initialTags = query.has('tag-keys') ? ['Alpha', 'Beta'] : ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
const Marker = createIcon(props => <svg viewBox="0 0 14 14" {...props}>
  <path fill="var(--iconPrimary)" fillRule="evenodd" d="M3 3h8v8H3z M4 4v6h6V4z" />
</svg>);
window.navigationEvents = [];
const record = (kind, data) => window.navigationEvents.push([kind, data]);

function Fixture() {
  const [tags, setTags] = useState(initialTags);
  const [selected, setSelected] = useState(new Set());
  const [route, setRoute] = useState('#usage');
  const [expanded, setExpanded] = useState(new Set());
  const [collapsed, setCollapsed] = useState(false);
  const width = Number(query.get('width') ?? 600);
  const density = query.has('coarse');
  const disabled = query.has('disabled');
  const size = query.get('size') ?? 'M';
  return <Provider locale={query.has('rtl') ? 'ar' : 'en-US'} scale={density ? 'large' : 'medium'} background="base"
    UNSAFE_className="navigation-reference" router={{navigate(target) {record('route', target); setRoute(target);}}}>
    <div id="crumbs" style={{width}}>
      <Breadcrumbs aria-label="Location" size={size === 'L' ? 'L' : 'M'} isDisabled={disabled}
        onAction={key => record('breadcrumb', key)}>
        {crumbs.map(label => <Breadcrumb id={label} key={label} href={'#' + label.toLowerCase()}>{label}</Breadcrumb>)}
      </Breadcrumbs>
    </div>
    <SideNavPanel aria-label="Workspace panel" UNSAFE_className="fixture-panel" UNSAFE_style={{height: 245}}
      isCollapsed={collapsed} onCollapsedChange={value => {record('panel', value); setCollapsed(value);}}>
      <SideNav aria-label="Workspace" selectedRoute={route} expandedKeys={expanded}
        disabledKeys={new Set(['blocked'])}
        onExpandedChange={keys => {record('expanded', [...keys]); setExpanded(keys);}}>
        {query.has('parts') ? <SideNavSection id="standalone">
          <SideNavHeader>Standalone parts</SideNavHeader>
          <SideNavItem id="content" textValue="Content"><SideNavItemContent><Text>Content</Text></SideNavItemContent></SideNavItem>
          <SideNavItem id="activity" href="#activity" textValue="Activity">
            <SideNavItemContent><SideNavItemLink><Text>Activity</Text></SideNavItemLink></SideNavItemContent>
          </SideNavItem>
          <SideNavItem id="auxiliary" textValue="Auxiliary item"><SideNavItemContent><Text>Auxiliary item</Text></SideNavItemContent></SideNavItem>
        </SideNavSection> : <SideNavSection id="workspace">
          <SideNavHeader>Workspace</SideNavHeader>
          <SideNavItem id="home" href="#home" textValue="Home"><SideNavItemContent><SideNavItemLink><Marker /><Text>Home</Text></SideNavItemLink></SideNavItemContent></SideNavItem>
          <SideNavItem id="reports" textValue="Reports" hasChildItems>
            <SideNavItemContent><Marker /><Text>Reports</Text></SideNavItemContent>
            <SideNavItem id="usage" href="#usage" textValue="Usage"><SideNavItemContent><SideNavItemLink><Marker /><Text>Usage</Text></SideNavItemLink></SideNavItemContent></SideNavItem>
          </SideNavItem>
          <SideNavItem id="blocked" textValue="Blocked" href="#blocked"><SideNavItemContent><SideNavItemLink><Marker /><Text>Blocked</Text></SideNavItemLink></SideNavItemContent></SideNavItem>
          <SideNavItem id="settings" textValue="Settings" href="#settings"><SideNavItemContent><SideNavItemLink><Marker /><Text>Settings</Text></SideNavItemLink></SideNavItemContent></SideNavItem>
        </SideNavSection>}
      </SideNav>
    </SideNavPanel>
    <div id="tags" style={{width: Math.min(width, 240)}}>
      <TagGroup label="Topics" size={size} disabledKeys={new Set(['Gamma'])} maxRows={1}
        selectionMode="multiple" isEmphasized selectedKeys={selected} description="Assigned topics"
        onSelectionChange={keys => {record('selected', [...keys]); setSelected(keys);}}
        onRemove={keys => {
          record('removed', [...keys]); setTags(tags.filter(tag => !keys.has(tag)));
          setSelected(new Set([...selected].filter(key => !keys.has(key))));
        }}>
        {tags.map(label => <Tag key={label} id={label}>{label}</Tag>)}
      </TagGroup>
    </div>
  </Provider>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
