import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ColorArea, ColorField, ColorSlider, ColorSwatch, ColorSwatchPicker, ColorWheel, Provider} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';
import './colors-fixture.css';

const profile = new URLSearchParams(location.search);
const disabled = profile.has('disabled');
const rtl = profile.has('rtl');
const semiPurple = '#781EA080';
window.events = [];

function record(type, id, value) {
  window.events.push({
    type, id, value: value?.toString() ?? '', space: value?.getColorSpace() ?? '',
    channels: value ? [...value.getColorChannels(), 'alpha'].map(channel => value.getChannelValue(channel)) : [],
  });
}

const trace = id => ({
  onChange: value => record('change', id, value),
  onChangeEnd: value => record('end', id, value),
});

function Fixture() {
  const [area, setArea] = useState('rgba(40, 80, 100, 0.4)');
  const [wheel, setWheel] = useState('hsba(30, 55%, 90%, 0.7)');
  const updateArea = value => { record('change', 'area', value); setArea(value); };
  window.updateArea = setArea;
  window.updateWheel = setWheel;
  return <Provider locale={rtl ? 'ar' : 'en-US'} background="base">
    <div className="board">
      <div id="area" className="fixture">
        <ColorArea value={area} onChange={updateArea} colorSpace="rgb" xChannel="red" yChannel="green"
          onChangeEnd={v => record('end', 'area', v)} isDisabled={disabled} aria-label="Color area" />
      </div>
      <div id="wheel" className="fixture">
        <ColorWheel value={wheel} onChange={value => { record('change', 'wheel', value); setWheel(value); }}
          onChangeEnd={value => record('end', 'wheel', value)} isDisabled={disabled} aria-label="Color wheel" />
      </div>
      <div id="slider" className="fixture">
        <ColorSlider defaultValue="rgba(200, 30, 60, 0.5)" channel="alpha" label="Alpha" {...trace('slider')} isDisabled={disabled} />
      </div>
      <div id="vertical" className="fixture">
        <ColorSlider defaultValue="hsla(200, 65%, 42%, 0.7)" channel="lightness" orientation="vertical"
          label="Lightness" {...trace('vertical')} isDisabled={disabled} />
      </div>
      <div id="hex" className="fixture">
        <ColorField label="Hex" defaultValue="#0000FF" onChange={v => record('change', 'field', v)} isDisabled={disabled} />
      </div>
      <div id="channel" className="fixture">
        <Provider locale="de-DE">
          <ColorField label="Saturation" defaultValue="hsla(200, 65%, 42%, 0.7)" channel="saturation"
            onChange={v => record('change', 'channel', v)} isDisabled={disabled} />
        </Provider>
      </div>
      <div id="partial" className="fixture"><ColorSwatch color={semiPurple} rounding="none" colorName="Transparent purple" /></div>
      <div id="transparent" className="fixture"><ColorSwatch color="#fff0" rounding="full" /></div>
      <div id="picker" className="fixture">
        <ColorSwatchPicker defaultValue="#2864dc" onChange={v => record('select', 'picker', v)}>
          <ColorSwatch color="#2864dc" /><ColorSwatch color="#28d264" /><ColorSwatch color="#E38939" />
          <ColorSwatch color={semiPurple} /><ColorSwatch color="#0000" />
        </ColorSwatchPicker>
      </div>
    </div>
  </Provider>;
}
createRoot(document.getElementById('app')).render(<Fixture />);
