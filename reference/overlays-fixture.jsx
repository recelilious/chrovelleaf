import React from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {
  ActionButton, AlertDialog, Button, ButtonGroup, Content, ContextualHelp, CustomDialog,
  Dialog, DialogContainer, DialogTrigger, FullscreenDialog, Heading, Menu, MenuItem, MenuTrigger, Popover, Provider,
  Tooltip, TooltipTrigger
} from '@react-spectrum/s2';
import {ContextualHelpPopover} from '@react-spectrum/s2/ContextualHelp';
import '@react-spectrum/s2/page.css';

const params = new URLSearchParams(location.search);
const scenario = params.get('scenario');
const placement = params.get('placement') ?? undefined;
const variant = params.get('variant') ?? undefined;
const trace = [];
const horizontal = params.has('horizontal');
if (horizontal) document.documentElement.style.overflow = 'clip';
window.overlayTrace = trace;

function MotionPreferenceFixture() {
  const kind = params.get('kind');
  const [open, setOpen] = React.useState(false);
  window.motionOpen = open;
  window.motionSetOpen = value => flushSync(() => setOpen(value));
  const origin = <Button id="motion-origin">Open overlay</Button>;
  const child = <button id="motion-child">Inside overlay</button>;
  return <Provider locale="en-US" colorScheme="light" background="base">
    <div style={placement ? {position: 'absolute', left: 260, top: 190} : {padding: 140}}>
      {kind === 'menu' ? <MenuTrigger isOpen={open} onOpenChange={setOpen} direction={placement}>
        <ActionButton id="motion-origin">Commands</ActionButton>
        <Menu aria-label="Commands"><MenuItem id="alpha">Alpha</MenuItem><MenuItem id="bravo">Bravo</MenuItem></Menu>
      </MenuTrigger> : kind === 'tooltip' ? <TooltipTrigger isOpen={open} onOpenChange={setOpen} placement={placement}>
        {origin}<Tooltip id="motion-surface">Motion tooltip</Tooltip>
      </TooltipTrigger> : <DialogTrigger isOpen={open} onOpenChange={value => {
        trace.push(value ? 'open' : 'close');
        setOpen(value);
      }}>
        {origin}
        {variant === 'custom' ? <CustomDialog aria-label="Motion dialog">{child}</CustomDialog>
          : variant === 'alert' ? <AlertDialog title="Motion dialog" primaryActionLabel="Continue" autoFocusButton="primary"
              onPrimaryAction={() => trace.push('primary')}>Review</AlertDialog>
          : variant === 'fullscreen' || variant === 'fullscreenTakeover'
          ? <FullscreenDialog variant={variant}><Heading slot="title">Motion dialog</Heading><Content>{child}</Content></FullscreenDialog>
          : kind === 'dialog' ? <Dialog><Heading slot="title">Motion dialog</Heading><Content>{child}</Content></Dialog>
          : <Popover id="motion-surface" placement={placement}>{child}</Popover>}
      </DialogTrigger>}
    </div>
  </Provider>;
}

function ExitLifecycleFixture() {
  const [open, setOpen] = React.useState(false);
  const [changed, setChanged] = React.useState(false);
  const profile = params.get('profile');
  const general = params.has('general');
  window.exitSetOpen = value => flushSync(() => setOpen(value));
  window.exitMutateChild = () => flushSync(() => setChanged(true));
  window.exitIsOpen = open;
  const child = <>
    <div id="exit-color" style={{width: 120, height: 36, background: changed ? '#0000ff' : '#ff0000'}} />
    <div><button id="exit-child" onClick={() => trace.push(['child'])}>{changed ? 'Updated child' : 'Original child'}</button></div>
    <button id="exit-next">Next child</button>
    {general && <div id="exit-inner-scroll" style={{overflowY: 'auto', width: 120, height: 52}}
      onDragOver={event => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (window.exitProbeStationaryDrag) trace.push(['dragover-inner']);
      }}
      onDrop={event => {event.preventDefault(); trace.push(['drop-inner']);}}>
      <div style={{height: 240}}>Nested scrollable child</div>
    </div>}
    {general && <div id="exit-inner-drag" draggable="true"
      onDragStart={event => {
        event.dataTransfer.setData('text/plain', 'overlay drag');
        event.dataTransfer.effectAllowed = 'copyMove';
      }}
      onDragEnd={event => trace.push(['dragend', event.dataTransfer.dropEffect])}>Drag within exit panel</div>}
  </>;
  const surface = profile === 'dialog'
    ? <Dialog aria-label="Exit test dialog"><Content>{child}</Content></Dialog>
    : <Popover id="exit-surface" size="S" placement="bottom" isNonModal={profile === 'nonmodal'}>{child}</Popover>;
  return <Provider locale="en-US" colorScheme="light" background="base">
    <div style={{display: 'contents'}} onKeyDown={event => {
      if (event.key === 'Escape') trace.push(['app-escape', event.repeat]);
    }}>
      <button id="exit-before">Before</button>
      <button id="exit-under" onClick={() => trace.push(['under'])} style={{position: 'fixed', left: 0, top: 40}}>Under</button>
      {general && <>
        <div id="exit-outer-scroll" style={{position: 'fixed', overflowY: 'auto', width: 120, height: 52}}
          onDragOver={event => {
            if (window.exitProbeStationaryDrag) trace.push(['dragover-under', window.exitUnderAccepts]);
            if (window.exitUnderAccepts !== false) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }
          }}
          onDrop={event => {event.preventDefault(); trace.push(['drop-under', event.dataTransfer.getData('text/plain')]);}}>
          <div style={{height: 240}}>Underlying scrollable content</div>
        </div>
        <div id="exit-drag" draggable="true" style={{position: 'fixed', top: 36, left: 10}}
          onDragStart={event => event.dataTransfer.setData('text/plain', 'overlay drag')}>Drag to scroll target</div>
      </>}
      <div style={{position: 'fixed', left: 282, top: 100}}>
        <DialogTrigger isOpen={open} onOpenChange={value => {
          trace.push(['open-change', value]);
          setOpen(value);
        }}>
          <Button id="exit-origin">Open exit fixture</Button>
          {surface}
        </DialogTrigger>
      </div>
      <button id="exit-after">After</button>
      <div id="exit-occluder" style={{display: 'none', position: 'fixed', zIndex: 100000, background: '#00aa00', pointerEvents: 'none'}} />
    </div>
  </Provider>;
}

function ModalProviderFixture() {
  const action = name => () => trace.push([name]);
  return <Provider locale="en-US" colorScheme="light" background="base">
    <Button id="provider-background" onPress={action('background')}>Provider background</Button>
    <DialogTrigger>
      <Button id="provider-origin">Open provider outer</Button>
      <Dialog>{({close}) => <>
        <Heading slot="title">Provider outer</Heading>
        <Content>
          <Button onPress={action('outer')}>Provider outer action</Button>
          <DialogTrigger>
            <Button id="provider-inner-origin">Open provider inner</Button>
            <AlertDialog title="Provider inner" primaryActionLabel="Confirm provider inner"
              cancelLabel="Cancel provider inner" autoFocusButton="primary" onPrimaryAction={action('inner')}>
              Provider alert description
            </AlertDialog>
          </DialogTrigger>
          <Button onPress={close}>Close provider outer</Button>
        </Content>
      </>}</Dialog>
    </DialogTrigger>
  </Provider>;
}

function Fixture() {
  if (scenario === 'modal-provider') return <ModalProviderFixture />;
  const [open, setOpen] = React.useState(false);
  const [nested, setNested] = React.useState(false);
  const [origin, setOrigin] = React.useState('present');
  window.overlaySetOrigin = setOrigin;
  if (scenario === 'exit-paint') window.overlaySetOpen = value => flushSync(() => setOpen(value));
  const set = (name, setter) => value => {
    trace.push([name, value]);
    setter(value);
  };
  const body = <Content><div style={{width: 120, height: 36}} /></Content>;
  const title = <Heading slot="title">Overlay</Heading>;
  const trigger = <Button id="origin" UNSAFE_style={horizontal ? {width: 70} : undefined} isDisabled={origin === 'disabled'}>Open</Button>;
  const visibleTrigger = origin === 'removed' ? <span /> : trigger;
  const actions = close => <ButtonGroup><Button id="first" variant="secondary" onPress={close}>Done</Button><Button id="last" variant="accent" onPress={close}>Continue</Button></ButtonGroup>;
  if (scenario === 'tooltip-handover') {
    return <Provider locale="en-US" colorScheme="light" background="base">
      <button id="before" style={{position: 'absolute', left: 12, top: 12}}>Before</button>
      {['a', 'b'].map((id, index) => <div key={id} style={{position: 'absolute', left: 40 + 80 * index, top: 100}}>
        <TooltipTrigger delay={360} closeDelay={160} onOpenChange={value => trace.push([id, value])}>
          <Button id={id}>{id.toUpperCase()}</Button>
          <Tooltip>{id.toUpperCase()} tip</Tooltip>
        </TooltipTrigger>
      </div>)}
    </Provider>;
  }
  let subject;
  if (scenario === 'tooltip') {
    subject = <TooltipTrigger placement={placement} shouldFlip={!params.has('noFlip')} onOpenChange={value => trace.push(['open', value])}>
      {trigger}<Tooltip id="surface">Overlay tip</Tooltip>
    </TooltipTrigger>;
  } else if (scenario === 'help') {
    subject = <ContextualHelp variant={variant} placement={placement} onOpenChange={set('open', setOpen)} isOpen={open}>
      {title}{body}
    </ContextualHelp>;
  } else if (scenario === 'container') {
    subject = <>
      <Button id="origin" onPress={() => setOpen(true)}>Open</Button>
      <DialogContainer onDismiss={() => {trace.push(['dismissed']); setOpen(false);}}>
        {open && <CustomDialog aria-label="Overlay">{body}</CustomDialog>}
      </DialogContainer>
    </>;
  } else {
    const surface = scenario === 'exit-paint'
      ? <Popover id="surface" size="S" placement="bottom"><div id="exit-marker" style={{width: 120, height: 36, background: '#ff0000'}} /></Popover>
      : scenario === 'popover'
      ? <Popover id="surface" size="S" placement={placement} hideArrow={params.has('noArrow')}
          offset={params.has('alignShadow') && params.has('noArrow') ? 16 : undefined}
          shouldFlip={!params.has('noFlip')}><div style={{width: 120, height: horizontal ? 52 : 36}} /></Popover>
      : scenario === 'help-popover'
      ? <ContextualHelpPopover id="surface" placement={placement ?? 'bottom start'}>{title}{body}</ContextualHelpPopover>
      : scenario === 'custom'
      ? <CustomDialog aria-label="Overlay" padding={params.has('unpadded') ? 'none' : 'default'}>{body}</CustomDialog>
      : scenario === 'alert'
      ? <AlertDialog title="Overlay" variant={variant} primaryActionLabel="Continue" secondaryActionLabel="More" cancelLabel="Cancel" autoFocusButton="primary"
          onPrimaryAction={() => trace.push(['action', 'primary'])} onSecondaryAction={() => trace.push(['action', 'secondary'])} onCancel={() => trace.push(['action', 'cancel'])}>Review the change.</AlertDialog>
      : scenario === 'fullscreen'
      ? <FullscreenDialog variant={variant}>{close => <>{title}{body}{actions(close)}</>}</FullscreenDialog>
      : <Dialog isDismissible={params.has('dismissible')} isKeyboardDismissDisabled={params.has('blockEscape')}>{close => <>
        {title}{body}{scenario === 'nested' ? <Content>
          <DialogTrigger isOpen={nested} onOpenChange={set('nested', setNested)}>
            <ActionButton id="nested-origin">Nested</ActionButton>
            <Dialog><Heading slot="title">Nested</Heading>{body}</Dialog>
          </DialogTrigger>
        </Content> : actions(close)}
      </>}</Dialog>;
    subject = <DialogTrigger isOpen={open} onOpenChange={set('open', setOpen)}>
      {visibleTrigger}{surface}
    </DialogTrigger>;
  }
  const left = Number(params.get('x') ?? 282);
  const top = Number(params.get('y') ?? 196);
  const theme = params.get('theme') ?? 'light';
  const background = params.has('arrowCompare') ? '#808080' : params.has('alignShadow')
    ? theme === 'dark' ? '#111111' : '#ffffff' : undefined;
  return <Provider locale={params.has('rtl') ? 'ar' : 'en-US'} colorScheme={theme} background="base">
    <div style={{width: '100vw', height: '100vh', position: 'relative', background}}>
      <button id="before" style={{position: 'absolute', left: 12, top: 12}} onClick={() => trace.push(['background'])}>Before</button>
      <div id="anchor" style={{position: 'absolute', left, top, direction: params.has('rtl') ? 'rtl' : 'ltr'}}>
        {subject}
      </div>
    </div>
  </Provider>;
}

createRoot(document.getElementById('app')).render(scenario === 'exit-lifecycle' ? <ExitLifecycleFixture />
  : scenario === 'motion-preference' ? <MotionPreferenceFixture /> : <Fixture />);
