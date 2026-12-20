import React from 'react';
import {createRoot} from 'react-dom/client';
import {Collection} from '@react-spectrum/s2/ActionMenu';
import {ListView, ListViewItem} from '@react-spectrum/s2/ListView';
import {Text} from '@react-spectrum/s2/Text';
import '@react-spectrum/s2/page.css';

const small = [{id: 'a', label: 'Alpha'}, {id: 'b', label: 'Bravo', disabled: true},
  {id: 'c', label: 'Charlie'}, {id: 'd', label: 'Delta'},
  {id: 'e', label: 'Echo', description: 'A secondary description'}, {id: 'f', label: 'Foxtrot'}];

function Fixture() {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') ?? 'multiple';
  const searchValues = JSON.parse(params.get('search-values') ?? 'null');
  const style = params.get('style') ?? 'checkbox';
  const count = Number(params.get('count') ?? small.length);
  const action = params.has('action');
  const width = Number(params.get('width') ?? 320);
  const wrap = params.has('wrap');
  const fixture = wrap ? small.map(row => row.id === 'e'
    ? {...row, description: 'A secondary description with additional details for this document.'} : row) : small;
  const [items, setItems] = React.useState(() => count <= small.length
    ? fixture.slice(0, count)
    : [...fixture, ...Array.from({length: count - small.length}, (_, i) => ({
      id: 'row-' + (i + small.length), label: 'Row ' + (i + small.length)
    }))]);
  const [loadingState, setLoadingState] = React.useState(params.get('state') ??
    (params.has('loading') ? 'loading' : undefined));
  window.fixtureEvents ??= [];
  window.setFixtureLoadingState = setLoadingState;
  window.completeFixtureAppend = () => {
    setItems(current => [...current, {id: 'row-' + current.length, label: 'Row ' + current.length}]);
    setLoadingState('idle');
  };
  window.removeFixtureRow = id => setItems(current => current.filter(row => row.id !== id));
  window.reorderFixtureRows = ids => setItems(current => ids.map(id => current.find(row => row.id === id)));
  window.replaceFixtureRows = () => setItems(fixture);
  return <>
    <button id="before">Before</button>
    <div id="subject" style={{width, height: 160, display: params.has('hidden') ? 'none' : 'grid'}}>
      <ListView aria-label="Files" selectionMode={mode} selectionStyle={style}
        overflowMode={wrap ? 'wrap' : 'truncate'}
        disabledKeys={params.get('disabled')?.split(',') ?? ['b']}
        defaultSelectedKeys={params.get('selected')?.split(',')} loadingState={loadingState}
        onLoadMore={params.has('load-more') ? () => window.fixtureEvents.push(['load-more', loadingState]) : undefined}
        isQuiet={params.has('quiet')} onSelectionChange={keys => {
          window.fixtureEvents.push(['selection', keys === 'all' ? 'all' : [...keys].sort()]);
        }} renderEmptyState={params.has('default-empty') ? undefined
          : () => params.has('retry') && loadingState === 'error'
            ? <button onClick={() => setLoadingState('loading')}>Try again</button> : 'No files'}>
        <Collection items={items}>
          {row => <ListViewItem id={row.id} textValue={searchValues?.[row.id] ?? row.label}
            onAction={action && row.id === 'a' ? () => window.fixtureEvents.push(['action', row.id]) : undefined}>
            <Text slot="label">{row.label}</Text>
            {row.description && <Text slot="description">{row.description}</Text>}
          </ListViewItem>}
        </Collection>
      </ListView>
    </div>
    <button id="after">After</button>
  </>;
}

function GridSemantics() {
  const params = new URLSearchParams(location.search);
  const tableQueries = params.has('table-queries');
  const rowFocus = params.get('row-focus');
  const tabEntry = params.has('tab-entry');
  const [items, setItems] = React.useState(() => rowFocus ? small.slice(0, 3).map(row => ({
    ...row, name: row.label
  })) : Array.from({length: tableQueries ? 60 : 3}, (_, index) => ({
    id: String(index), name: ['First', 'Second', 'Third'][index] ?? 'Item ' + index
  })));
  const [keys, setKeys] = React.useState(() => new Set(
    rowFocus === 'single' ? ['a'] : rowFocus === 'multiple' ? ['a', 'c'] : []));
  window.setFixtureSelection = ids => setKeys(new Set(ids));
  window.reorderGridItems = () => setItems(([first, second, ...rest]) => [second, first, ...rest]);
  window.removeFirstGridItem = () => setItems(data => data.filter(item => item.id !== '0'));
  window.emptyGridItems = () => setItems([]);
  window.gridUserChanges ??= 0;
  const copy = <button id="copy">Copy</button>;
  return <>
    {!tabEntry && copy}
    <div id="subject" style={{width: 320, height: 176}}>
      <ListView aria-label="Items" selectionMode={rowFocus ?? 'multiple'} selectedKeys={keys}
        onSelectionChange={selection => { window.gridUserChanges++; setKeys(selection); }}
        disabledKeys={rowFocus ? ['b'] : undefined}
        UNSAFE_style={tableQueries ? {height: '100%'} : undefined}>
        <Collection items={items}>
          {({id, name}) => <ListViewItem id={id} textValue={name}>
            <Text slot="label">{name}</Text>
          </ListViewItem>}
        </Collection>
      </ListView>
    </div>
    {tabEntry && copy}
  </>;
}

const fixture = new URLSearchParams(location.search).has('grid-semantics') ? <GridSemantics /> : <Fixture />;
createRoot(document.getElementById('app')).render(fixture);
