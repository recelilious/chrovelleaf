// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {ActionButton, ActionMenu, Menu, MenuItem, MenuTrigger, SubmenuTrigger} from '@react-spectrum/s2';

export function CoarseMenuFixture({edge, control, trace}) {
  const action = key => trace.push(['action', key]);
  const open = value => trace.push(['open', value]);
  const items = <>
    <MenuItem id="export">Export</MenuItem>
    <SubmenuTrigger>
      <MenuItem id="more">More</MenuItem>
      <Menu aria-label="More" onAction={action}>
        <MenuItem id="pdf">PDF</MenuItem>
        <MenuItem id="disabled" isDisabled>SVG</MenuItem>
      </Menu>
    </SubmenuTrigger>
  </>;
  return <div style={{position:'absolute', left:24, [edge]:24}}>
    {control === 'action-menu'
      ? <ActionMenu aria-label="Actions" onAction={action} onOpenChange={open}>{items}</ActionMenu>
      : <MenuTrigger onOpenChange={open}>
          <ActionButton>Actions</ActionButton>
          <Menu aria-label="Actions" onAction={action}>{items}</Menu>
        </MenuTrigger>}
  </div>;
}
