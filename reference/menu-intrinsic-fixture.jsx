// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {ActionButton, ActionMenu, Menu, MenuItem, MenuTrigger, SubmenuTrigger} from '@react-spectrum/s2';

export function IntrinsicMenuFixture({control, label, size, fixed, trace}) {
  const [content, setContent] = useState({label, child:'PDF', trigger:'Actions'});
  window.updateIntrinsicMenu = update => setContent(current => ({...current, ...update}));
  const action = key => trace.push(['action', key]);
  const open = value => trace.push(['open', value]);
  const menuStyle = fixed ? {width:160} : undefined;
  const items = <>
    <MenuItem id="export">{content.label}</MenuItem>
    <SubmenuTrigger>
      <MenuItem id="more">More</MenuItem>
      <Menu aria-label="More" onAction={action} UNSAFE_style={menuStyle}>
        <MenuItem id="pdf">{content.child}</MenuItem>
        <MenuItem id="svg">SVG</MenuItem>
      </Menu>
    </SubmenuTrigger>
  </>;
  if (control === 'action-menu') {
    return <div style={{position:'absolute', left:24, top:24}}>
      <ActionMenu aria-label="Actions" size={size} menuSize={size} onAction={action} onOpenChange={open}>
        {items}
      </ActionMenu>
    </div>;
  }
  return <div style={{position:'absolute', left:24, top:24}}>
    <MenuTrigger onOpenChange={open}>
      <ActionButton size={size} UNSAFE_style={fixed ? {width:128} : undefined}>{content.trigger}</ActionButton>
      <Menu aria-label="Actions" size={size} onAction={action} UNSAFE_style={menuStyle}>{items}</Menu>
    </MenuTrigger>
  </div>;
}
