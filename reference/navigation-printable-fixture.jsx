import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ActionButton, Provider, SideNav, SideNavItem, SideNavItemContent, SideNavItemLink, TagGroup, Tag, Text} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const query = new URLSearchParams(location.search);
const kind = query.get('kind');
const locale = query.get('locale');
const events = [];
const keys = [];
window.printableProbe = {events, keys};
const labels = locale ? [['a', 'Beta'], ['accent', 'Älg'], ['plain', 'Atlas']]
  : [['a', 'Alpha'], ['accent', 'Éclair'], ['plain', 'Eagle']];
const side = kind.startsWith('side');
const disabledKeys = query.has('disabled') ? ['accent'] : [];
const linked = (key, label) => <SideNavItem key={key} id={key} href={'#' + key} textValue={label}>
  <SideNavItemContent><SideNavItemLink><Text>{label}</Text></SideNavItemLink></SideNavItemContent>
</SideNavItem>;
const rows = labels.map(([key, label]) => key === 'a' && kind !== 'side-link'
  ? <SideNavItem key={key} id={key} textValue={label}>
      <SideNavItemContent><Text>{label}</Text>{kind === 'side-child' && <ActionButton>Edit Alpha</ActionButton>}</SideNavItemContent>
      {linked('hidden', 'Archive')}
    </SideNavItem>
  : linked(key, label));

function AuditedNavigation() {
  const [current, setCurrent] = useState('');
  const route = target => {
    events.push(['route', target]);
    if (side) setCurrent(target);
  };
  return (
  <Provider locale={locale ?? 'en-US'} router={{navigate: route}}>
    <div onKeyDown={event => keys.push([event.key, event.defaultPrevented])}>
      {side ? <SideNav aria-label="Places" disabledKeys={disabledKeys} selectedRoute={current}
        onExpandedChange={keys => events.push(['expanded', [...keys]])}>{rows}</SideNav>
        : <TagGroup aria-label="Labels" selectionMode="single" disabledKeys={disabledKeys}
          onSelectionChange={keys => events.push(['selected', [...keys]])}
          onRemove={kind === 'tag-removable' ? keys => events.push(['remove', [...keys]]) : undefined}>
          {labels.map(([key, label]) => <Tag id={key} key={key} textValue={label}
            href={kind === 'tag-link' ? '#' + key : undefined}>{label}</Tag>)}
        </TagGroup>}
    </div>
  </Provider>
  );
}

createRoot(document.getElementById('app')).render(<AuditedNavigation />);
