// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {ActionButton, ActionMenu, Keyboard, Menu, MenuItem, MenuTrigger, SubmenuTrigger, Text} from '@react-spectrum/s2';

function SharedColumnsMenu({trace, rtl}) {
  const [content, setContent] = useState({description:'', shortcut:false, showExport:true});
  window.updateIntrinsicMenu = update => setContent(current => ({...current, ...update}));
  return <div dir={rtl ? 'rtl' : 'ltr'} style={{position:'absolute', left:24, top:24}}>
    <MenuTrigger onOpenChange={value => trace.push(['open', value])}>
      <ActionButton>Actions</ActionButton>
      <Menu aria-label="Actions" onAction={key => trace.push(['action', key])}>
        <MenuItem id="save"><Text slot="label">Save</Text>
          {content.description && <Text slot="description">{content.description}</Text>}
        </MenuItem>
        {content.showExport && <MenuItem id="export"><Text slot="label">Export</Text>
          {content.shortcut && <Keyboard>Ctrl+Shift+E</Keyboard>}
        </MenuItem>}
        <MenuItem id="close">Close</MenuItem>
      </Menu>
    </MenuTrigger>
  </div>;
}

export function IntrinsicMenuFixture({control, label, size, fixed, edge, rtl, neighbour, trace}) {
  if (control === 'shared-columns') return <SharedColumnsMenu rtl={rtl} trace={trace}/>;
  if (control === 'empty-menu') return <div style={{position:'absolute',left:24,top:24}}>
    <MenuTrigger onOpenChange={value => trace.push(['open',value])}>
      <ActionButton>Actions</ActionButton>
      <Menu aria-label="Actions">{[]}</Menu>
    </MenuTrigger>
  </div>;
  return <CascadeMenu control={control} label={label} size={size} fixed={fixed} edge={edge} neighbour={neighbour} trace={trace}/>;
}

function CascadeMenu({control, label, size, fixed, edge, neighbour, trace}) {
  const [content, setContent] = useState({label, child:'PDF', trigger:'Actions'});
  window.updateIntrinsicMenu = update => setContent(current => ({...current, ...update}));
  const action = key => trace.push(['action', key]);
  const open = value => trace.push(['open', value]);
  const menuStyle = fixed ? {width:160} : undefined;
  const anchor = {position:'absolute', [edge]:24, top:24};
  const items = <>
    {neighbour==='sibling' ? <SubmenuTrigger>
      <MenuItem id="export">{content.label}</MenuItem>
      <Menu aria-label="Export options" onAction={action} UNSAFE_style={menuStyle}>
        <MenuItem id="csv">CSV</MenuItem>
      </Menu>
    </SubmenuTrigger> : <MenuItem id="export" isDisabled={neighbour==='disabled'}>{content.label}</MenuItem>}
    <SubmenuTrigger>
      <MenuItem id="more">More</MenuItem>
      <Menu aria-label="More" onAction={action} UNSAFE_style={menuStyle}>
        <MenuItem id="pdf">{content.child}</MenuItem>
        <MenuItem id="svg">SVG</MenuItem>
      </Menu>
    </SubmenuTrigger>
  </>;
  if (control === 'action-menu') {
    return <div style={anchor}>
      <ActionMenu aria-label="Actions" size={size} menuSize={size} onAction={action} onOpenChange={open}>
        {items}
      </ActionMenu>
    </div>;
  }
  return <div style={anchor}>
    <MenuTrigger onOpenChange={open}>
      <ActionButton size={size} UNSAFE_style={fixed ? {width:128} : undefined}>{content.trigger}</ActionButton>
      <Menu aria-label="Actions" size={size} onAction={action} UNSAFE_style={menuStyle}>{items}</Menu>
    </MenuTrigger>
  </div>;
}
