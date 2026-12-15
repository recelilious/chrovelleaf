import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from 'react-aria/I18nProvider';
import {NumberField} from '@react-spectrum/s2/NumberField';
import {Provider} from '@react-spectrum/s2/Provider';
import {RangeSlider} from '@react-spectrum/s2/RangeSlider';
import {Slider} from '@react-spectrum/s2/Slider';
import '@react-spectrum/s2/page.css';

const events = [];
window.numericEvents = events;
const report = (type, value) => events.push([type, Number.isNaN(value) ? null : value]);

function Matrix() {
  const [state, setState] = useState('idle');
  window.setNumericMatrix = setState;
  return <section id="matrix" data-state={state}>
    {['S', 'M', 'L', 'XL'].map((size, index) => <div className="row" key={size} data-size={size}>
      <NumberField size={size} label="Copies" defaultValue={4} minValue={0} maxValue={12}
        isDisabled={state === 'disabled'} isInvalid={state === 'variant'} hideStepper={index === 3}
        UNSAFE_className="number"/>
      <Slider size={size} label="Opacity" defaultValue={40} isDisabled={state === 'disabled'}
        trackStyle={state === 'variant' ? 'thick' : 'thin'} thumbStyle={state === 'variant' ? 'precise' : 'default'}
        isEmphasized={state === 'variant'} UNSAFE_className="slider"/>
      <RangeSlider size={size} label="Interval" defaultValue={{start: 25, end: 75}} isDisabled={state === 'disabled'}
        trackStyle={state === 'variant' ? 'thick' : 'thin'} thumbStyle={state === 'variant' ? 'precise' : 'default'}
        isEmphasized={state === 'variant'} UNSAFE_className="range"/>
    </div>)}
  </section>;
}

function Regression() {
  return <section id="behavior">
    <NumberField label="Fractional field" minValue={0.15} maxValue={1.15} step={0.1} defaultValue={0.15}/>
    <I18nProvider locale="ar-EG">
      <div dir="rtl"><Slider label="Fractional RTL slider" minValue={0.15} maxValue={1.15}
        step={0.1} defaultValue={0.15} UNSAFE_className="fractional-slider"/></div>
      <NumberField label="Arabic digits" hideStepper onChange={v => report('arabic', v)}/>
    </I18nProvider>
    <RangeSlider label="Fractional range" minValue={0.15} maxValue={1.15} step={0.1}
      defaultValue={{start: 0.15, end: 1.15}} UNSAFE_className="fractional-range"/>
    <NumberField label="Ungrouped field" defaultValue={12} formatOptions={{useGrouping: false}}/>
    <NumberField label="Negative tie field" step={1} hideStepper/>
  </section>;
}

function StepperRepeat() {
  return <section id="behavior">
    <button id="outside">Outside</button>
    <NumberField label="First count" defaultValue={0} minValue={0} maxValue={10}
      onChange={v => report('first', v)} UNSAFE_className="first-count"/>
    <NumberField label="Second count" defaultValue={0} minValue={0} maxValue={10}
      onChange={v => report('second', v)} UNSAFE_className="second-count"/>
  </section>;
}

function CurrencyControls({test}) {
  const [value, setValue] = useState(1.125);
  const formatOptions = {style: 'currency', currency: test.currency};
  if (test.minimum >= 0) formatOptions.minimumFractionDigits = test.minimum;
  if (test.maximum >= 0) formatOptions.maximumFractionDigits = test.maximum;
  const slider = {minValue: -8, maxValue: 8, step: 0.125, formatOptions};
  window.currencyValue = () => value;
  window.assignCurrencyValue = setValue;
  return <I18nProvider locale={test.locale}>
    <NumberField label="Currency" hideStepper formatOptions={formatOptions} value={value}
      onChange={next => {setValue(next); report('currency', next);}}/>
    <button id="currency-outside">Outside</button>
    <div id="currency-slider"><Slider label="Currency slider" defaultValue={1.125} {...slider}/></div>
    <div id="currency-range"><RangeSlider label="Currency range"
      defaultValue={{start: 1.125, end: 2.375}} {...slider}/></div>
    <div id="currency-negative"><RangeSlider label="Negative currency range"
      defaultValue={{start: -2.375, end: -1.125}} {...slider}/></div>
    <div id="currency-mixed"><RangeSlider label="Mixed currency range"
      defaultValue={{start: -1.125, end: 2.375}} {...slider}/></div>
    <div id="currency-near"><RangeSlider label="Close currency range"
      defaultValue={{start: 1.125, end: 1.25}} {...slider}/></div>
  </I18nProvider>;
}

function Currency() {
  const [test, setTest] = useState({id: 'initial', locale: 'en-US', currency: 'USD', minimum: -1, maximum: -1});
  window.setCurrencyCase = setTest;
  return <section id="behavior" data-case={test.id}>
    <CurrencyControls key={test.id} test={test}/>
  </section>;
}

function Behavior({focusTest, tabBlur}) {
  const [number, setNumber] = useState(3);
  const [disabled, setDisabled] = useState(false);
  const [hideStepper, setHideStepper] = useState(false);
  const [amountPresent, setAmountPresent] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [peerDisabled, setPeerDisabled] = useState(false);
  const [range, setRange] = useState({start: 25, end: 75});
  window.setNumericNumber = setNumber;
  window.getNumericNumber = () => number;
  window.setNumericDisabled = setDisabled;
  window.setNumericHideStepper = setHideStepper;
  window.setNumericAmountPresent = setAmountPresent;
  window.setNumericReadOnly = setReadOnly;
  window.setNumericPeerDisabled = setPeerDisabled;
  window.setNumericRange = setRange;
  return <section id="behavior">
    {tabBlur && <button id="first">First</button>}
    <button id="before">Before</button>
    {amountPresent && <NumberField label="Amount" value={number} minValue={1} maxValue={15} step={2} isReadOnly={readOnly}
      isDisabled={disabled} hideStepper={hideStepper} onChange={v => {setNumber(v); report('number', v);}}
      UNSAFE_className="number"/>}
    {focusTest && <button id="after-amount">After amount</button>}
    {tabBlur ? <button id="last">Last</button> : <>
    <I18nProvider locale="de-DE">
      <NumberField label="Price" defaultValue={1234.5} minValue={-10000} maxValue={10000} isDisabled={peerDisabled}
        formatOptions={{style: 'currency', currency: 'EUR'}} onChange={v => report('price', v)}/>
    </I18nProvider>
    <NumberField label="Ratio" defaultValue={0.35} formatOptions={{style: 'percent'}} onChange={v => report('ratio', v)}/>
    <Slider label="Level" defaultValue={40} isDisabled={disabled} UNSAFE_className="slider"
      onChange={v => report('slider', v)} onChangeEnd={v => report('slider-end', v)}/>
    <RangeSlider label="Window" value={range} UNSAFE_className="range" isDisabled={disabled}
      onChange={v => {setRange(v); report('range', v);}} onChangeEnd={v => report('range-end', v)}/>
    <I18nProvider locale="ar-EG">
      <div dir="rtl"><Slider label="RTL level" defaultValue={40} UNSAFE_className="rtl-slider"
        onChange={v => report('rtl', v)} onChangeEnd={v => report('rtl-end', v)}/></div>
    </I18nProvider>
    <button id="after">After</button>
    </>}
  </section>;
}

function RangeTrack() {
  const [test, setTest] = useState({id: 'initial', axis: 'ltr', initial: [25, 75], minimum: 0, maximum: 100, step: 1});
  window.setRangeTrackCase = setTest;
  window.rangeTrackEvents = [];
  const record = (type, value) => window.rangeTrackEvents.push([type, value.start, value.end]);
  return <section id="behavior" data-case={test.id}>
    <I18nProvider locale={test.axis === 'rtl' ? 'ar-EG' : 'en-US'}>
      <div dir={test.axis}>
        <RangeSlider key={test.id} label="Interval" UNSAFE_style={{width: 400}}
          minValue={test.minimum} maxValue={test.maximum} step={test.step}
          defaultValue={{start: test.initial[0], end: test.initial[1]}}
          onChange={value => record('change', value)} onChangeEnd={value => record('end', value)}/>
      </div>
    </I18nProvider>
  </section>;
}

function LocaleControls({test}) {
  const [value, setValue] = useState(test.value);
  const useGrouping = Object.hasOwn(test, 'useGrouping') ? test.useGrouping : test.grouping ? undefined : false;
  const formatOptions = {style: test.style, currency: test.currency ?? 'USD',
    ...(useGrouping === undefined ? {} : {useGrouping})};
  const slider = {minValue: -2000000, maxValue: 2000000, step: test.sliderStep ?? 0.125, formatOptions};
  window.localeValue = () => value;
  const LocaleProvider = test.spectrumProvider ? Provider : I18nProvider;
  return <LocaleProvider locale={test.locale}>
    <NumberField label="Amount" hideStepper formatOptions={formatOptions} value={value}
      onChange={next => {setValue(next); report('locale', next);}}/>
    <button>Outside</button>
    <div id="locale-slider"><Slider label="Locale slider" defaultValue={test.sliderValue ?? test.value} {...slider}/></div>
    <div id="locale-range"><RangeSlider label="Locale range"
      defaultValue={{start: test.start, end: test.end}} {...slider}/></div>
  </LocaleProvider>;
}

function Locale() {
  const [test, setTest] = useState({key: 'ready', locale: 'en-US', style: 'decimal', grouping: true, value: 0, start: 1, end: 2});
  window.setLocaleCase = setTest;
  return <section id="behavior" data-case={test.key} data-revision={test.revision}>
    <LocaleControls key={test.key} test={test}/>
  </section>;
}

createRoot(document.getElementById('app')).render(location.search === '?matrix' ? <Matrix/>
  : location.search === '?regression' ? <Regression/> : location.search === '?stepper-repeat' ? <StepperRepeat/>
  : location.search === '?currency' ? <Currency/> : location.search === '?locale' ? <Locale/>
  : location.search === '?range-track' ? <RangeTrack/>
  : <Behavior focusTest={['?focus', '?tab-blur'].includes(location.search)} tabBlur={location.search === '?tab-blur'}/>);
