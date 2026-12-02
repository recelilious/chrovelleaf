import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {
  Accordion, AccordionItem, AccordionItemHeader, AccordionItemPanel, AccordionItemTitle
} from '@react-spectrum/s2/Accordion';
import {Disclosure, DisclosureHeader, DisclosurePanel, DisclosureTitle} from '@react-spectrum/s2/Disclosure';
import {Tabs, TabList, Tab, TabPanel} from '@react-spectrum/s2/Tabs';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';

const options = new URLSearchParams(location.search);
const rtl = options.has('rtl');
const orientation = options.has('vertical') ? 'vertical' : 'horizontal';
const activation = options.has('manual') ? 'manual' : 'automatic';
const labels = {a: 'Overview', b: 'Details', c: 'History'};
const events = [];

function Fixture() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(new Set());
  const [order, setOrder] = useState(['a', 'b', 'c']);
  const [selection, setSelection] = useState('a');
  const [content, setContent] = useState('Disclosure body');
  window.fixture = {
    events,
    expandedKeys: [...rows],
    selectedKey: selection,
    open: value => flushSync(() => setOpen(value)),
    selection: value => flushSync(() => setSelection(value)),
    reverse: () => flushSync(() => setOrder([...order].reverse())),
    grow: () => flushSync(() => setContent('Disclosure body\nAnother line'))
  };
  return (
    <Provider locale={rtl ? 'ar-AE' : 'en-US'}>
      <main id="subject" dir={rtl ? 'rtl' : 'ltr'}>
        <button id="before">Before</button>
        <section id="disclosure">
          <Disclosure isExpanded={open} onExpandedChange={value => {
            events.push(['disclosure', value]);
            setOpen(value);
          }}>
            <DisclosureHeader>
              <DisclosureTitle>Settings</DisclosureTitle>
              <button id="sibling" onClick={() => events.push(['sibling'])}>Help</button>
            </DisclosureHeader>
            <DisclosurePanel>
              <div style={{whiteSpace: 'pre-line'}}>{content}</div>
              <button id="inside">Inside</button>
            </DisclosurePanel>
          </Disclosure>
        </section>
        <section id="accordion">
          <Accordion allowsMultipleExpanded={options.has('multiple')} expandedKeys={rows}
            onExpandedChange={keys => { events.push(['accordion', [...keys]]); setRows(keys); }}>
            {['a', 'b', 'c'].map(key => <AccordionItem key={key} id={key} isDisabled={key === 'b'}>
              <AccordionItemHeader><AccordionItemTitle>Row {key.toUpperCase()}</AccordionItemTitle></AccordionItemHeader>
              <AccordionItemPanel>Body {key.toUpperCase()}</AccordionItemPanel>
            </AccordionItem>)}
          </Accordion>
        </section>
        <section id="tabs" style={options.has('narrow') ? {width: 110} : undefined}>
          <Tabs aria-label="Sections" orientation={orientation} keyboardActivation={activation}
            disabledKeys={['b']} selectedKey={selection} onSelectionChange={key => {
              events.push(['tabs', key]);
              setSelection(key);
            }}>
            <TabList>{order.map(key => <Tab key={key} id={key}>{labels[key]}</Tab>)}</TabList>
            {order.map(key => <TabPanel key={key} id={key}>
              {key === 'c' ? <button id="history">History action</button> : <span id={key === 'a' ? 'overview-body' : 'details-body'}>{labels[key] + ' body'}</span>}
            </TabPanel>)}
          </Tabs>
        </section>
        <button id="after">After</button>
      </main>
    </Provider>
  );
}

createRoot(document.getElementById('app')).render(<Fixture />);
