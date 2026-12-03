import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {GridList, GridListItem} from 'react-aria-components/GridList';
import {Size, Virtualizer, WaterfallLayout} from 'react-aria-components/Virtualizer';
import {
  AssetCard, Avatar, Card, CardPreview, CardView, CollectionCardPreview, Content, Footer,
  Image, ProductCard, Provider, SelectBox, SelectBoxGroup, Text, UserCard,
} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const colors = ['#267060', '#765eb2', '#d99844', '#2d75b3', '#ac524d'];
const artwork = (i, w = 120, h = 80) => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${colors[i]}"/></svg>`);
const choices = [['a', 'Amber'], ['b', 'Berth'], ['c', 'Cedar'], ['d', 'Dune'],
  ['e', 'Elm'], ['f', 'Fern'], ['g', 'Grove'], ['h', 'Harbor']];
const record = (...event) => window.cardsEvents.push(event);
window.cardsEvents = [];

function Matrix() {
  return <div className="matrix">
    <Card id="card"><CardPreview><Image src={artwork(0)}/></CardPreview>
      <Content><Text slot="title">Amber</Text></Content></Card>
    <AssetCard id="asset"><CardPreview><Image src={artwork(1)}/></CardPreview>
      <Content><Text slot="title">Asset</Text></Content></AssetCard>
    <ProductCard id="product"><CardPreview><Image slot="preview" src={artwork(2)}/></CardPreview>
      <Image slot="thumbnail" src={artwork(3)}/>
      <Content><Text slot="title">Product</Text></Content><Footer><span>Metadata</span></Footer></ProductCard>
    <UserCard id="user"><CardPreview><Image src={artwork(3)}/></CardPreview>
      <Avatar src={artwork(4)} alt="Profile"/><Content><Text slot="title">User</Text></Content></UserCard>
    <Card id="collection"><CollectionCardPreview>{colors.slice(0, 4).map((_, i) =>
      <Image key={i} src={artwork(i)}/> )}</CollectionCardPreview></Card>
  </div>;
}

function Options({horizontal, multiple}) {
  return <SelectBoxGroup aria-label="Options" orientation={horizontal ? 'horizontal' : 'vertical'}
    selectionMode={multiple ? 'multiple' : 'single'} onSelectionChange={keys => record('selection', keys === 'all' ? 'all' : [...keys].sort())}>
    {choices.slice(0, 5).map(([id, name], i) => <SelectBox key={id} id={id} textValue={name} isDisabled={id === 'b'}>
      <span slot="illustration" style={{background: colors[i], width: 48, height: 48, gridArea: 'illustration'}}/>
      <Text slot="label">{name}</Text><Text slot="description">Additional detail</Text>
    </SelectBox>)}
  </SelectBoxGroup>;
}

function Grid({waterfall, highlight}) {
  const [rows, setRows] = useState(choices);
  window.reorderCards = () => setRows(old => [old[1], old[0], ...old.slice(2)]);
  return <CardView aria-label="Cards" layout={waterfall ? 'waterfall' : 'grid'}
    selectionMode="multiple" selectionStyle={highlight ? 'highlight' : 'checkbox'}
    onSelectionChange={keys => record('selection', keys === 'all' ? 'all' : [...keys].sort())}
    styles={undefined} UNSAFE_style={{height: 355}}>
    {rows.map(([id, name], i) => <Card key={id} id={id} aria-label={name} textValue={name}
      isDisabled={id === 'b'} onAction={() => record('primary', id)}>
      <CardPreview><Image src={artwork(i % colors.length, 120, waterfall ? 56 + (i % 3) * 36 : 80)}/></CardPreview>
      <Content><Text slot="title">{name}</Text>{id === 'a' &&
        <button aria-label="Card details" onClick={() => record('details', id)}>Details</button>}</Content>
    </Card>)}
  </CardView>;
}

function SpatialWaterfall() {
  const [count, setCount] = useState(3);
  window.appendWaterfallCard = () => setCount(4);
  // The same pinned layout delegate and M/regular bounds used by CardView.
  // Use four real rows here, without CardView's trailing load sentinel.
  const layoutOptions = {minSpace: new Size(16, 16), minItemSize: new Size(200, 200), maxItemSize: new Size(280, 280)};
  return <Virtualizer layout={WaterfallLayout} layoutOptions={layoutOptions}>
    <GridList aria-label="Spatial waterfall" layout="grid" selectionMode="multiple"
      selectionBehavior="toggle" onSelectionChange={keys => record('selection', [...keys].sort())}
      style={{height: 355, overflow: 'auto'}}>
      {choices.slice(0, count).map(([id, name], i) => {
        const height = i === 1 ? 300 : 100;
        return <GridListItem key={id} id={id} aria-label={name} textValue={name}
          style={{height, minHeight: height, maxHeight: height}}>{name}</GridListItem>;
      })}
    </GridList>
  </Virtualizer>;
}

const query = new URLSearchParams(location.search);
const scene = query.get('scene');

function MeasuredCards({waterfall}) {
  const [late, setLate] = useState(false);
  window.loadMeasuredImage = () => setLate(true);
  return <CardView aria-label="Measured cards" layout={waterfall ? 'waterfall' : 'grid'}
    selectionMode="multiple" onSelectionChange={keys => record('selection', [...keys].sort())}
    UNSAFE_style={{height: 360, scrollbarWidth: 'none'}}>
    {[...choices, ['i', 'Iris'], ['j', 'Juniper'], ['k', 'Kelp'], ['l', 'Lotus']].map(([id, name], index) => {
      const mediaHeight = index === 0 && late ? 168 : [60, 124, 44, 94][index % 4];
      const title = index % 2 ? `${name} and the summer collection along the harbor` : name;
      return <Card key={id} id={id} aria-label={name} textValue={name}>
        <div className="intrinsic" style={{flexShrink: 0, width: '100%'}}>
          <img alt="" src={artwork(index % colors.length, 120, mediaHeight)} width="120" height={mediaHeight}
            style={{display: 'block', width: '100%', height: mediaHeight}}/>
          <div className="measured-title" style={{font: '14px Arial', lineHeight: '18px', padding: '12px'}}>{title}</div>
        </div>
      </Card>;
    })}
  </CardView>;
}

createRoot(document.getElementById('app')).render(<Provider locale="en-US" background="base">
  <button id="before">Before</button>
  <div id="subject" style={{width: scene === 'matrix' ? 1240 : 620}}>
    {scene === 'measured' ? <MeasuredCards waterfall={query.has('waterfall')}/> : scene === 'matrix' ? <Matrix/> : scene === 'spatial-waterfall' ? <SpatialWaterfall/> : scene === 'boxes' ?
      <Options horizontal={query.has('horizontal')} multiple={query.has('multiple')}/> :
      <Grid waterfall={query.has('waterfall')} highlight={query.has('highlight')}/>}
  </div>
  <button id="after">After</button>
</Provider>);
