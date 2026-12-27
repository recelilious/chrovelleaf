// SPDX-License-Identifier: Apache-2.0
import React, {useState} from 'react';
import {Badge} from '@react-spectrum/s2/Badge';
import {ColorSwatch} from '@react-spectrum/s2/ColorSwatch';
import {ColorSwatchPicker} from '@react-spectrum/s2/ColorSwatchPicker';
import {Link} from '@react-spectrum/s2/Link';
import {LinkButton, Text} from '@react-spectrum/s2/LinkButton';
import {SegmentedControl, SegmentedControlItem} from '@react-spectrum/s2/SegmentedControl';
import {Slider} from '@react-spectrum/s2/Slider';
import AIMark from '@react-spectrum/s2/icons/AIMark';
import ChevronRight from '@react-spectrum/s2/icons/ChevronRight';
import ViewGrid from '@react-spectrum/s2/icons/ViewGrid';
import {icon} from './graphics.mjs';
import {s} from 'site-styles';
import './home.css';

const shapes = [
  {id: 'leaf', name: 'Leaf', alt: 'A fan of folded multicolor leaves'},
  {id: 'flower', name: 'Flower', alt: 'A flower formed from folded multicolor petals'},
  {id: 'layers', name: 'Layers', alt: 'A row of layered multicolor folds'}
];

const palette = [
  {name: 'Indigo', hex: '#6845F5', hue: 0},
  {name: 'Blue', hex: '#337AFF', hue: -28},
  {name: 'Teal', hex: '#10BAA1', hue: -94},
  {name: 'Gold', hex: '#FFB536', hue: 144},
  {name: 'Coral', hex: '#FF6255', hue: 104},
  {name: 'Pink', hex: '#EF58AF', hue: 63}
];

function Artwork({base}) {
  const [shapeId, setShapeId] = useState(shapes[0].id);
  const [hex, setHex] = useState(palette[0].hex);
  const [opacity, setOpacity] = useState(100);
  const shape = shapes.find(({id}) => id === shapeId);
  const color = palette.find(entry => entry.hex === hex);

  // The pinned S2 SegmentedControl, ColorSwatchPicker and Slider own pointer and keyboard input.
  return <div className="home-studio" role="group" aria-label="Interactive illustration">
    <img
      id="art"
      src={`${base}assets/${shape.id}.svg`}
      alt={shape.alt}
      width={550}
      height={440}
      style={{'--art-hue': `${color.hue}deg`, opacity: opacity / 100}}
    />
    <div className="shape home-shape js-only">
      <SegmentedControl aria-label="Illustration shape" selectedKey={shapeId} onSelectionChange={setShapeId}>
        {shapes.map(({id, name}) => <SegmentedControlItem key={id} id={id} data-mode={id} aria-label={`${name} illustration`}>
          <span className="home-shape-icon" dangerouslySetInnerHTML={{__html: icon(id, 20)}} />
        </SegmentedControlItem>)}
      </SegmentedControl>
    </div>
    <div className={`palette home-palette js-only ${s.panel} ${s.border}`}>
      <div className={`home-palette-heading ${s.small}`}>
        <span id="palette-label">Color</span>
        <output id="hex" aria-label="Selected color hex value" className={`${s.detail} ${s.muted}`}>{hex}</output>
      </div>
      <ColorSwatchPicker
        aria-labelledby="palette-label"
        value={hex}
        onChange={color => setHex(color.toString('hex').toUpperCase())}
        size="S"
        rounding="full"
      >
        {palette.map(({name, hex, hue}) => <ColorSwatch key={hex} color={hex} colorName={name} data-hue={hue} />)}
      </ColorSwatchPicker>
      <Slider
        label="Opacity"
        value={opacity}
        onChange={setOpacity}
        minValue={0}
        maxValue={100}
        step={1}
        size="S"
        isEmphasized
        formatOptions={{style: 'unit', unit: 'percent'}}
      />
    </div>
  </div>;
}

function Playground({base}) {
  const components = `${base}components/`;

  return <section className={`home-play ${s.layer1}`} aria-labelledby="playground-title">
    <div className="shell home-play-inner">
      <h2 id="playground-title" className={s.h2}>Component playground</h2>
      <div className="home-all-components">
        <Link href={components} isStandalone><span className="home-link-content">All components <ChevronRight /></span></Link>
      </div>
      <p className={`home-caption ${s.body} ${s.muted}`}>
        This site and its demos use <Link href={`${base}examples/#web-reference`}>Adobe React Spectrum 2</Link>. The demos show the original web behavior. Chrovelleaf runs <Link href={`${base}examples/`}>natively in Rust and Slint</Link>.
      </p>
      <div className="home-tiles">
        {['Button', 'Switch', 'Slider'].map(name => <article key={name} className={`home-tile ${s.panel} ${s.border}`}>
          <div className="specimen js-only">
            <iframe
              title={`${name} · Adobe Spectrum 2 web reference`}
              loading="lazy"
              src={`${base}web/demo.html?control=${name}&v=${DEMO_VERSION}`}
              height={150}
            />
          </div>
          <div className="home-tile-action">
            <Link href={`${components}${name}/`} isStandalone>
              <span className="home-link-content">{name}<ChevronRight /></span>
            </Link>
          </div>
        </article>)}
      </div>
    </div>
  </section>;
}

export function Home({base = './', release, releaseLabel}) {
  return <>
    <section className="hero shell" aria-labelledby="home-title">
      <div className="home-intro">
        <div className="home-release">
          <Link href={release} isStandalone>
            <span className="home-link-content"><Badge variant="indigo" fillStyle="subtle">{releaseLabel}</Badge><ChevronRight /></span>
          </Link>
        </div>
        <h1 id="home-title" className={s.display}>Native controls<br />for <em>Rust &amp; Slint.</em></h1>
        <p className={`${s.lead} ${s.muted}`}>Build desktop apps with 136 controls inspired by Adobe Spectrum 2. Runs on winit without a web runtime.</p>
        <div className="home-actions">
          <LinkButton href={`${base}guides/first-window/`} size="L" variant="accent" UNSAFE_className="primary ">
            <Text>Get started</Text><ChevronRight />
          </LinkButton>
          <LinkButton href={`${base}components/`} size="L" variant="secondary" fillStyle="outline" UNSAFE_className="secondary ">
            <ViewGrid /><Text>Browse components</Text>
          </LinkButton>
        </div>
        <div className="home-agent">
          <Link href={`${base}agents/`} isStandalone UNSAFE_className="agent-link ">
            <span className="home-link-content"><AIMark /> Use with your agent <ChevronRight /></span>
          </Link>
        </div>
      </div>
      <Artwork base={base} />
    </section>
    <Playground base={base} />
    <section className="home-learning shell" aria-labelledby="learning-title">
      <div>
        <div className={`${s.detail} ${s.muted}`}>Hands-on guide</div>
        <h2 id="learning-title" className={s.h2}>Build a settings panel</h2>
        <p className={`${s.body} ${s.muted}`}>
          Connect a radio group, a checkbox and a switch to your application state. Let people review their choices before applying them.
        </p>
        <Link href={`${base}guides/settings-panel/`} isStandalone>
          <span className="home-link-content">Follow the tutorial <ChevronRight /></span>
        </Link>
      </div>
      <Link href={`${base}examples/`} aria-label="See the native Preview 7 export settings demo on Windows" isStandalone>
        <img className="home-learning-photo" width={1600} height={1120} loading="lazy" src={`${base}assets/preview.png`} alt="" />
      </Link>
    </section>
  </>;
}
