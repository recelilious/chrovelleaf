import React from 'react';
import {createRoot} from 'react-dom/client';
import {
  ActionButton, ActionMenu, ComboBox, ComboBoxItem, ComboBoxSection, ContextualHelpPopover,
  Content, Header, Heading, Menu, MenuItem, MenuSection, MenuTrigger, Picker, PickerItem,
  PickerSection, Provider, SearchField, SubmenuTrigger, UnavailableMenuItemTrigger,
} from '@react-spectrum/s2';
import {Autocomplete, useFilter} from '@react-spectrum/s2/Autocomplete';
import {AsyncMenuFixture} from './menu-async-fixture.jsx';
import {CommandMenuLoadingFixture} from './command-menu-loading-fixture.jsx';
import {PickerAsyncFixture} from './picker-async-fixture.jsx';
import {CoarseMenuFixture} from './menu-coarse-fixture.jsx';
import {IntrinsicMenuFixture} from './menu-intrinsic-fixture.jsx';
import '@react-spectrum/s2/page.css';

const trace = window.menuTrace = [];
const action = key => {
  trace.push(['action', key]);
  window.menuMotionAction?.(key);
};

function Commands({children}) {
  return <Menu onAction={action} UNSAFE_style={{width: 180}}>{children}</Menu>;
}

function MenuExample() {
  return <MenuTrigger onOpenChange={open => trace.push(['menu', open])}>
    <ActionButton>Actions</ActionButton>
    <Commands>
      <MenuItem id="edit">Edit</MenuItem>
      <MenuItem id="archive" isDisabled>Archive</MenuItem>
      <SubmenuTrigger>
        <MenuItem id="more">Move to</MenuItem>
        <Commands>
          <SubmenuTrigger><MenuItem id="folder">Folder</MenuItem><Commands><MenuItem id="local">Local</MenuItem></Commands></SubmenuTrigger>
          <MenuItem id="cloud">Cloud</MenuItem>
        </Commands>
      </SubmenuTrigger>
      <UnavailableMenuItemTrigger isUnavailable>
        <MenuItem id="export">Export</MenuItem>
        <ContextualHelpPopover><Heading>Export</Heading><Content>Save the file before exporting.</Content></ContextualHelpPopover>
      </UnavailableMenuItemTrigger>
      <MenuSection><Header>Tools</Header><MenuItem id="rename">Rename</MenuItem></MenuSection>
    </Commands>
  </MenuTrigger>;
}

function SubmenuEndpoint() {
  return <MenuTrigger>
    <ActionButton>Document actions</ActionButton>
    <Commands>
      <MenuItem id="edit">Edit document</MenuItem>
      <MenuItem id="archive" isDisabled>Archive document</MenuItem>
      <SubmenuTrigger>
        <MenuItem id="move">Move document</MenuItem>
        <Commands><MenuItem id="folder">Move to folder</MenuItem></Commands>
      </SubmenuTrigger>
      <SubmenuTrigger>
        <MenuItem id="copy">Copy document</MenuItem>
        <Commands><MenuItem id="clipboard">Copy to clipboard</MenuItem></Commands>
      </SubmenuTrigger>
    </Commands>
  </MenuTrigger>;
}

function TrajectoryMenu() {
  return <MenuTrigger>
    <ActionButton id="trajectory-trigger">Trajectory</ActionButton>
    <Commands>
      <SubmenuTrigger>
        <MenuItem id="travel">Travel</MenuItem>
        <Commands>
          {['Entry', 'Second', 'Third', 'Target', 'Last'].map(label =>
            <MenuItem key={label} id={label.toLowerCase()}>{label}</MenuItem>)}
        </Commands>
      </SubmenuTrigger>
      <MenuItem id="adjacent">Adjacent</MenuItem>
      <SubmenuTrigger>
        <MenuItem id="alternate">Alternate</MenuItem>
        <Commands><MenuItem id="alternate-leaf">Alternate leaf</MenuItem></Commands>
      </SubmenuTrigger>
      <SubmenuTrigger>
        <MenuItem id="off" isDisabled>Disabled branch</MenuItem>
        <Commands><MenuItem id="off-leaf">Disabled leaf</MenuItem></Commands>
      </SubmenuTrigger>
      <MenuItem id="after">After</MenuItem>
    </Commands>
  </MenuTrigger>;
}

function Materials({Section, Item, prefix}) {
  return [
    ...(prefix ? [<Item key="first" id="first">First</Item>] : []),
    <Section key="stone"><Header>Stone</Header><Item id="granite">Granite</Item><Item id="marble" isDisabled>Marble</Item></Section>,
    <Section key="wood"><Header>Wood</Header><Item id="maple">Maple</Item><Item id="oak">Oak</Item></Section>,
  ];
}

function PickerExample({direction, menuWidth, prefix}) {
  return <Picker label="Material" direction={direction} menuWidth={menuWidth}
    onSelectionChange={key => trace.push(['picker', key])} UNSAFE_style={{width: 192}}>
    {Materials({Section: PickerSection, Item: PickerItem, prefix})}
  </Picker>;
}

function ComboExample({direction, menuWidth, prefix}) {
  return <ComboBox label="Search materials" direction={direction} menuWidth={menuWidth}
    onSelectionChange={key => trace.push(['combo', key])}
    onInputChange={query => trace.push(['edit', query])} UNSAFE_style={{width: 192}}>
    {Materials({Section: ComboBoxSection, Item: ComboBoxItem, prefix})}
  </ComboBox>;
}

function SearchExample() {
  const {contains} = useFilter({sensitivity: 'base'});
  return <Autocomplete filter={contains}>
    <SearchField label="Autocomplete" />
    <Menu aria-label="Suggestions" onAction={action}>
      <MenuItem id="granite">Granite</MenuItem><MenuItem id="maple">Maple</MenuItem><MenuItem id="oak">Oak</MenuItem>
    </Menu>
  </Autocomplete>;
}

function Anchor({x, y, children}) {
  return <div style={{position: 'absolute', left: x, top: y}}>{children}</div>;
}

const params = new URLSearchParams(location.search);
const review = params.has('review');
const geometry = params.get('geometry');

function LargeOptions() {
  const count = Number(params.get('virtual-rows'));
  const [variant, setVariant] = React.useState('initial');
  React.useEffect(() => {
    if (!params.has('provider-focus')) return;
    window.setVirtualRows = setVariant;
    return () => { delete window.setVirtualRows; };
  }, []);
  const groups = React.useMemo(() => Array.from({length: count / 64}, (_, group) => {
    const first = group * 64;
    return <ComboBoxSection key={first}><Header>Section {first}</Header>
      {Array.from({length: 64}, (_, offset) => {
        const index = first + offset;
        const last = index === count - 1;
        const label = last ? ({initial: 'Special result', rename: 'Renamed result', replace: 'Replacement result'})[variant]
          : `Result ${index}`;
        const key = last && variant === 'replace' ? 'replacement' : `row-${index}`;
        return <ComboBoxItem key={last && variant === 'replace' ? key : index} id={key} textValue={label} isDisabled={offset === 0}>{label}</ComboBoxItem>;
      })}
    </ComboBoxSection>;
  }), [count, variant]);
  return <ComboBox label="Large options" onSelectionChange={key => trace.push(['large-choice', key])}>{groups}</ComboBox>;
}

function LocalizedOption() {
  const {contains} = useFilter({sensitivity: 'base'});
  const [query, setQuery] = React.useState('');
  const mode = params.get('option-kind');
  const label = params.get('option-label');
  const custom = params.has('option-custom') ? (_, input) => input === '' || input === 'match' : undefined;
  if (mode === 'combo') {
    const choose = key => trace.push(['choice', key]);
    if (custom) return <ComboBox label="Localized option" onInputChange={setQuery} onSelectionChange={choose}
      items={custom(label, query) ? [{id: 'candidate', label}] : []}>
      {item => <ComboBoxItem id={item.id}>{item.label}</ComboBoxItem>}
    </ComboBox>;
    return <ComboBox label="Localized option" onSelectionChange={choose}>
      <ComboBoxItem id="candidate">{label}</ComboBoxItem>
    </ComboBox>;
  }
  return <Autocomplete filter={mode === 'unfiltered' ? undefined : custom ?? contains}>
    <SearchField label="Localized option" />
    <Menu aria-label="Localized results" onAction={action}>
      <MenuItem id="candidate">{label}</MenuItem>
    </Menu>
  </Autocomplete>;
}

function NestedMenus({reader = false}) {
  function Panel({level, peer = false}) {
    const disabled = peer ? 'reader-disabled-peer' : `disabled-${level}`;
    const branch = `branch-${level + 1}`;
    const leaf = peer ? 'reader-peer-leaf' : 'deep-leaf';
    return <Menu onAction={action} UNSAFE_style={{width: 104}}>
      <MenuItem id={disabled} data-reader-key={disabled} isDisabled>Off</MenuItem>
      {level < 5 ? <SubmenuTrigger>
        <MenuItem id={branch} data-reader-key={branch}>{String.fromCharCode(65 + level)}</MenuItem>
        <Panel level={level + 1} />
      </SubmenuTrigger> : <MenuItem id={leaf} data-reader-key={leaf}>Done</MenuItem>}
      {reader && level === 4 && <SubmenuTrigger>
        <MenuItem id="reader-peer" data-reader-key="reader-peer">F</MenuItem>
        <Panel level={5} peer />
      </SubmenuTrigger>}
    </Menu>;
  }
  if (reader) document.title = 'Deep Menu Browser Fixture';
  return <Anchor x={params.has('rtl') ? 512 : 24} y={24}>
    <MenuTrigger onOpenChange={reader ? open => trace.push(['open', open]) : undefined}>
      <ActionButton data-reader-key="trigger" UNSAFE_style={{width: 104}}>Nested</ActionButton>
      <Panel level={0} />
    </MenuTrigger>
  </Anchor>;
}

function TriggerModes() {
  return [
    ['contextMenu', 'Point', 96, 56, false],
    ['longPress', 'Hold', 256, 56, false],
    ['contextMenu', 'Disabled point', 96, 160, true],
    ['longPress', 'Disabled hold', 256, 160, true],
    ['press', 'Disabled press', 416, 160, true],
    ['contextMenu', 'Edge', 498, 420, false],
  ].map(([trigger, label, x, y, disabled]) =>
    <Anchor key={label} x={x} y={y}>
      <MenuTrigger trigger={trigger} onOpenChange={open => trace.push([label, open])}>
        <ActionButton isDisabled={disabled} UNSAFE_style={{width: 128}}>{label}</ActionButton>
        <Menu aria-label={label} onAction={action} UNSAFE_style={{width: 160}}>
          <MenuItem id="disabled" isDisabled>Disabled</MenuItem>
          <MenuItem id="first">First</MenuItem>
          <MenuItem id="last">Last</MenuItem>
        </Menu>
      </MenuTrigger>
    </Anchor>);
}

function ReopenFocusMenu() {
  const mode = params.get('reopen-focus');
  const trigger = {press: 'press', context: 'contextMenu', 'long-press': 'longPress'}[mode];
  window.reopenFocusOpen = false;
  return <>
    <Anchor x={48} y={48}><ActionButton id="before">Before</ActionButton></Anchor>
    <Anchor x={174} y={48}>
      <MenuTrigger trigger={trigger} onOpenChange={open => {
        window.reopenFocusOpen = open;
        trace.push(['open', open]);
      }}>
        <ActionButton id="reopen-trigger" UNSAFE_style={{width: 120}}>Commands</ActionButton>
        <Menu onAction={key => {
          action(key);
          if (params.get('host-focus') === 'action') document.getElementById('after').focus();
        }} UNSAFE_style={{width: 180}}>
          <MenuItem id="alpha">Alpha</MenuItem>
          <MenuItem id="blocked" isDisabled>Blocked</MenuItem>
          <MenuItem id="bravo">Bravo</MenuItem>
          <MenuItem id="charlie">Charlie</MenuItem>
        </Menu>
      </MenuTrigger>
    </Anchor>
    <Anchor x={326} y={48}><ActionButton id="after">After</ActionButton></Anchor>
  </>;
}

function TabCycleMenu() {
  const mode = params.get('tab-cycle');
  const shape = params.get('shape');
  const deep = shape === 'deep-drag';
  const trigger = {press: 'press', context: 'contextMenu', 'long-press': 'longPress', keyboard: 'press'}[mode];
  window.tabCycleOpen = false;
  return <>
    <Anchor x={deep ? 8 : 48} y={deep ? 4 : 48}><ActionButton id="before">Before</ActionButton></Anchor>
    <Anchor x={deep ? Number(params.get('trigger-x')) : 174} y={48}>
      <MenuTrigger trigger={trigger} onOpenChange={open => {
        window.tabCycleOpen = open;
        if (params.has('escape-focus')) {
          trace.push(['open', open]);
          if (!open && params.get('escape-focus') === 'host-callback') {
            document.getElementById('after').focus();
            window.escapeCallbackFocus = window.escapeProbe.read().focus;
          }
        }
      }}>
        <ActionButton id="tab-trigger" UNSAFE_style={{width: 120}}>Commands</ActionButton>
        <Menu aria-label="Commands" onAction={action} UNSAFE_style={{width: 180}}>
          {shape !== 'empty' && <MenuItem id="alpha" isDisabled={shape === 'disabled'}>Alpha</MenuItem>}
          {shape !== 'empty' && <MenuItem id="blocked" isDisabled>Blocked</MenuItem>}
          {['nested', 'child-release', 'deep-drag'].includes(shape) ? <SubmenuTrigger>
            <MenuItem id="branch">Branch</MenuItem>
            <Menu aria-label="Branch" onAction={action} UNSAFE_style={{width: 180}}>
              <MenuItem id="child-first">Child first</MenuItem>
              {deep && <SubmenuTrigger>
                <MenuItem id="inner">Inner</MenuItem>
                <Menu aria-label="Inner" onAction={action} UNSAFE_style={{width: 180}}>
                  <MenuItem id="grand-first">Grand first</MenuItem>
                  <MenuItem id="grand-disabled" isDisabled>Grand disabled</MenuItem>
                  <MenuItem id="grand-last">Grand last</MenuItem>
                </Menu>
              </SubmenuTrigger>}
              {shape === 'child-release' && <MenuItem id="child-disabled" isDisabled>Child disabled</MenuItem>}
              <MenuItem id="child-last">Child last</MenuItem>
            </Menu>
          </SubmenuTrigger> : shape !== 'empty' && <MenuItem id="bravo" isDisabled={shape === 'disabled'}>Bravo</MenuItem>}
          {shape !== 'empty' && <MenuItem id="charlie" isDisabled={shape === 'disabled'}>Charlie</MenuItem>}
        </Menu>
      </MenuTrigger>
    </Anchor>
    <Anchor x={deep ? 540 : 326} y={deep ? 382 : 48}><ActionButton id="after">After</ActionButton></Anchor>
  </>;
}

function Geometry() {
  const y = geometry === 'top' ? 16 : 378;
  return <>
    <Anchor x={96} y={y}><PickerExample direction={geometry} menuWidth={232} prefix /></Anchor>
    <Anchor x={360} y={y}><ComboExample direction={geometry} menuWidth={232} prefix /></Anchor>
  </>;
}

function Review() {
  return <>
    <Anchor x={32} y={32}><MenuTrigger>
      <ActionButton>Review menu</ActionButton>
      <Menu onAction={action}>
        <MenuItem id="apple">Apple</MenuItem><MenuItem id="apricot">Apricot</MenuItem>
        <MenuItem id="save-as">Save as</MenuItem><MenuItem id="save-all">Save all</MenuItem>
      </Menu>
    </MenuTrigger></Anchor>
    <Anchor x={423} y={16}><div id="review-field">
      <ComboBox label="Review combo" UNSAFE_style={{width: 192}} onSelectionChange={key => trace.push(['review-combo', key])}>
        <ComboBoxItem id="fruit-apple">Apple</ComboBoxItem><ComboBoxItem id="fruit-apricot">Apricot</ComboBoxItem>
      </ComboBox>
    </div></Anchor>
    <Anchor x={423} y={160}><ActionButton>Next control</ActionButton></Anchor>
  </>;
}

function LayoutExamples() {
  const y = params.has('bottom') ? 324 : 24;
  const picker = <Picker aria-label="Material" UNSAFE_style={{width: 192}}
    onSelectionChange={key => trace.push(['picker', key])}>
    <PickerItem id="birch">Birch</PickerItem>
    <PickerItem id="elm" isDisabled>Elm</PickerItem>
    <PickerItem id="maple">Maple</PickerItem>
  </Picker>;
  const combo = <ComboBox aria-label="Search materials" UNSAFE_style={{width: 192}}
    onSelectionChange={key => trace.push(['combo', key])}>
    <ComboBoxItem id="birch">Birch</ComboBoxItem>
    <ComboBoxItem id="elm" isDisabled>Elm</ComboBoxItem>
    <ComboBoxItem id="maple">Maple</ComboBoxItem>
  </ComboBox>;
  return <>
    <Anchor x={560} y={12}><ActionButton>Outside</ActionButton></Anchor>
    {params.has('fixed')
      ? <><Anchor x={56} y={y}>{picker}</Anchor><Anchor x={264} y={y}>{combo}</Anchor></>
      : <div style={{boxSizing: 'border-box', height: 390, overflow: 'clip',
        paddingInlineStart: 32, paddingBlockStart: y, display: 'flex', flexDirection: 'column', gap: 8}}>
        <div style={{display: 'flex', gap: 16, alignItems: 'start'}}>
          <div style={{width: 8, height: 32}} />
          {picker}{combo}
        </div>
        <ActionButton UNSAFE_style={{alignSelf: 'start'}}>Following</ActionButton>
      </div>}
  </>;
}

createRoot(document.getElementById('app')).render(
  params.has('intrinsic-menu') ? <Provider locale="en-US" colorScheme="light"
    UNSAFE_style={params.has('arial') ? {'--s2-font-family-sans':'Arial'} : undefined}>
    <IntrinsicMenuFixture control={params.get('control')} label={params.get('label')} size={params.get('size')} edge={params.get('edge')} rtl={params.has('rtl')}
      fixed={params.has('fixed')} neighbour={params.get('neighbour')} trace={trace} />
  </Provider> : params.has('coarse-menu') ? <Provider locale="en-US" colorScheme="light">
    <CoarseMenuFixture edge={params.get('edge')} rtl={params.has('rtl')} control={params.get('control')} trace={trace} />
  </Provider> :
  <Provider locale={params.get('option-locale') ?? (params.has('rtl') ? 'ar' : 'en-US')} background="base"
    UNSAFE_style={{width: 640, height: params.has('layout') ? 390 : 470, fontFamily: 'Arial'}}>
    {params.has('tab-cycle') ? <TabCycleMenu /> :
      params.has('reopen-focus') ? <ReopenFocusMenu /> :
      params.has('trajectory') ? <Anchor x={Number(params.get('trajectory'))} y={44}><TrajectoryMenu /></Anchor> :
      params.has('submenu-endpoint') ? <Anchor x={14} y={40}><SubmenuEndpoint /></Anchor> :
      params.has('virtual-rows') ? <Anchor x={24} y={24}><LargeOptions /></Anchor> :
      params.has('command-loading') ? <Anchor x={24} y={24}><CommandMenuLoadingFixture standalone={params.get('command-loading') === 'standalone'} scroll={params.has('scroll')} size={params.get('command-size') ?? 'M'} raw={params.has('command-raw')} /></Anchor> :
      params.has('picker-paging') ? <Anchor x={24} y={24}><PickerAsyncFixture raw={params.get('picker-paging') === 'raw'} /></Anchor> :
      params.has('async-kind') ? <Anchor x={24} y={24}>
      <div id="async-parent"><div id="async-control">
        <AsyncMenuFixture inline={params.get('async-kind') === 'autocomplete'} />
      </div></div>
    </Anchor> : params.has('option-kind') ? <Anchor x={24} y={24}><LocalizedOption /></Anchor> :
      params.has('layout') ? <LayoutExamples /> : params.has('nested') ? <NestedMenus reader={params.has('depth-reader')} /> :
      params.has('triggers') ? <TriggerModes /> : geometry ? <Geometry /> : review ? <Review /> : <>
      <Anchor x={32} y={32}><MenuExample /></Anchor>
      <Anchor x={148} y={32}><ActionMenu onAction={action}><MenuItem id="edit">Edit</MenuItem></ActionMenu></Anchor>
      <Anchor x={215} y={16}><PickerExample /></Anchor>
      <Anchor x={423} y={16}><ComboExample /></Anchor>
      <Anchor x={215} y={90}><SearchExample /></Anchor>
    </>}
  </Provider>
);
