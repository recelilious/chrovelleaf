import React from 'react';
import {createRoot} from 'react-dom/client';
import {Calendar, DateField, DatePicker, DateRangePicker, Provider, RangeCalendar, TimeField} from '@react-spectrum/s2';
import {CalendarDate, Time, parseZonedDateTime} from '@internationalized/date';
import '@react-spectrum/s2/page.css';
import './dates-fixture.css';

const options = new URLSearchParams(location.search);
const today = new CalendarDate(2024, 2, 28);
const unavailable = date => date.year === 2024 && date.month === 2 && date.day === 29;
window.dateEvents = [];
const record = name => value => {
  const display = typeof value === 'boolean' ? value : value?.start
    ? [value.start.toString(), value.end.toString()] : value?.toString() ?? null;
  window.dateEvents.push([name, display]);
};

function App() {
  const locale = options.get('locale') ?? 'en-US';
  const zoned = options.has('zoned');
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
        <div id="date-field"><DateField label="Date" onChange={record('date-field:changed')}/></div>
        <div id="time-field"><TimeField label="Time" defaultValue={new Time(23, 59)}
          onChange={record('time-field:changed')}/></div>
      </section>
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

createRoot(document.getElementById('app')).render(<App/>);
