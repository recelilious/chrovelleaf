// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import {createRoot} from 'react-dom/client';
import {
  Button, Content, CustomDialog, Dialog, DialogContainer, DialogTrigger,
  Heading, Provider, Tooltip, TooltipTrigger, useDialogContainer
} from '@react-spectrum/s2';
import '@react-spectrum/s2/page.css';

const part = new URLSearchParams(location.search).get('part');
const events = [];

function Done() {
  const container = useDialogContainer();
  return <Button id="done" autoFocus onPress={() => container.dismiss()}>Done</Button>;
}

function Fixture() {
  const [open, setOpen] = React.useState(false);
  const [tooltipOpen, setTooltipOpen] = React.useState(false);
  const toggle = setter => value => {
    events.push(value ? 'open' : 'close');
    setter(value);
  };
  window.removeOverlayChild = () => setOpen(false);
  window.readOverlayOwner = () => ({open: part === 'tooltip-trigger' ? tooltipOpen : open, events});

  let subject;
  switch (part) {
    case 'dialog-container':
      subject = <>
        <Button id="origin" onPress={() => setOpen(true)}>Open</Button>
        <DialogContainer onDismiss={() => { events.push('dismiss'); setOpen(false); }}>
          {open && <CustomDialog aria-label="Overlay"><Done /></CustomDialog>}
        </DialogContainer>
      </>;
      break;
    case 'dialog-trigger':
      subject = <DialogTrigger isOpen={open} onOpenChange={toggle(setOpen)}>
        <Button id="origin">Open</Button>
        <Dialog>
          <Heading slot="title">Overlay</Heading>
          <Content><div style={{width: 120, height: 36}} /></Content>
        </Dialog>
      </DialogTrigger>;
      break;
    case 'tooltip-trigger':
      subject = <TooltipTrigger isOpen={tooltipOpen} onOpenChange={toggle(setTooltipOpen)}>
        <Button id="origin">Explain</Button>
        <Tooltip>Overlay tip</Tooltip>
      </TooltipTrigger>;
      break;
    default:
      throw new Error('Unknown overlay part ' + part);
  }
  return <Provider locale="en-US" colorScheme="light" background="base">
    <div style={{width: '100vw', height: '100vh', position: 'relative'}}>
      <div style={{position: 'absolute', left: 24, top: 24}}><Button id="before">Before</Button></div>
      <div style={{position: 'absolute', left: 275, top: 180}}>{subject}</div>
      <div style={{position: 'absolute', left: 530, top: 24}}><Button id="after">After</Button></div>
    </div>
  </Provider>;
}

createRoot(document.getElementById('app')).render(<Fixture />);
