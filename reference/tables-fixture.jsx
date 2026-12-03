import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ActionButton, Cell, Column, EditableCell, Provider, Row, TableBody, TableFooter, TableHeader,
  TableView, TextField, TreeView, TreeViewItem, TreeViewItemContent, TreeViewLoadMoreItem} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';
import './tables-fixture.css';

const initial = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel']
  .map((name, index) => ({id: 'r' + index, name, quantity: (index + 1) * 10 + ' units',
    status: index % 2 === 0 ? 'Ready' : 'Review'}));

function Fixture() {
  const params = new URLSearchParams(location.search);
  const [rows, setRows] = useState(initial);
  const [selected, setSelected] = useState(new Set());
  const [expanded, setExpanded] = useState(new Set(['photos']));
  const [widths, setWidths] = useState(new Map([['c0', 144]]));
  const [columnOptions, setColumnOptions] = useState({
    minWidth: 96, maxWidth: 220, allowsSorting: true, allowsResizing: true,
  });
  const [sort, setSort] = useState(null);
  const [footerText, setFooterText] = useState('Summary');
  const [loadingTree, setLoadingTree] = useState(true);
  const [loadedTree, setLoadedTree] = useState(false);
  window.finishTreeLoad = () => setLoadingTree(false);
  window.setFooterText = setFooterText;
  window.setFixtureColumn = options => setColumnOptions(previous => ({...previous, ...options}));
  const events = window.fixtureEvents;
  const handleSort = descriptor => {
    events.push(['sort', descriptor.column, descriptor.direction]);
    setSort(descriptor);
    const prop = ['name', 'quantity', 'status'][Number(descriptor.column[1])];
    setRows(previous => [...previous].sort((a, b) => a[prop].localeCompare(b[prop]) * (descriptor.direction === 'ascending' ? 1 : -1)));
  };
  const handleEdit = (id, event) => {
    event.preventDefault();
    const quantity = new FormData(event.currentTarget).get('quantity');
    events.push(['edit-submit', id, 'c1', quantity]);
    setRows(previous => previous.map(row => row.id === id ? {...row, quantity} : row));
  };
  return <Provider colorScheme={params.get('theme') ?? 'light'} locale={params.has('rtl') ? 'ar-AE' : 'en-US'}>
    <section id="fixture-table">
      <TableView aria-label="Inventory" selectionMode="multiple" selectedKeys={selected}
        onSelectionChange={setSelected} disabledKeys={['r1']} sortDescriptor={sort}
        onAction={key => events.push(['table-action', key])}
        onSortChange={handleSort} onResizeStart={value => events.push(['resize-start', 'c0', value.get('c0')])}
        onResize={value => {
          if (params.has('resize')) events.push(['resize-change', 'c0', value.get('c0')]);
          setWidths(value);
        }} onResizeEnd={value => events.push(['resize-end', 'c0', value.get('c0')])}>
        <TableHeader>
          <Column id="c0" width={widths.get('c0')} isRowHeader {...columnOptions}>Name</Column>
          <Column id="c1" width={128} allowsSorting>Quantity</Column>
          <Column id="c2" width={128} allowsSorting>Status</Column>
          <Column id="c3" width={128}>Location</Column>
        </TableHeader>
        <TableBody items={rows} renderEmptyState={() => 'No records'}>
          {row => <Row id={row.id} textValue={row.name}>
            <Cell>{row.name}</Cell>
            <EditableCell textValue={row.quantity} renderEditing={() =>
              <TextField aria-label="Quantity" name="quantity" defaultValue={row.quantity} autoFocus />}
            onSubmit={event => handleEdit(row.id, event)} onCancel={() => events.push(['edit-cancel', row.id, 'c1'])}>
              {row.quantity}<ActionButton slot="edit" aria-label="Edit quantity">Edit</ActionButton>
            </EditableCell>
            <Cell>{row.status}</Cell>
            <Cell>{'Row ' + (Number(row.id.slice(1)) + 1) + ' / Column 4'}</Cell>
          </Row>}
        </TableBody>
        <TableFooter><Row id="footer"><Cell>{footerText}</Cell><Cell /><Cell /><Cell /></Row></TableFooter>
      </TableView>
    </section>
    <section id="fixture-tree">
      <TreeView aria-label="Folders" selectionMode="multiple" expandedKeys={expanded} disabledKeys={['archive']}
        onAction={key => events.push(['tree-action', key])}
        onExpandedChange={keys => {
          for (const key of new Set([...expanded, ...keys])) if (keys.has(key) !== expanded.has(key)) events.push(['expand', key, keys.has(key)]);
          setExpanded(keys);
        }}>
        {params.has('parts') && !loadedTree &&
          <TreeViewLoadMoreItem loadingState={loadingTree ? 'loadingMore' : 'idle'}
            onLoadMore={() => {
              if (loadingTree) { events.push(['tree-pending-sentinel']); return; }
              events.push(['tree-load']);
              setLoadedTree(true);
            }} />}
        {params.has('parts') && loadedTree &&
          <TreeViewItem id="loaded" textValue="Loaded item"><TreeViewItemContent>Loaded item</TreeViewItemContent></TreeViewItem>}
        <TreeViewItem id="docs" textValue="Documents"><TreeViewItemContent>Documents</TreeViewItemContent>
          <TreeViewItem id="reports" textValue="Reports"><TreeViewItemContent>Reports</TreeViewItemContent>
            <TreeViewItem id="year" textValue="Year 2026"><TreeViewItemContent>Year 2026</TreeViewItemContent></TreeViewItem>
          </TreeViewItem>
          <TreeViewItem id="drafts" textValue="Drafts"><TreeViewItemContent>Drafts</TreeViewItemContent></TreeViewItem>
        </TreeViewItem>
        <TreeViewItem id="archive" textValue="Archive"><TreeViewItemContent>Archive</TreeViewItemContent></TreeViewItem>
        <TreeViewItem id="photos" textValue="Photos"><TreeViewItemContent>Photos</TreeViewItemContent>
          <TreeViewItem id="travel" textValue="Travel"><TreeViewItemContent>Travel</TreeViewItemContent></TreeViewItem>
        </TreeViewItem>
      </TreeView>
    </section>
  </Provider>;
}

window.fixtureEvents = [];
createRoot(document.getElementById('app')).render(<Fixture />);
