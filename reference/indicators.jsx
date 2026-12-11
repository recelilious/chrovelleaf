import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {I18nProvider} from 'react-aria/I18nProvider';
import {Meter} from '@react-spectrum/s2/Meter';
import {ProgressBar} from '@react-spectrum/s2/ProgressBar';
import {ProgressCircle} from '@react-spectrum/s2/ProgressCircle';
import '@react-spectrum/s2/page.css';

function Case({id, rtl, backdrop, width = 208, children}) {
  return (
    <I18nProvider locale={rtl ? 'ar-SA' : 'en-US'}>
      <div id={id} dir={rtl ? 'rtl' : 'ltr'} style={{width, ...backdrop && {
        backgroundColor: backdrop, '--s2-container-bg': backdrop
      }}}>{children}</div>
    </I18nProvider>
  );
}

function Lifecycle() {
  const [indeterminate, setIndeterminate] = React.useState(true);
  window.setProgressIndeterminate = value => flushSync(() => setIndeterminate(value));
  return <>
    <Case id="lifecycle-ltr"><ProgressBar label="Loading LTR" value={42} isIndeterminate={indeterminate} /></Case>
    <Case id="lifecycle-rtl" rtl><ProgressBar label="Loading RTL" value={42} valueLabel="42%" isIndeterminate={indeterminate} /></Case>
    <Case id="lifecycle-circle"><ProgressCircle aria-label="Loading circle" value={42} isIndeterminate={indeterminate} /></Case>
  </>;
}

function ValueOverflow() {
  return [ProgressBar, Meter].flatMap((Control, kind) =>
    ['top', 'side'].flatMap(labelPosition => [false, true].flatMap(rtl =>
      [['long', '123456789012345GB'], ['units', '7 of 20 GB']].flatMap(([form, valueLabel]) =>
        [132, 208].map(width => {
          const id = `${kind === 0 ? 'progress' : 'meter'}-${labelPosition}-${rtl ? 'rtl' : 'ltr'}-${form}-${width}`;
          return <Case id={id} width={width} rtl={rtl} key={id}>
            <Control label="Job" labelPosition={labelPosition} value={35} valueLabel={valueLabel} />
          </Case>;
        })
      )
    ))
  );
}

createRoot(document.getElementById('app')).render(location.search === '?values' ? <ValueOverflow /> : location.search ? <Lifecycle /> : <>
  <button id="before">Before</button>
  <Case id="default"><ProgressBar aria-label="Default progress" /></Case>
  <Case id="bar-top"><ProgressBar label="Transfer" minValue={10} maxValue={30} value={15} /></Case>
  <Case id="bar-side"><ProgressBar label="Transfer" labelPosition="side" value={25} /></Case>
  <Case id="bar-side-rtl" rtl><ProgressBar label="Transfer" labelPosition="side" value={25} valueLabel="25%" /></Case>
  <Case id="bar-below"><ProgressBar label="Transfer" value={-4} /></Case>
  <Case id="bar-above"><ProgressBar label="Transfer" value={115} /></Case>
  <Case id="bar-equal"><ProgressBar label="Transfer" minValue={8} maxValue={8} value={15} /></Case>
  <Case id="bar-reversed"><ProgressBar label="Transfer" minValue={8} maxValue={4} value={6} /></Case>
  <Case id="bar-moving"><ProgressBar label="Transfer" isIndeterminate /></Case>
  <Case id="bar-moving-side"><ProgressBar label="Transfer" labelPosition="side" isIndeterminate /></Case>
  <Case id="bar-moving-rtl" rtl><ProgressBar label="Transfer" isIndeterminate /></Case>
  {['S', 'M', 'L', 'XL'].map(size => <Case id={'bar-' + size} key={size}>
    <ProgressBar label="Transfer" size={size} value={50} />
  </Case>)}
  {['informative', 'positive', 'notice', 'negative'].map(variant => <Case id={'meter-' + variant} key={variant}>
    <Meter label="Capacity" labelPosition="side" variant={variant} value={35} valueLabel="7 of 20 GB" />
  </Case>)}
  <Case id="meter-rtl" rtl><Meter label="Capacity" value={35} labelPosition="side" /></Case>
  {['S', 'M', 'L'].flatMap(size => [0, 50, 100].map(value => <Case id={`circle-${size}-${value}`} key={size + value}>
    <ProgressCircle aria-label="Indexing" size={size} value={value} />
  </Case>))}
  <Case id="circle-rtl" rtl><ProgressCircle aria-label="Indexing" value={50} /></Case>
  <Case id="circle-moving"><ProgressCircle aria-label="Indexing" isIndeterminate /></Case>
  {[
    ['black', 'black', '#eee'], ['white', 'white', '#222'],
    ['auto-dark', 'auto', '#222'], ['auto-light', 'auto', '#eee']
  ].map(([id, staticColor, backdrop]) => <Case id={id} backdrop={backdrop} key={id}>
    <ProgressBar label="Transfer" staticColor={staticColor} value={50} />
    <ProgressCircle aria-label="Indexing" staticColor={staticColor} value={50} />
    <Meter label="Capacity" staticColor={staticColor} variant="positive" value={50} />
  </Case>)}
  <Case id="meter-narrow" width={163}>
    <Meter label="Capacity" labelPosition="side" variant="positive" value={35} valueLabel="7 of 20 GB" />
  </Case>
  <Case id="meter-wrap-rtl" width={176} rtl>
    <Meter label="Capacity" labelPosition="side" value={35} valueLabel="7 of 20 GB" />
  </Case>
  <Case id="bar-narrow-top" width={156}>
    <ProgressBar label="Downloading archive files" value={35} />
  </Case>
  <Case id="bar-narrow-rtl" width={206} rtl>
    <ProgressBar label="Downloading archive files" labelPosition="side" value={35} valueLabel="35%" />
  </Case>
  <Case id="bar-long-token" width={120}>
    <ProgressBar label="SynchronizingArchiveFiles" value={35} />
  </Case>
  <Case id="bar-single-rtl" width={156} rtl>
    <ProgressBar label="Ready" value={35} valueLabel="35%" />
  </Case>
  <Case id="bar-wrap2-rtl" width={156} rtl>
    <ProgressBar label="Downloading archive files" value={35} valueLabel="35%" />
  </Case>
  <Case id="bar-wrap3-top" width={172}>
    <ProgressBar label="Archive backup Archive backup Archive backup" value={35} />
  </Case>
  <Case id="bar-wrap3-rtl" width={172} rtl>
    <ProgressBar label="Archive backup Archive backup Archive backup" value={35} valueLabel="35%" />
  </Case>
  <button id="after">After</button>
</>);
