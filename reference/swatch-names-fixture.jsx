import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ColorSwatch, ColorSwatchPicker} from '@react-spectrum/s2';
import {I18nProvider} from 'react-aria';

function colorString({space, channels: [a, b, c], alpha}) {
  return space === 'rgb' ? `rgba(${a}, ${b}, ${c}, ${alpha})`
    : `${space}a(${a}, ${b}%, ${c}%, ${alpha})`;
}

const app = createRoot(document.getElementById('app'));
window.showSwatches = ({locale, cases, renamed}) => {
  flushSync(() => app.render(
    <I18nProvider locale={locale}>
      {cases.map(spec => {
        const color = colorString(spec);
        const colorName = renamed && spec.label ? 'Updated ink' : spec.label;
        return <section key={spec.id} data-case={spec.id}>
          <ColorSwatch color={color} colorName={colorName} />
          <ColorSwatchPicker value={color}>
            <ColorSwatch color={color} colorName={colorName} />
          </ColorSwatchPicker>
          {spec.description && <ColorSwatch data-fixture="combined" color={color}
            colorName={colorName} aria-label={spec.description} />}
        </section>;
      })}
    </I18nProvider>
  ));
};
