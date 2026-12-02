import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  ActionButton, Avatar, AvatarGroup, Badge, CardView, Content, Heading, Image, ImageCoordinator,
  IllustratedMessage, NotificationBadge, Provider, Skeleton, SkeletonCollection, StatusLight
} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const portrait = name => '/identity-image/' + name;
const square = {width: 80, height: 40, objectFit: 'cover'};
const image = (id, name) => <Image alt={id} src={portrait(name)} UNSAFE_style={square}
  renderError={() => <div data-fallback style={{background: '#a44064', width: 80, height: 40}}/>}/>;

class ErrorBoundary extends React.Component {
  state = {message: ''};
  static getDerivedStateFromError(error) {
    return {message: error.message};
  }
  render() {
    return this.state.message ? <span>{this.state.message}</span> : this.props.children;
  }
}

function Cell({name, x, y, children, width, direction}) {
  return <div data-case={name} dir={direction} style={{
    position: 'absolute', top: y, left: x, width, display: 'flex', alignItems: 'flex-start'
  }}>{children}</div>;
}

function Message({orientation, size}) {
  return <IllustratedMessage orientation={orientation} size={size}>
    <svg aria-hidden="true" width="48" height="30" style={{gridArea: 'illustration', display: 'block', alignSelf: 'center'}}>
      <rect width="48" height="30" fill="#27a587"/>
    </svg>
    <Heading>Empty</Heading>
    <Content>Try again later.</Content>
  </IllustratedMessage>;
}

function placeholderCards() {
  window.identityCollectionRenders += 1;
  return <Badge>Collection placeholder</Badge>;
}
window.identityCollectionRenders = 0;

function Fixture() {
  const [loading, setLoading] = useState(true);
  const [showCancelled, setShowCancelled] = useState(true);
  const [isTimedBatch, setTimedBatch] = useState(false);
  const [showMaskedImage, setShowMaskedImage] = useState(false);
  const [maskImage, setMaskImage] = useState(true);
  window.identityFixture = {setLoading, setShowCancelled, setTimedBatch, setShowMaskedImage, setMaskImage};
  const members = [<Avatar key="one" alt="A" src={portrait('red')}/>,
    <Avatar key="two" alt="B" src={portrait('green')}/>,
    <Avatar key="three" alt="C"/>];
  const theme = new URLSearchParams(location.search).get('theme') ?? 'light';
  const locale = new URLSearchParams(location.search).get('locale') ?? 'en-US';
  return <Provider colorScheme={theme} locale={locale} UNSAFE_style={{minHeight: 550, direction: 'ltr', fontFamily: 'Arial', '--s2-font-family-sans': 'Arial'}}>
    <button id="before" style={{position: 'absolute', top: 515, left: 20}}>Before</button>
    <Cell name="avatar" x={20} y={20}><Avatar alt="Portrait" src={portrait('red')}/></Cell>
    <Cell name="avatar-empty" x={70} y={20}><Avatar alt="Missing portrait"/></Cell>
    <Cell name="avatar-large" x={120} y={20}><Avatar size={64} isOverBackground alt="" src={portrait('green')}/></Cell>
    <Cell name="group" x={208} y={20} direction="ltr"><AvatarGroup label="Team">{members}</AvatarGroup></Cell>
    <Cell name="group-rtl" x={400} y={20} direction="rtl"><AvatarGroup label="Team">{members}</AvatarGroup></Cell>
    {['S','M','L','XL'].map((size, i) => <React.Fragment key={size}>
      <Cell name={'badge-' + size} x={20 + i * 140} y={110}><Badge size={size}>Done</Badge></Cell>
      <Cell name={'status-' + size} x={20 + i * 140} y={220}>
        <StatusLight size={size} variant="positive" role="status">Active</StatusLight>
      </Cell>
    </React.Fragment>)}
    <Cell name="badge-wrap" x={20} y={165} width={68}>
      <Badge variant="informative" fillStyle="outline">Wrap this label</Badge>
    </Cell>
    <Cell name="badge-truncate" x={160} y={165} width={68}>
      <Badge variant="cinnamon" fillStyle="subtle" overflowMode="truncate">Wrap this label</Badge>
    </Cell>
    <Cell name="badge-outline-named" x={300} y={165}><Badge variant="yellow" fillStyle="outline">Outline</Badge></Cell>
    <Cell name="status-default" x={580} y={220}><StatusLight>Ready</StatusLight></Cell>
    <Cell name="notice-dot" x={20} y={272}><NotificationBadge/></Cell>
    <Cell name="notice-one" x={60} y={272}><NotificationBadge value={1}/></Cell>
    <Cell name="notice-99" x={105} y={272}><NotificationBadge value={99}/></Cell>
    <Cell name="notice-100" x={165} y={272}><NotificationBadge value={100}/></Cell>
    <Cell name="notice-xl" x={230} y={272}><NotificationBadge size="XL" value={1}/></Cell>
    <Cell name="notice-zero" x={285} y={272}>
      <ErrorBoundary><NotificationBadge value={0}/></ErrorBoundary>
    </Cell>
    <Cell name="notice-disabled" x={550} y={265}>
      <ActionButton isDisabled><NotificationBadge value={1}/> Disabled</ActionButton>
    </Cell>
    <Cell name="image-ready" x={20} y={322}>{image('Ready', 'red')}</Cell>
    <Cell name="image-fast" x={120} y={322}>{image('Fast', 'fast')}</Cell>
    <Cell name="image-first" x={220} y={322}>
      <ImageCoordinator timeout={1000}>
        {image('First', 'first')}
        <div style={{marginLeft: 20}} data-case="image-second">{image('Second', 'second')}</div>
        <div style={{marginLeft: 20}} data-case="image-error">{image('Error', 'error')}</div>
        {showCancelled && <div style={{marginLeft: 20}}>{image('Cancelled', 'cancelled')}</div>}
      </ImageCoordinator>
    </Cell>
    {isTimedBatch && <Cell name="image-timeout" x={20} y={370}>
      <ImageCoordinator timeout={230}>
        {image('Timed ready', 'timed-ready')}{image('Timed late', 'timed-late')}
      </ImageCoordinator>
    </Cell>}
    {showMaskedImage && <Cell name="image-masked" x={610} y={322}>
      <Skeleton isLoading={maskImage}>{image('Masked', 'masked')}</Skeleton>
    </Cell>}
    <Cell name="message-default" x={20} y={420} width={150}><Message/></Cell>
    <Cell name="message-horizontal" x={190} y={420} width={184}><Message orientation="horizontal" size="S"/></Cell>
    <Cell name="skeleton-first" x={416} y={420}>
      <Skeleton isLoading={loading}><Badge>Loading</Badge></Skeleton>
    </Cell>
    <Cell name="skeleton-second" x={555} y={420}>
      <Skeleton isLoading={loading}><Badge>Loading</Badge></Skeleton>
    </Cell>
    <button id="after" style={{position: 'absolute', top: 515, left: 90}}>After</button>
    <Cell name="skeleton-collection" x={416} y={465} width={255}>
      <CardView size="XS" aria-label="Loading cards" UNSAFE_style={{width: 255, height: 44}}>
        <SkeletonCollection>{placeholderCards}</SkeletonCollection>
      </CardView>
    </Cell>
  </Provider>;
}

function CollectionFixture() {
  const [ready, setReady] = useState(false);
  window.identityCollectionActivations ??= 0;
  window.readyIdentityCollection = () => setReady(true);
  const theme = new URLSearchParams(location.search).get('theme') ?? 'light';
  return <Provider colorScheme={theme} locale="en-US" UNSAFE_style={{'--s2-font-family-sans': 'Arial'}}>
    <button id="before">Before</button>
    <Cell name="skeleton-collection" x={416} y={465} width={255}>
      {ready ? <ActionButton onPress={() => { window.identityCollectionActivations++; }}>Loaded action</ActionButton>
      : <CardView size="XS" aria-label="Loading cards" UNSAFE_style={{width: 255, height: 44}}>
        <SkeletonCollection>{placeholderCards}</SkeletonCollection>
      </CardView>}
    </Cell>
    <button id="after">After</button>
  </Provider>;
}

const collectionOnly = new URLSearchParams(location.search).has('collection-only');
createRoot(document.getElementById('root')).render(collectionOnly ? <CollectionFixture/> : <Fixture/>);
