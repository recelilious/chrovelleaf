import React from 'react';
import {createRoot} from 'react-dom/client';
import {
  CenterBaseline, Content, Footer, Header, Heading, Keyboard, LabeledValue, Provider, Skeleton, Text,
} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';
import './content-fixture.css';

const total = 1234.5;
const hidden = new URLSearchParams(location.search).has('hidden');
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const prices = {style: 'currency', currency: 'EUR'};

function Graphic({height}) {
  return <span className="graphic" style={{height}} />;
}

function Baseline({id, fontFamily, fontSize, lineHeight, height}) {
  return (
    <div className="baseline" id={id} style={{fontFamily, fontSize, lineHeight}}>
      <CenterBaseline><Graphic height={height} /></CenterBaseline>
      <span>Ready<i className="baseline-mark" /></span>
    </div>
  );
}

const fine = matchMedia('(pointer: fine)').matches;

function ContentFlowCases() {
  const boxes = {display: 'inline-block', maxWidth: '100%'};
  const cases = [
    ['single', 220, null, false],
    ['inline', 220, null, true],
    ['wrap', 110, boxes, true],
    ['word', 48, boxes, false],
    ['rtl', 220, boxes, true],
    ['block', 220, {display: 'block'}, true],
    ['raw-wrap', 110, null, true],
  ];
  return (
    <div aria-hidden="true" id="flow-probes">
      {cases.map(([name, width, childStyle, two]) => (
        <Content key={name} data-flow-case={name}
          UNSAFE_style={{width, fontSize: fine ? 14 : 17, direction: name === 'rtl' ? 'rtl' : 'ltr'}}>
          <Text UNSAFE_style={childStyle}>First child</Text>
          {two && <Text UNSAFE_style={childStyle}>Second child</Text>}
        </Content>
      ))}
    </div>
  );
}

function Fixture() {
  return (
    <Provider id="outer" background="base" locale="en-US">
      <ContentFlowCases />
      <Header id="header" isHidden={hidden}><Heading id="heading" level={2}>Content and typography</Heading></Header>
      <Content id="content" slot="body" isHidden={hidden}><Text id="slot-child-one">First child</Text><Text id="slot-child-two">Second child</Text></Content>
      <div id="typography">
        <Text id="wrap" UNSAFE_className="narrow">A narrow text column wraps naturally.</Text>
        <Text id="elide" UNSAFE_className="narrow elide">A narrow text column shows a single-line ellipsis.</Text>
        <Text id="hidden-text" isHidden>Hidden body copy</Text>
        <Keyboard id="keyboard" UNSAFE_style={{fontFamily: 'Arial'}}>Ctrl + S</Keyboard>
        <Keyboard id="hidden-keyboard" isHidden>Hidden shortcut</Keyboard>
        <Skeleton isLoading><Text id="skeleton">A pending message</Text></Skeleton>
        <Heading id="heading-default">Default heading</Heading>
        <div aria-hidden="true" hidden>
          {[1, 2, 3, 4, 5, 6].map(level => <Heading key={level} id={'heading-scale-' + level} level={level}>Heading</Heading>)}
        </div>
        <Heading id="hidden-heading" isHidden>Hidden heading</Heading>
        <section>
          <Header id="section-header">Section header</Header>
          <Footer id="section-footer">Section footer</Footer>
        </section>
        <Baseline id="short-graphic" fontFamily="Arial" fontSize={14} lineHeight="18px" height={8} />
        <Baseline id="tall-graphic" fontFamily="Georgia" fontSize={20} lineHeight="24px" height={32} />
        {['S', 'M', 'L', 'XL'].map(size =>
          <LabeledValue key={size} id={'value-' + size} size={size} label="Total" value={total} />)}
        <LabeledValue id="empty-label" label="" value="No label" />
      </div>
      <div id="surfaces">
        <Provider id="nested" colorScheme={dark ? 'light' : 'dark'} background="layer-1" locale="fr-FR">
          <LabeledValue id="nested-value" label="Total" value={total} formatOptions={prices} />
          <Provider id="transparent"><Text>Transparent child</Text></Provider>
        </Provider>
        <Provider id="sibling" background="layer-2">
          <LabeledValue id="sibling-value" label="Total" labelPosition="side" value="$1,234.50" />
        </Provider>
        <Provider id="rtl" background="base" locale="ar">
          <LabeledValue id="rtl-value" label="Total" labelPosition="side" labelAlign="end" value="12" />
        </Provider>
      </div>
      <Footer id="footer" isHidden={hidden}><Text>Read-only summary</Text></Footer>
    </Provider>
  );
}

createRoot(document.getElementById('app')).render(<Fixture />);
