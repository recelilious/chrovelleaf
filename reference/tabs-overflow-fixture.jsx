import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Tabs, TabList, Tab, TabPanel} from '@react-spectrum/s2/Tabs';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';

const params = new URLSearchParams(location.search);
const entries = [{id: 'a', label: 'Overview'}, {id: 'b', label: 'Details'}, {id: 'c', label: 'History'}];
const events = [];

function Fixture() {
  const [width, setWidth] = useState(320);
  const [items, setItems] = useState(entries);
  const [selected, setSelected] = useState('a');
  const [disabled, setDisabled] = useState(['b']);
  const [enabled, setEnabled] = useState(true);
  window.fixture = {
    events, selected,
    resize: width => flushSync(() => setWidth(width)),
    select: key => flushSync(() => setSelected(key)),
    disableAll: value => flushSync(() => setDisabled(value ? ['a', 'b', 'c'] : ['b'])),
    onlyOverviewEnabled: () => flushSync(() => setDisabled(['b', 'c'])),
    disableHistory: value => flushSync(() => setDisabled(value ? ['c'] : ['b'])),
    enableAll: () => flushSync(() => setDisabled([])),
    disable: value => flushSync(() => setEnabled(!value)),
    replace: (keys, disabledKey) => flushSync(() => setItems(keys.map(id => ({
      ...entries.find(entry => entry.id === id), disabled: id === disabledKey
    })))),
    long: value => flushSync(() => setItems(value ? [{id: 'a', label: 'Overview of the current historical records'}, ...entries.slice(1)] : entries)),
    rename: value => flushSync(() => setItems([{id: 'a', label: value ? 'Summary' : 'Overview'}, ...entries.slice(1)])),
    count: value => flushSync(() => setItems(entries.slice(0, value)))
  };
  return <Provider colorScheme="light" locale={params.has('rtl') ? 'ar-AE' : 'en-US'}>
    <main dir={params.has('rtl') ? 'rtl' : 'ltr'}>
      <button id="before">Before</button>
      <section id="tabs" style={{width}}>
        <Tabs aria-label="Sections" disabledKeys={disabled} selectedKey={selected}
          isDisabled={!enabled}
          density={params.has('compact') ? 'compact' : 'regular'}
          orientation={params.has('vertical') ? 'vertical' : 'horizontal'}
          keyboardActivation={params.has('manual') ? 'manual' : 'automatic'}
          onSelectionChange={key => { events.push(key); setSelected(key); }}>
          <TabList>{items.map(({id, label, disabled}) => <Tab key={id} id={id} isDisabled={disabled}>{label}</Tab>)}</TabList>
          {items.map(({id}) => <TabPanel key={id} id={id}>
            {params.has('reader') && id === 'a' ?
              <input aria-label="Draft field" data-body={id} autoComplete="off" style={{width: '70px'}} /> :
              <span data-body={id}>{id.toUpperCase()}</span>}
          </TabPanel>)}
        </Tabs>
      </section>
      <button id="after">After</button>
    </main>
  </Provider>;
}

createRoot(document.getElementById('root')).render(<Fixture />);
