import React, {useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Accordion, AccordionItem, AccordionItemHeader, AccordionItemTitle, AccordionItemPanel} from '@react-spectrum/s2/Accordion';
import {Provider} from '@react-spectrum/s2/Provider';
import '@react-spectrum/s2/page.css';

function Fixture() {
  const [open, setOpen] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [growing, setGrowing] = useState(false);
  const [accessory, setAccessory] = useState(0);
  const [body, setBody] = useState(0);
  window.fixture = {
    open: value => flushSync(() => setOpen(value)),
    disable: value => flushSync(() => setDisabled(value)),
    grow: () => flushSync(() => setGrowing(true)),
    counts: [accessory, body]
  };
  return <Provider locale="en-US" colorScheme="light">
    <button id="before" className="sentinel">Before</button>
    <section id="subject">
      <Accordion expandedKeys={open ? ['one'] : []} onExpandedChange={keys => setOpen(keys.has('one'))}>
        <AccordionItem id="one" isDisabled={disabled}>
          <AccordionItemHeader UNSAFE_className="header">
            <AccordionItemTitle>Details</AccordionItemTitle>
            <button className="marker" id="accessory" onClick={() => setAccessory(accessory + 1)}>Accessory</button>
          </AccordionItemHeader>
          <AccordionItemPanel id="panel">
            <button className="marker" id="body" style={{height: growing ? 60 : 40}}
              onClick={() => setBody(body + 1)}>Body action</button>
          </AccordionItemPanel>
        </AccordionItem>
      </Accordion>
    </section>
    <button id="after" className="sentinel">After</button>
  </Provider>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
