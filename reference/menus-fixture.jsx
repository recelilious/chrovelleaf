import React from 'react';
import {createRoot} from 'react-dom/client';
import {
  ActionButton, ActionMenu, ComboBox, ComboBoxItem, ComboBoxSection, ContextualHelpPopover,
  Content, Header, Heading, Menu, MenuItem, MenuSection, MenuTrigger, Picker, PickerItem,
  PickerSection, Provider, SearchField, SubmenuTrigger, UnavailableMenuItemTrigger,
} from '@react-spectrum/s2';
import {Autocomplete, useFilter} from '@react-spectrum/s2/Autocomplete';
import '@react-spectrum/s2/page.css';

const trace = window.menuTrace = [];
const action = key => trace.push(['action', key]);

function Commands({children}) {
  return <Menu onAction={action} UNSAFE_style={{width: 180}}>{children}</Menu>;
}

function MenuExample() {
  return <MenuTrigger onOpenChange={open => trace.push(['menu', open])}>
    <ActionButton>Actions</ActionButton>
    <Commands>
      <MenuItem id="edit">Edit</MenuItem>
      <MenuItem id="archive" isDisabled>Archive</MenuItem>
      <SubmenuTrigger>
        <MenuItem id="more">Move to</MenuItem>
        <Commands>
          <SubmenuTrigger><MenuItem id="folder">Folder</MenuItem><Commands><MenuItem id="local">Local</MenuItem></Commands></SubmenuTrigger>
          <MenuItem id="cloud">Cloud</MenuItem>
        </Commands>
      </SubmenuTrigger>
      <UnavailableMenuItemTrigger isUnavailable>
        <MenuItem id="export">Export</MenuItem>
        <ContextualHelpPopover><Heading>Export</Heading><Content>Save the file before exporting.</Content></ContextualHelpPopover>
      </UnavailableMenuItemTrigger>
      <MenuSection><Header>Tools</Header><MenuItem id="rename">Rename</MenuItem></MenuSection>
    </Commands>
  </MenuTrigger>;
}

function Materials({Section, Item}) {
  return [
    <Section key="stone"><Header>Stone</Header><Item id="granite">Granite</Item><Item id="marble" isDisabled>Marble</Item></Section>,
    <Section key="wood"><Header>Wood</Header><Item id="maple">Maple</Item><Item id="oak">Oak</Item></Section>,
  ];
}

function PickerExample() {
  return <Picker label="Material" onSelectionChange={key => trace.push(['picker', key])} UNSAFE_style={{width: 192}}>
    {Materials({Section: PickerSection, Item: PickerItem})}
  </Picker>;
}

function ComboExample() {
  return <ComboBox label="Search materials" onSelectionChange={key => trace.push(['combo', key])}
    onInputChange={query => trace.push(['edit', query])} UNSAFE_style={{width: 192}}>
    {Materials({Section: ComboBoxSection, Item: ComboBoxItem})}
  </ComboBox>;
}

function SearchExample() {
  const {contains} = useFilter({sensitivity: 'base'});
  return <Autocomplete filter={contains}>
    <SearchField label="Autocomplete" />
    <Menu aria-label="Suggestions" onAction={action}>
      <MenuItem id="granite">Granite</MenuItem><MenuItem id="maple">Maple</MenuItem><MenuItem id="oak">Oak</MenuItem>
    </Menu>
  </Autocomplete>;
}

function Anchor({x, y, children}) {
  return <div style={{position: 'absolute', left: x, top: y}}>{children}</div>;
}

const review = new URLSearchParams(location.search).has('review');

function Review() {
  return <>
    <Anchor x={32} y={32}><MenuTrigger>
      <ActionButton>Review menu</ActionButton>
      <Menu onAction={action}>
        <MenuItem id="apple">Apple</MenuItem><MenuItem id="apricot">Apricot</MenuItem>
        <MenuItem id="save-as">Save as</MenuItem><MenuItem id="save-all">Save all</MenuItem>
      </Menu>
    </MenuTrigger></Anchor>
    <Anchor x={423} y={16}><div id="review-field">
      <ComboBox label="Review combo" UNSAFE_style={{width: 192}} onSelectionChange={key => trace.push(['review-combo', key])}>
        <ComboBoxItem id="fruit-apple">Apple</ComboBoxItem><ComboBoxItem id="fruit-apricot">Apricot</ComboBoxItem>
      </ComboBox>
    </div></Anchor>
    <Anchor x={423} y={160}><ActionButton>Next control</ActionButton></Anchor>
  </>;
}

createRoot(document.getElementById('app')).render(
  <Provider locale="en-US" background="base" UNSAFE_style={{width: 640, height: 470, fontFamily: 'Arial'}}>
    {review ? <Review /> : <>
      <Anchor x={32} y={32}><MenuExample /></Anchor>
      <Anchor x={148} y={32}><ActionMenu onAction={action}><MenuItem id="edit">Edit</MenuItem></ActionMenu></Anchor>
      <Anchor x={215} y={16}><PickerExample /></Anchor>
      <Anchor x={423} y={16}><ComboExample /></Anchor>
      <Anchor x={215} y={90}><SearchExample /></Anchor>
    </>}
  </Provider>
);
