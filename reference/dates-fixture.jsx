import React from 'react';
import {createRoot} from 'react-dom/client';
import {Calendar, DateField, DatePicker, DateRangePicker, Form, Provider, RangeCalendar, TimeField} from '@react-spectrum/s2';
import {CalendarDate, CalendarDateTime, Time, parseDate, parseDateTime, parseZonedDateTime} from '@internationalized/date';
import {FormContext} from 'react-aria-components/Form';
import '@react-spectrum/s2/page.css';
import './dates-fixture.css';

const options = new URLSearchParams(location.search);
const today = new CalendarDate(2024, 2, 28);
const unavailable = date => date.year === 2024 && date.month === 2 && date.day === 29;
window.dateEvents = [];
const serializeDateValue = value => value?.start
  ? [value.start.toString(), value.end.toString()] : value?.toString() ?? null;
const record = name => value => {
  window.dateEvents.push([name, typeof value === 'boolean' ? value : serializeDateValue(value)]);
};

function App() {
  const locale = options.get('locale') ?? 'en-US';
  const zoned = options.has('zoned');
  const segmentRegression = options.has('segment-regression');
  const [hourCycle, setHourCycle] = React.useState(segmentRegression ? 24 : undefined);
  window.setDatesHourCycle = setHourCycle;
  const pickerValue = zoned ? parseZonedDateTime('2024-03-09T12:00:00-05:00[America/New_York]') : today;
  return <Provider locale={locale} colorScheme={options.get('theme') ?? 'light'}>
    <main aria-label="Dates fixture">
      <section>
        <div id="calendar"><Calendar aria-label="One date" defaultValue={today} isDateUnavailable={unavailable}
          onChange={record('calendar:changed')} onFocusChange={record('calendar:focused')}/></div>
        <div id="range-calendar"><RangeCalendar aria-label="Date range" defaultFocusedValue={today}
          isDateUnavailable={unavailable} onChange={record('range-calendar:changed')}/></div>
      </section>
      <section>
        <div id="date-field"><DateField label="Date" onChange={record('date-field:changed')}
          defaultValue={segmentRegression ? new CalendarDate(2024, 1, 15) : undefined}/></div>
        <div id="time-field"><TimeField label="Time" defaultValue={segmentRegression ? new Time(13, 30) : new Time(23, 59)}
          hourCycle={hourCycle}
          onChange={record('time-field:changed')}/></div>
      </section>
      {segmentRegression && <section>
        <div id="regression-empty"><TimeField label="Empty time" hourCycle={hourCycle}
          onChange={record('empty-time:changed')}/></div>
        <div id="regression-zoned"><DateField label="Zoned date" hourCycle={24} granularity="minute"
          defaultValue={parseZonedDateTime('2024-03-10T01:30:00-05:00[America/New_York]')}
          onChange={record('zoned-field:changed')}/></div>
      </section>}
      <section>
        <div id="date-picker"><DatePicker label="Pick a date" defaultValue={pickerValue}
          granularity={zoned ? 'minute' : 'day'} maxVisibleMonths={2} shouldCloseOnSelect isDateUnavailable={unavailable}
          onChange={record('date-picker:changed')} onOpenChange={record('date-picker:open')}/></div>
        <div id="date-range-picker"><DateRangePicker label="Pick a range" isDateUnavailable={unavailable}
          onChange={record('date-range-picker:changed')} onOpenChange={record('date-range-picker:open')}/></div>
      </section>
    </main>
  </Provider>;
}

function PopupTimeApp() {
  const kind = options.get('kind') ?? 'single';
  const granularity = options.get('granularity') ?? 'minute';
  const disabled = options.has('disabled');
  const readOnly = options.has('read-only');
  const [open, setOpen] = React.useState(false);
  const timed = granularity !== 'day';
  const parse = iso => iso?.includes('[') ? parseZonedDateTime(iso)
    : iso?.includes('T') ? parseDateTime(iso) : iso ? parseDate(iso) : undefined;
  const start = parse(options.get('start')) ?? (timed ? new CalendarDateTime(2024, 2, 27, 13, 25, 37) : new CalendarDate(2024, 2, 27));
  const end = parse(options.get('end')) ?? (timed ? new CalendarDateTime(2024, 2, 28, 16, 45, 52) : today);
  const placeholder = parse(options.get('placeholder')) ?? (timed ? new CalendarDateTime(2024, 2, 28, 8, 20, 35) : today);
  const [value, setValue] = React.useState(options.has('blank') ? null : kind === 'range' ? {start, end} : start);
  const [bounds, setBounds] = React.useState({minValue: parse(options.get('min')), maxValue: parse(options.get('max'))});
  const [invalid, setInvalid] = React.useState(undefined);
  const timing = options.has('validation-timing');
  React.useLayoutEffect(() => { window.pickerFixtureValue = serializeDateValue(value); }, [value]);
  const form = options.has('validation') ? {validationBehavior: options.get('validation')} : null;
  window.setPickerTimeHour = hour => setValue(kind === 'single' ? start.set({hour}) : {start: start.set({hour}), end});
  window.replaceBoundsFixture = ({min, max, start, end, invalid}) => {
    if (min !== undefined || max !== undefined) {
      setBounds(previous => ({minValue: min === undefined ? previous.minValue : parse(min),
        maxValue: max === undefined ? previous.maxValue : parse(max)}));
    }
    if (start !== undefined) setValue(start === null ? null : kind === 'range' ? {start: parse(start), end: parse(end)} : parse(start));
    if (invalid !== undefined) setInvalid(invalid === null ? undefined : invalid);
  };
  const Picker = kind === 'range' ? DateRangePicker : DatePicker;
  const FormHost = options.has('public-form') ? Form : FormContext.Provider;
  const formProps = options.has('public-form') ? form : {value: form};
  const picker = <div id="popup-time-picker">
    <FormHost {...formProps}>
      <Picker label="Appointment" value={value} granularity={granularity} isOpen={open} {...bounds}
        {...(options.has('clock-feedback') && options.has('host-error') ? {errorMessage: 'Host appointment error'} : {})}
        {...(options.has('no-flip') ? {shouldFlip: options.get('no-flip') !== '1'} : {})}
        {...(timing ? {isInvalid: invalid, errorMessage: 'Appointment validation error',
          ...(kind === 'range' ? {startName: 'start', endName: 'end'} : {name: 'appointment'})} : {})}
        isDisabled={disabled} isReadOnly={readOnly} shouldCloseOnSelect={!options.has('keep-open')}
        placeholderValue={placeholder}
        onChange={next => { record('value')(next); setValue(next); }}
        onOpenChange={next => { record('open')(next); setOpen(next); }} />
    </FormHost>
  </div>;
  return <Provider locale={options.get('locale') ?? 'en-US'} colorScheme="light">
    <main aria-label="Popup time fields fixture">
      <button id="before">Before</button>
      {timing ? <form onSubmit={event => { event.preventDefault(); record('submit')(true); }}>
        {picker}
        <button id="fixture-submit" type="submit">Submit</button>
        <button id="fixture-reset" type="reset">Reset</button>
      </form> : picker}
      <button id="after">After</button>
    </main>
  </Provider>;
}

createRoot(document.getElementById('app')).render(options.has('popup-time') ? <PopupTimeApp/> : <App/>);
