import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ColorSwatch, ColorSwatchPicker, Provider} from '@react-spectrum/s2';
import {ColorSwatchPicker as AriaPicker, ColorSwatchPickerItem} from 'react-aria-components/ColorSwatchPicker';
import '@react-spectrum/s2/page.css';
const plan = SWATCH_PICKER_PLAN;

const params = new URLSearchParams(location.search);
const spec = plan.cases.find(test => test.name === params.get('case'));
const rtl = params.get('direction') === 'rtl';
const byte = channel => channel.toString(16).padStart(2, '0');
const hex = key => '#' + plan.colors[key].slice(0, 3).map(byte).join('');
const hexa = key => hex(key) + byte(Math.round((plan.colors[key][3] ?? 1) * 255));
const color = key => key === spec.duplicate ? 'rgb(' + plan.colors.a.slice(0, 3).join(', ') + ')' : hexa(key);

function Fixture() {
  const [selected, setSelected] = useState(spec.selected);
  const [locale, setLocale] = useState(spec.locale ?? (rtl ? 'ar' : 'en-US'));
  window.setLocale = setLocale;
  window.setSelection = setSelected;
  const aria = Boolean(spec.disabled);
  const Picker = aria ? AriaPicker : ColorSwatchPicker;
  const changed = value => {
    const selectedHex = value.toString('hexa').toLowerCase();
    window.requests.push({key: Object.keys(plan.colors).find(key => hexa(key) === selectedHex),
      observed: [...document.querySelectorAll('[role=option][aria-selected=true]')].map(item => item.dataset.key)});
    if (window.accept) setSelected(window.requests.at(-1).key);
  };
  return <Provider locale={locale}>
    <button id="before">Before</button>
    <div style={{width: spec.columns * 36 - 4}}>
      <Picker aria-label="Swatches" {...(!spec.defaultColor ? {value: color(selected)} : {})} onChange={changed}
        {...(aria ? {style: {display: 'flex', flexWrap: 'wrap', gap: 4}} : {})}>
        {[...spec.items].map(key => aria ?
          <ColorSwatchPickerItem key={key} color={color(key)} isDisabled={spec.disabled.includes(key)} data-probe={key}
            style={{width: 32, height: 32}}>{key}</ColorSwatchPickerItem> :
          <ColorSwatch key={key} color={color(key)} colorName={spec.unlabeled?.includes(key) ? undefined : key} data-probe={key}/>)}
      </Picker>
    </div>
    <button id="after">After</button>
  </Provider>;
}

window.accept = true;
window.requests = [];
createRoot(document.getElementById('app')).render(<Fixture />);
