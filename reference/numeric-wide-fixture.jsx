import React from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Provider} from '@react-spectrum/s2/Provider';
import {NumberField} from '@react-spectrum/s2/NumberField';
import {Slider} from '@react-spectrum/s2/Slider';
import {RangeSlider} from '@react-spectrum/s2/RangeSlider';

const root = createRoot(document.getElementById('app'));
window.mountNumber = ({id, locale, style, currency, grouping, initial, minimum, maximum, step, shared, maximumFractionDigits}) => {
  const formatOptions = {style, currency, useGrouping: grouping, maximumFractionDigits};
  const start = Math.min(0, initial);
  const end = Math.max(0, initial);
  const limit = Math.fround(3.4028234663852886e38);
  const events = [];
  window.numericEvents = events;
  flushSync(() => root.render(
    <Provider key={id} locale={locale}>
      <NumberField label="Amount" defaultValue={initial}
        minValue={minimum === -limit ? undefined : minimum} maxValue={maximum === limit ? undefined : maximum}
        step={step || undefined} formatOptions={formatOptions} onChange={value => events.push(value)} />
      {shared && <>
        <Slider label="Single value" minValue={start} maxValue={end} value={initial} formatOptions={formatOptions} />
        <RangeSlider label="Value range" minValue={start} maxValue={end} value={{start, end}} formatOptions={formatOptions} />
      </>}
      <button type="button">Next</button>
    </Provider>
  ));
};
