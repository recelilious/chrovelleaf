// SPDX-License-Identifier: Apache-2.0
import React, {useEffect, useState} from 'react';
import {CalendarDate, Time} from '@internationalized/date';
import {ActionButton} from '@react-spectrum/s2/ActionButton';
import {ActionMenu} from '@react-spectrum/s2/ActionMenu';
import {Autocomplete, useFilter} from '@react-spectrum/s2/Autocomplete';
import {Calendar} from '@react-spectrum/s2/Calendar';
import {ColorArea} from '@react-spectrum/s2/ColorArea';
import {ColorField} from '@react-spectrum/s2/ColorField';
import {ColorSlider} from '@react-spectrum/s2/ColorSlider';
import {ColorSwatch} from '@react-spectrum/s2/ColorSwatch';
import {ColorSwatchPicker} from '@react-spectrum/s2/ColorSwatchPicker';
import {ColorWheel} from '@react-spectrum/s2/ColorWheel';
import {ComboBox, ComboBoxItem, ComboBoxSection} from '@react-spectrum/s2/ComboBox';
import {DateField} from '@react-spectrum/s2/DateField';
import {DatePicker} from '@react-spectrum/s2/DatePicker';
import {DateRangePicker} from '@react-spectrum/s2/DateRangePicker';
import {Collection, ListView, ListViewItem, Text} from '@react-spectrum/s2/ListView';
import {
  Content, ContextualHelpPopover, Header, Heading, Menu, MenuItem, MenuSection, MenuTrigger,
  SubmenuTrigger, UnavailableMenuItemTrigger,
} from '@react-spectrum/s2/Menu';
import {Picker, PickerItem, PickerSection} from '@react-spectrum/s2/Picker';
import {RangeCalendar} from '@react-spectrum/s2/RangeCalendar';
import {SearchField} from '@react-spectrum/s2/SearchField';
import {Cell, Column, EditableCell, Row, TableBody, TableFooter, TableHeader, TableView} from '@react-spectrum/s2/TableView';
import {TextField} from '@react-spectrum/s2/TextField';
import {TimeField} from '@react-spectrum/s2/TimeField';
import {TreeView, TreeViewItem, TreeViewItemContent, TreeViewLoadMoreItem} from '@react-spectrum/s2/TreeView';

const fieldWidth = {width: 224};
const calendarWidth = {width: 244};
const start = new CalendarDate(2027, 5, 12);
const range = {start, end: start.add({days: 4})};

function CalendarDemo() {
  return <Calendar aria-label="Departure date" defaultValue={start} UNSAFE_style={calendarWidth} />;
}

function RangeCalendarDemo() {
  return <RangeCalendar aria-label="Travel dates" defaultValue={range} UNSAFE_style={calendarWidth} />;
}

function DateFieldDemo() {
  return <DateField label="Invoice date" defaultValue={start} UNSAFE_style={fieldWidth} />;
}

function TimeFieldDemo() {
  return <TimeField label="Reminder time" defaultValue={new Time(9, 30)} UNSAFE_style={fieldWidth} />;
}

function DatePickerDemo() {
  return <DatePicker label="Appointment date" defaultValue={start} UNSAFE_style={fieldWidth} />;
}

function DateRangePickerDemo() {
  return <DateRangePicker label="Travel dates" defaultValue={range} UNSAFE_style={calendarWidth} />;
}

const captionStack = {display: 'grid', justifyItems: 'center', gap: 12};

function MenuDemo() {
  const [action, setAction] = useState('Choose a command');
  const commands = {duplicate: 'Duplicated the document', draft: 'Moved to Drafts', review: 'Moved to Review'};
  const run = key => setAction(commands[key]);
  return <div style={{...captionStack, width: 244, justifyItems: 'start'}}>
    <MenuTrigger>
      <ActionButton>Document actions</ActionButton>
      <Menu aria-label="Document actions" onAction={run} UNSAFE_style={{width: 136}}>
        <MenuSection>
          <Header>Organize</Header>
          <MenuItem id="duplicate">Duplicate</MenuItem>
          <SubmenuTrigger>
            <MenuItem id="move">Move to</MenuItem>
            <Menu aria-label="Move to" onAction={run} UNSAFE_style={{width: 112}}>
              <MenuItem id="draft">Drafts</MenuItem>
              <MenuItem id="review">Review</MenuItem>
            </Menu>
          </SubmenuTrigger>
          <UnavailableMenuItemTrigger isUnavailable>
            <MenuItem id="publish">Publish</MenuItem>
            <ContextualHelpPopover>
              <Heading>Publish</Heading>
              <Content>Send the draft for review before publishing.</Content>
            </ContextualHelpPopover>
          </UnavailableMenuItemTrigger>
        </MenuSection>
      </Menu>
    </MenuTrigger>
    <output>{action}</output>
  </div>;
}

function ActionMenuDemo() {
  const [format, setFormat] = useState(null);
  return <div style={captionStack}>
    <ActionMenu aria-label="Export options" onAction={setFormat}>
      <MenuItem id="PDF">Export as PDF</MenuItem>
      <MenuItem id="PNG">Export as PNG</MenuItem>
      <MenuItem id="SVG">Export as SVG</MenuItem>
    </ActionMenu>
    <output>{format ? `Selected ${format}` : 'Export options'}</output>
  </div>;
}

function PickerDemo() {
  return <Picker label="Delivery method" defaultSelectedKey="Standard" UNSAFE_style={fieldWidth}>
    <PickerSection>
      <Header>Ship to address</Header>
      <PickerItem id="Standard">Standard</PickerItem>
      <PickerItem id="Express">Express</PickerItem>
    </PickerSection>
    <PickerSection>
      <Header>Collect in person</Header>
      <PickerItem id="Store pickup">Store pickup</PickerItem>
    </PickerSection>
  </Picker>;
}

function ComboBoxDemo() {
  return <ComboBox label="Search destinations" UNSAFE_style={fieldWidth}>
    <ComboBoxSection>
      <Header>Asia</Header>
      <ComboBoxItem id="kyoto">Kyoto</ComboBoxItem>
      <ComboBoxItem id="seoul">Seoul</ComboBoxItem>
    </ComboBoxSection>
    <ComboBoxSection>
      <Header>Europe</Header>
      <ComboBoxItem id="lisbon">Lisbon</ComboBoxItem>
      <ComboBoxItem id="oslo">Oslo</ComboBoxItem>
      <ComboBoxItem id="prague">Prague</ComboBoxItem>
    </ComboBoxSection>
  </ComboBox>;
}

function AutocompleteDemo() {
  const {contains} = useFilter({sensitivity: 'base'});
  const [query, setQuery] = useState('');
  return <div style={{...fieldWidth, display: 'grid', gridTemplateRows: 'auto 140px', gap: 8}}>
    <Autocomplete filter={contains} inputValue={query} onInputChange={setQuery}>
      <SearchField label="Find a shortcut" UNSAFE_style={fieldWidth} />
      <Menu aria-label="Shortcuts" onAction={setQuery}>
        <MenuItem id="New document">New document</MenuItem>
        <MenuItem id="Open recent">Open recent</MenuItem>
        <MenuItem id="Save a copy">Save a copy</MenuItem>
      </Menu>
    </Autocomplete>
  </div>;
}

const documents = [
  {id: 'brief', title: 'Project brief', detail: 'Document'},
  {id: 'budget', title: 'Budget', detail: 'Spreadsheet'},
  {id: 'schedule', title: 'Schedule', detail: 'Spreadsheet'},
  {id: 'notes', title: 'Research notes', detail: 'Document'},
];

function ListViewDemo() {
  return <ListView aria-label="Project files" selectionMode="multiple" defaultSelectedKeys={['brief']}
    UNSAFE_style={{width: 236, height: 224}}>
    <Collection items={documents}>
      {file => <ListViewItem id={file.id} textValue={file.title}>
        <Text slot="label">{file.title}</Text>
        <Text slot="description">{file.detail}</Text>
      </ListViewItem>}
    </Collection>
  </ListView>;
}

const inventory = [
  {id: 'notebook', name: 'Notebook', count: '8'},
  {id: 'pen', name: 'Pen', count: '24'},
  {id: 'folder', name: 'Folder', count: '12'},
];

function TableViewDemo() {
  const [items, setItems] = useState(inventory);
  const [sort, setSort] = useState(undefined);
  const rows = sort ? [...items].sort((first, second) => {
    const result = first[sort.column].localeCompare(second[sort.column], 'en', {numeric: true});
    return sort.direction === 'ascending' ? result : -result;
  }) : items;
  const update = (id, event) => {
    event.preventDefault();
    const count = new FormData(event.currentTarget).get('count')?.trim();
    if (count) {
      setItems(previous => previous.map(item => item.id === id ? {...item, count} : item));
    }
  };
  return <TableView aria-label="Stockroom inventory" sortDescriptor={sort} onSortChange={setSort}
    UNSAFE_style={{width: 244, height: 228}}>
    <TableHeader>
      <Column id="name" isRowHeader allowsSorting width="50%">Item</Column>
      <Column id="count" allowsSorting width="50%">Count</Column>
    </TableHeader>
    <TableBody items={rows}>
      {item => <Row id={item.id} textValue={item.name}>
        <Cell>{item.name}</Cell>
        <EditableCell textValue={item.count} onSubmit={event => update(item.id, event)}
          renderEditing={() => <TextField aria-label={`${item.name} count`} name="count" isRequired
            autoFocus defaultValue={item.count} UNSAFE_style={{width: '100%'}} />}>
          {item.count}<ActionButton slot="edit" aria-label={`Edit ${item.name} count`}>Edit</ActionButton>
        </EditableCell>
      </Row>}
    </TableBody>
    <TableFooter>
      <Row id="summary"><Cell>{items.length} items</Cell><Cell /></Row>
    </TableFooter>
  </TableView>;
}

function TreeViewDemo({paged = false}) {
  const [page, setPage] = useState('idle');
  useEffect(() => {
    if (page !== 'loadingMore') return;
    const timer = setTimeout(() => setPage('complete'), 500);
    return () => clearTimeout(timer);
  }, [page]);
  return <TreeView aria-label="Project folders" selectionMode="single" defaultExpandedKeys={['project']}
    UNSAFE_style={{width: 238, height: 224}}>
    <TreeViewItem id="project" textValue="Project">
      <TreeViewItemContent>Project</TreeViewItemContent>
      <TreeViewItem id="drafts" textValue="Drafts"><TreeViewItemContent>Drafts</TreeViewItemContent></TreeViewItem>
      <TreeViewItem id="assets" textValue="Assets">
        <TreeViewItemContent>Assets</TreeViewItemContent>
        <TreeViewItem id="images" textValue="Images"><TreeViewItemContent>Images</TreeViewItemContent></TreeViewItem>
      </TreeViewItem>
    </TreeViewItem>
    <TreeViewItem id="archive" textValue="Archive"><TreeViewItemContent>Archive</TreeViewItemContent></TreeViewItem>
    {paged && <TreeViewItem id="templates" textValue="Templates">
      <TreeViewItemContent>Templates</TreeViewItemContent>
    </TreeViewItem>}
    {paged && <TreeViewItem id="exports" textValue="Exports">
      <TreeViewItemContent>Exports</TreeViewItemContent>
    </TreeViewItem>}
    {paged && (page === 'complete' ? <TreeViewItem id="shared" textValue="Shared files">
      <TreeViewItemContent>Shared files</TreeViewItemContent>
    </TreeViewItem> : <TreeViewLoadMoreItem loadingState={page} onLoadMore={() => setPage('loadingMore')} />)}
  </TreeView>;
}

function TreeViewLoadMoreItemDemo() {
  return <div style={captionStack}>
    <TreeViewDemo paged />
    <small>Scroll to load more folders.</small>
  </div>;
}

const palette = [
  {name: 'Ocean', hex: '#2878C8'},
  {name: 'Fern', hex: '#368450'},
  {name: 'Marigold', hex: '#E69D27'},
  {name: 'Plum', hex: '#8A4CA4'},
];

function ColorAreaDemo() {
  const [color, setColor] = useState('hsb(210, 80%, 80%)');
  return <div style={captionStack}>
    <ColorArea aria-label="Saturation and brightness" value={color} onChange={setColor}
      colorSpace="hsb" xChannel="saturation" yChannel="brightness" />
    <ColorSwatch size="S" color={color} />
  </div>;
}

function ColorFieldDemo() {
  const [color, setColor] = useState(palette[0].hex);
  return <div style={captionStack}>
    <ColorField label="Accent hex color" value={color} onChange={setColor} UNSAFE_style={fieldWidth} />
    <ColorSwatch size="S" color={color ?? '#0000'} />
  </div>;
}

function ColorSliderDemo() {
  const [color, setColor] = useState('rgba(40, 120, 200, 0.7)');
  return <div style={captionStack}>
    <ColorSlider label="Opacity" channel="alpha" value={color} onChange={setColor} UNSAFE_style={fieldWidth} />
    <ColorSwatch size="S" color={color} />
  </div>;
}

function ColorSwatchDemo() {
  return <div style={{display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center', width: 240}}>
    {palette.map(({name, hex}) => <ColorSwatch key={hex} size="L" color={hex} colorName={name} />)}
  </div>;
}

function ColorSwatchPickerDemo() {
  return <ColorSwatchPicker aria-label="Accent palette" defaultValue={palette[0].hex}>
    {palette.map(({name, hex}) => <ColorSwatch key={hex} color={hex} colorName={name} />)}
  </ColorSwatchPicker>;
}

function ColorWheelDemo() {
  const [color, setColor] = useState('hsb(210, 80%, 80%)');
  return <div style={captionStack}>
    <ColorWheel aria-label="Accent hue" value={color} onChange={setColor} />
    <ColorSwatch size="S" color={color} />
  </div>;
}

export default {
  Calendar: CalendarDemo,
  RangeCalendar: RangeCalendarDemo,
  DateField: DateFieldDemo,
  TimeField: TimeFieldDemo,
  DatePicker: DatePickerDemo,
  DateRangePicker: DateRangePickerDemo,
  ActionMenu: ActionMenuDemo,
  MenuTrigger: MenuDemo,
  Menu: MenuDemo,
  MenuItem: MenuDemo,
  MenuSection: MenuDemo,
  SubmenuTrigger: MenuDemo,
  UnavailableMenuItemTrigger: MenuDemo,
  Picker: PickerDemo,
  PickerItem: PickerDemo,
  PickerSection: PickerDemo,
  ComboBox: ComboBoxDemo,
  ComboBoxItem: ComboBoxDemo,
  ComboBoxSection: ComboBoxDemo,
  Autocomplete: AutocompleteDemo,
  Collection: ListViewDemo,
  ListView: ListViewDemo,
  ListViewItem: ListViewDemo,
  TableView: TableViewDemo,
  TableHeader: TableViewDemo,
  Column: TableViewDemo,
  TableBody: TableViewDemo,
  Row: TableViewDemo,
  Cell: TableViewDemo,
  EditableCell: TableViewDemo,
  TableFooter: TableViewDemo,
  TreeView: TreeViewDemo,
  TreeViewItem: TreeViewDemo,
  TreeViewItemContent: TreeViewDemo,
  TreeViewLoadMoreItem: TreeViewLoadMoreItemDemo,
  ColorArea: ColorAreaDemo,
  ColorField: ColorFieldDemo,
  ColorSlider: ColorSliderDemo,
  ColorSwatch: ColorSwatchDemo,
  ColorSwatchPicker: ColorSwatchPickerDemo,
  ColorWheel: ColorWheelDemo,
};
