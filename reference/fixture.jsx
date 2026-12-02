import React from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '@react-spectrum/s2/Button';
import {Divider} from '@react-spectrum/s2/Divider';
import '@react-spectrum/s2/page.css';
import './fixture.css';
import {orientations, sizes, swatches} from './profiles.mjs';

const events = [];
window.referenceEvents = events;

function Dividers() {
  return (
    <main>
      <div className="matrix">
        <span>Color context</span>
        {orientations.flatMap(orientation =>
          sizes.map(size => <span key={orientation + size}>{size} {orientation}</span>)
        )}
        {swatches.map(({name, staticColor, backdrop}) => (
          <React.Fragment key={name}>
            <span>{name}</span>
            {orientations.flatMap(orientation => sizes.map(size => (
              <div
                key={orientation + size}
                className="swatch"
                style={backdrop && {backgroundColor: backdrop, '--s2-container-bg': backdrop}}
              >
                <div className={`track ${orientation}`}>
                  <Divider id={`divider-${name}-${orientation}-${size}`}
                    size={size} orientation={orientation} staticColor={staticColor} />
                </div>
              </div>
            )))}
          </React.Fragment>
        ))}
        <span>Default props</span>
        <div className="swatch">
          <div className="track horizontal">
            <Divider id="divider-default" />
          </div>
        </div>
      </div>
    </main>
  );
}

function ButtonFixture() {
  const [isDisabled, setDisabled] = React.useState(false);
  const [isPending, setPending] = React.useState(false);
  window.referenceDisableButton = () => setDisabled(true);
  window.referenceSetPending = setPending;

  return (
    <main className="button-fixture">
      <button id="before">Before</button>
      <Button
        id="subject"
        isDisabled={isDisabled}
        isPending={isPending}
        onFocus={() => events.push('focus')}
        onBlur={() => events.push('blur')}
        onPressStart={event => events.push(`pressstart:${event.pointerType}`)}
        onPressEnd={event => events.push(`pressend:${event.pointerType}`)}
        onPressChange={pressed => events.push(`presschange:${pressed}`)}
        onPressUp={event => events.push(`pressup:${event.pointerType}`)}
        onPress={event => events.push(`press:${event.pointerType}`)}
      >
        Reference button
      </Button>
      <button id="after">After</button>
    </main>
  );
}

createRoot(document.getElementById('app')).render(
  location.pathname === '/button' ? <ButtonFixture /> : <Dividers />
);
