// SPDX-License-Identifier: Apache-2.0
import React, {useRef, useState} from 'react';
import {
  Accordion, AccordionItem, AccordionItemHeader, AccordionItemPanel, AccordionItemTitle
} from '@react-spectrum/s2/Accordion';
import {AlertDialog} from '@react-spectrum/s2/AlertDialog';
import {Breadcrumb, Breadcrumbs} from '@react-spectrum/s2/Breadcrumbs';
import {Button} from '@react-spectrum/s2/Button';
import {
  AssetCard, Card, CardPreview, CollectionCardPreview, Content, ProductCard, Text, UserCard
} from '@react-spectrum/s2/Card';
import {CardView} from '@react-spectrum/s2/CardView';
import {ContextualHelp, ContextualHelpPopover} from '@react-spectrum/s2/ContextualHelp';
import {CustomDialog} from '@react-spectrum/s2/CustomDialog';
import {
  ButtonGroup, Dialog, DialogContainer, DialogTrigger, Heading, useDialogContainer
} from '@react-spectrum/s2/Dialog';
import {Disclosure, DisclosureHeader, DisclosurePanel, DisclosureTitle} from '@react-spectrum/s2/Disclosure';
import {FullscreenDialog} from '@react-spectrum/s2/FullscreenDialog';
import {InlineAlert} from '@react-spectrum/s2/InlineAlert';
import {Popover} from '@react-spectrum/s2/Popover';
import {Provider} from '@react-spectrum/s2/Provider';
import {SelectBox, SelectBoxGroup} from '@react-spectrum/s2/SelectBoxGroup';
import {
  SideNav, SideNavHeader, SideNavItem, SideNavItemContent, SideNavItemLink, SideNavSection
} from '@react-spectrum/s2/SideNav';
import {SideNavPanel} from '@react-spectrum/s2/SideNavPanel';
import {Tab, TabList, TabPanel, Tabs} from '@react-spectrum/s2/Tabs';
import {Tag, TagGroup} from '@react-spectrum/s2/TagGroup';
import {ToastContainer, ToastQueue} from '@react-spectrum/s2/Toast';
import {Tooltip, TooltipTrigger} from '@react-spectrum/s2/Tooltip';

const column = {width: 'min(100%, 22rem)'};
const stack = {...column, display: 'grid', justifyItems: 'start', gap: 12};

// Spectrum 2 1.8.2 sources under reference/node_modules/@react-spectrum/s2/src.
// Tabs.tsx, Accordion.tsx and Disclosure.tsx. Activate a tab or toggle a header by pointer or keyboard.
function TabsDemo() {
  return <div style={column}>
    <Tabs aria-label="Project views" defaultSelectedKey="summary">
      <TabList>
        <Tab id="summary">Summary</Tab>
        <Tab id="activity">Activity</Tab>
        <Tab id="files">Files</Tab>
      </TabList>
      <TabPanel id="summary"><p>The project is ready for review.</p></TabPanel>
      <TabPanel id="activity"><p>Alex updated the draft this morning.</p></TabPanel>
      <TabPanel id="files"><p>Three files are attached to the project.</p></TabPanel>
    </Tabs>
  </div>;
}

function AccordionDemo() {
  return <div style={column}>
    <Accordion defaultExpandedKeys={['delivery']}>
      <AccordionItem id="delivery">
        <AccordionItemHeader><AccordionItemTitle>Delivery</AccordionItemTitle></AccordionItemHeader>
        <AccordionItemPanel>Standard delivery takes three to five days.</AccordionItemPanel>
      </AccordionItem>
      <AccordionItem id="returns">
        <AccordionItemHeader><AccordionItemTitle>Returns</AccordionItemTitle></AccordionItemHeader>
        <AccordionItemPanel>Send items back within 30 days.</AccordionItemPanel>
      </AccordionItem>
      <AccordionItem id="billing">
        <AccordionItemHeader><AccordionItemTitle>Billing</AccordionItemTitle></AccordionItemHeader>
        <AccordionItemPanel>Your receipt is sent when the order ships.</AccordionItemPanel>
      </AccordionItem>
    </Accordion>
  </div>;
}

function DisclosureDemo() {
  return <div style={column}>
    <Disclosure>
      <DisclosureHeader><DisclosureTitle>File details</DisclosureTitle></DisclosureHeader>
      <DisclosurePanel>
        <p>Draft brief · 24 KB · Edited today</p>
      </DisclosurePanel>
    </Disclosure>
  </div>;
}

// Breadcrumbs.tsx, SideNav.tsx, SideNavPanel.tsx and TagGroup.tsx.
// Select an ancestor, expand the navigation tree or remove a tag with its close button.
const folders = ['Workspace', 'Projects', 'Launch brief'];

function BreadcrumbsDemo() {
  const [depth, setDepth] = useState(folders.length);
  return <div style={stack}>
    <Breadcrumbs aria-label="Folder path" onAction={key => setDepth(Number(key) + 1)}
      UNSAFE_style={{maxWidth: '100%'}}>
      {folders.slice(0, depth).map((name, index) => <Breadcrumb key={name} id={String(index)}>{name}</Breadcrumb>)}
    </Breadcrumbs>
    <p role="status" style={{margin: 0}}>Viewing {folders[depth - 1]}</p>
    <Button variant="secondary" onPress={() => setDepth(folders.length)} isDisabled={depth === folders.length}>
      Open launch brief
    </Button>
  </div>;
}

const destinations = {'#home': 'Home', '#briefs': 'Briefs', '#settings': 'Settings'};

function SideNavDemo() {
  const [route, setRoute] = useState('#home');
  return <Provider router={{navigate: setRoute}}>
    <SideNavPanel aria-label="Navigation panel" UNSAFE_style={{height: 225, minWidth: '3rem'}}>
      <SideNav aria-label="Workspace" selectedRoute={route} defaultExpandedKeys={['projects']}>
        <SideNavSection id="workspace">
          <SideNavHeader>Workspace</SideNavHeader>
          <SideNavItem id="home" href="#home" textValue="Home">
            <SideNavItemContent><SideNavItemLink><Text>Home</Text></SideNavItemLink></SideNavItemContent>
          </SideNavItem>
          <SideNavItem id="projects" textValue="Projects" hasChildItems>
            <SideNavItemContent><Text>Projects</Text></SideNavItemContent>
            <SideNavItem id="briefs" href="#briefs" textValue="Briefs">
              <SideNavItemContent><SideNavItemLink><Text>Briefs</Text></SideNavItemLink></SideNavItemContent>
            </SideNavItem>
          </SideNavItem>
          <SideNavItem id="settings" href="#settings" textValue="Settings">
            <SideNavItemContent><SideNavItemLink><Text>Settings</Text></SideNavItemLink></SideNavItemContent>
          </SideNavItem>
        </SideNavSection>
      </SideNav>
    </SideNavPanel>
    <p role="status" style={{marginBlockEnd: 0}}>Viewing {destinations[route]}</p>
  </Provider>;
}

const labels = ['Draft', 'Design', 'Review'];

function TagGroupDemo() {
  const [tags, setTags] = useState(labels);
  return <div style={stack}>
    <TagGroup aria-label="Project labels" selectionMode="multiple"
      onRemove={keys => setTags(current => current.filter(tag => !keys.has(tag)))}>
      {tags.map(tag => <Tag key={tag} id={tag}>{tag}</Tag>)}
    </TagGroup>
    <Button variant="secondary" onPress={() => setTags(labels)} isDisabled={tags.length === labels.length}>
      Restore labels
    </Button>
  </div>;
}

// Dialog.tsx, AlertDialog.tsx, CustomDialog.tsx, DialogContainer.tsx, DialogTrigger.tsx,
// FullscreenDialog.tsx, Popover.tsx, ContextualHelp.tsx and Tooltip.tsx.
// Open each overlay, dismiss by action or Escape, and check focus on the trigger.
function DialogDemo() {
  return <DialogTrigger>
    <Button>Review changes</Button>
    <Dialog size="S">
      {({close}) => <>
        <Heading slot="title">Ready to review</Heading>
        <Content>The latest changes are ready for your team.</Content>
        <ButtonGroup><Button variant="accent" onPress={close}>Done</Button></ButtonGroup>
      </>}
    </Dialog>
  </DialogTrigger>;
}

function AlertDialogDemo() {
  const [archived, setArchived] = useState(false);
  return <div style={stack}>
    <DialogTrigger>
      <Button variant={archived ? 'secondary' : 'negative'}>{archived ? 'Restore draft' : 'Archive draft'}</Button>
      <AlertDialog size="S" title={archived ? 'Restore this draft?' : 'Archive this draft?'}
        variant={archived ? 'confirmation' : 'destructive'} primaryActionLabel={archived ? 'Restore' : 'Archive'}
        cancelLabel="Cancel" autoFocusButton="cancel" onPrimaryAction={() => setArchived(current => !current)}>
        {archived ? 'The draft will return to your workspace.' : 'The draft will move to your archive.'}
      </AlertDialog>
    </DialogTrigger>
    <p role="status" style={{margin: 0}}>{archived ? 'Draft archived.' : 'Draft is active.'}</p>
  </div>;
}

function CloseCustomDialog() {
  const {dismiss} = useDialogContainer();
  return <Button variant="accent" onPress={dismiss}>Done</Button>;
}

function CustomDialogDemo() {
  const [open, setOpen] = useState(false);
  return <>
    <Button onPress={() => setOpen(true)}>Show storage details</Button>
    <DialogContainer onDismiss={() => setOpen(false)}>
      {open && <CustomDialog size="S" aria-label="Storage details">
        <p>Your project uses 36 MB of storage.</p>
        <CloseCustomDialog />
      </CustomDialog>}
    </DialogContainer>
  </>;
}

function FullscreenDialogDemo() {
  return <DialogTrigger>
    <Button>Open workspace preview</Button>
    <FullscreenDialog>
      {({close}) => <>
        <Heading slot="title">Workspace preview</Heading>
        <Content>The workspace is ready to share with your team.</Content>
        <ButtonGroup><Button variant="accent" onPress={close}>Close preview</Button></ButtonGroup>
      </>}
    </FullscreenDialog>
  </DialogTrigger>;
}

function PopoverDemo() {
  return <DialogTrigger>
    <Button>Show schedule</Button>
    <Popover placement="bottom">
      <div style={{padding: '0.75rem 1rem'}}>The next review is on Thursday.</div>
    </Popover>
  </DialogTrigger>;
}

function ContextualHelpDemo() {
  return <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
    <span>Project visibility</span>
    <ContextualHelp aria-label="Project visibility" variant="info">
      <Heading slot="title">Project visibility</Heading>
      <Content>Only workspace members can see this project.</Content>
    </ContextualHelp>
  </div>;
}

function ContextualHelpPopoverDemo() {
  return <DialogTrigger>
    <Button>About review deadlines</Button>
    <ContextualHelpPopover placement="bottom">
      <Heading slot="title">Review deadlines</Heading>
      <Content>Reviewers receive a reminder one day before the deadline.</Content>
    </ContextualHelpPopover>
  </DialogTrigger>;
}

function TooltipDemo() {
  return <TooltipTrigger placement="top">
    <Button variant="secondary">Hover or focus me</Button>
    <Tooltip>Use Tab to focus a button.</Tooltip>
  </TooltipTrigger>;
}

// InlineAlert.tsx and Toast.tsx. Save a draft to update its alert, or restore an archived item from its toast.
function InlineAlertDemo() {
  const [saved, setSaved] = useState(false);
  return <div style={stack}>
    <Button variant="accent" onPress={() => setSaved(current => !current)}>
      {saved ? 'Edit draft' : 'Save draft'}
    </Button>
    <InlineAlert variant={saved ? 'positive' : 'notice'} fillStyle="subtleFill">
      <Heading>{saved ? 'Draft saved' : 'Unsaved changes'}</Heading>
      <Content>{saved ? 'You can return to it any time.' : 'Save the draft before leaving this view.'}</Content>
    </InlineAlert>
  </div>;
}

function ToastDemo() {
  const [archived, setArchived] = useState(false);
  const closeToast = useRef(null);
  function archive() {
    setArchived(true);
    closeToast.current = ToastQueue.neutral('Draft archived', {
      actionLabel: 'Undo',
      onAction: () => setArchived(false),
      shouldCloseOnAction: true,
      onClose: () => { closeToast.current = null; }
    });
  }
  function restore() {
    closeToast.current?.();
    setArchived(false);
  }
  return <>
    <Button variant="secondary" onPress={archived ? restore : archive}>
      {archived ? 'Restore draft' : 'Archive draft'}
    </Button>
    <ToastContainer />
  </>;
}

const palettes = [
  ['Tide', 'linear-gradient(135deg, #176f78 20%, #2e8793 40%, #79c9bf 76%)'],
  ['Dusk', 'linear-gradient(25deg, #49378b 22%, #9959b0 48%, #efaa9b 80%)'],
  ['Dune', 'linear-gradient(160deg, #d9af5c 30%, #efc983 45%, #b96352 82%)']
];

// Card.tsx, CardView.tsx and SelectBoxGroup.tsx. Select a card or a box by pointer or keyboard.
function CardViewDemo() {
  return <div style={{width: 'min(100%, 32rem)'}}>
    <CardView aria-label="Color studies" size="S" selectionMode="multiple" selectionStyle="highlight"
      UNSAFE_style={{height: 240}}>
      {palettes.map(([name, background]) =>
        <Card key={name} id={name} aria-label={name} textValue={name}>
          <CardPreview><div aria-hidden="true" style={{height: 68, background}} /></CardPreview>
          <Content><Text slot="title">{name}</Text></Content>
        </Card>
      )}
    </CardView>
  </div>;
}

function AssetCardDemo() {
  return <div style={column}>
    <AssetCard size="S">
      <CardPreview><div aria-hidden="true" style={{height: 100, background: palettes[1][1]}} /></CardPreview>
      <Content><Text slot="title">Dusk palette</Text><Text slot="description">Color study · Draft</Text></Content>
    </AssetCard>
  </div>;
}

function CollectionCardPreviewDemo() {
  return <div style={column}>
    <Card size="S">
      <CollectionCardPreview>
        {palettes.map(([name, background]) => <div key={name} aria-hidden="true" style={{height: 60, background}} />)}
      </CollectionCardPreview>
      <Content><Text slot="title">Color studies</Text><Text slot="description">Three palettes</Text></Content>
    </Card>
  </div>;
}

function ProductCardDemo() {
  return <div style={column}>
    <ProductCard size="S">
      <CardPreview><div aria-hidden="true" style={{height: 68, background: palettes[0][1]}} /></CardPreview>
      <Content><Text slot="title">Palette Studio</Text><Text slot="description">Tools for exploring color</Text></Content>
    </ProductCard>
  </div>;
}

function UserCardDemo() {
  return <div style={column}>
    <UserCard size="S">
      <CardPreview><div aria-hidden="true" style={{height: 84, background: palettes[2][1]}} /></CardPreview>
      <Content><Text slot="title">Alex Chen</Text><Text slot="description">Project reviewer</Text></Content>
    </UserCard>
  </div>;
}

function SelectBoxDemo() {
  return <div style={column}>
    <SelectBoxGroup aria-label="Delivery frequency" defaultSelectedKeys={['weekly']}>
      <SelectBox id="weekly" textValue="Weekly">
        <Text slot="label">Weekly digest</Text>
        <Text slot="description">One email every Monday.</Text>
      </SelectBox>
      <SelectBox id="activity" textValue="On activity">
        <Text slot="label">On activity</Text>
        <Text slot="description">An email each time your project changes.</Text>
      </SelectBox>
    </SelectBoxGroup>
  </div>;
}

export default {
  Accordion: AccordionDemo,
  AccordionItem: AccordionDemo,
  AccordionItemHeader: AccordionDemo,
  AccordionItemPanel: AccordionDemo,
  AccordionItemTitle: AccordionDemo,
  Disclosure: DisclosureDemo,
  DisclosureHeader: DisclosureDemo,
  DisclosurePanel: DisclosureDemo,
  DisclosureTitle: DisclosureDemo,
  Tab: TabsDemo,
  TabList: TabsDemo,
  TabPanel: TabsDemo,
  Tabs: TabsDemo,
  Breadcrumb: BreadcrumbsDemo,
  Breadcrumbs: BreadcrumbsDemo,
  SideNav: SideNavDemo,
  SideNavHeader: SideNavDemo,
  SideNavItem: SideNavDemo,
  SideNavItemContent: SideNavDemo,
  SideNavItemLink: SideNavDemo,
  SideNavPanel: SideNavDemo,
  SideNavSection: SideNavDemo,
  Tag: TagGroupDemo,
  TagGroup: TagGroupDemo,
  AlertDialog: AlertDialogDemo,
  ContextualHelp: ContextualHelpDemo,
  ContextualHelpPopover: ContextualHelpPopoverDemo,
  CustomDialog: CustomDialogDemo,
  Dialog: DialogDemo,
  DialogContainer: CustomDialogDemo,
  DialogTrigger: DialogDemo,
  FullscreenDialog: FullscreenDialogDemo,
  Popover: PopoverDemo,
  Tooltip: TooltipDemo,
  TooltipTrigger: TooltipDemo,
  InlineAlert: InlineAlertDemo,
  ToastContainer: ToastDemo,
  AssetCard: AssetCardDemo,
  Card: CardViewDemo,
  CardPreview: CardViewDemo,
  CardView: CardViewDemo,
  CollectionCardPreview: CollectionCardPreviewDemo,
  ProductCard: ProductCardDemo,
  SelectBox: SelectBoxDemo,
  SelectBoxGroup: SelectBoxDemo,
  UserCard: UserCardDemo
};
