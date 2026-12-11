import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Accordion, AccordionItem, AccordionItemHeader, AccordionItemTitle, AccordionItemPanel} from '@react-spectrum/s2/Accordion';
import {Disclosure, DisclosureHeader, DisclosurePanel, DisclosureTitle} from '@react-spectrum/s2/Disclosure';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';

const params = new URLSearchParams(location.search);
const standalone = params.get('control') === 'disclosure';
const darkRtl = params.get('profile') === 'dark-rtl';
const accessoryDisabled = params.get('profile') === 'disabled-accessory' || params.has('transition');
const Header = standalone ? DisclosureHeader : AccordionItemHeader;
const Title = standalone ? DisclosureTitle : AccordionItemTitle;
const Panel = standalone ? DisclosurePanel : AccordionItemPanel;

function Fixture() {
  const [open, setOpen] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [growing, setGrowing] = useState(false);
  const [accessory, setAccessory] = useState(0);
  const [body, setBody] = useState(0);
  window.fixture = {
    open: value => flushSync(() => setOpen(value)),
    disable: value => flushSync(() => setDisabled(value)),
    grow: (value = true) => flushSync(() => setGrowing(value)),
    counts: [accessory, body]
  };
  const parts = <>
    <Header UNSAFE_className="header">
      <Title>Details</Title>
      <button className="marker" id="accessory" disabled={accessoryDisabled}
        onClick={() => setAccessory(count => count + 1)}>Accessory</button>
    </Header>
    <Panel id="panel">
      <button className="marker" id="body" style={{height: growing ? 60 : 40}}
        onClick={() => setBody(count => count + 1)}>Body action</button>
    </Panel>
  </>;
  return <Provider locale={darkRtl ? 'ar-EG' : 'en-US'} colorScheme={darkRtl ? 'dark' : 'light'}>
    <button id="before" className="sentinel">Before</button>
    <section id="subject">
      {standalone ?
        <Disclosure isExpanded={open} onExpandedChange={setOpen} isDisabled={disabled}>{parts}</Disclosure> :
        <Accordion expandedKeys={open ? ['one'] : []} onExpandedChange={keys => setOpen(keys.has('one'))}>
          <AccordionItem id="one" isDisabled={disabled}>{parts}</AccordionItem>
        </Accordion>}
    </section>
    {params.has("focus") && <input id="neighbor" aria-label="Neighbor" hidden />}
    <button id="after" className="sentinel">After</button>
  </Provider>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
