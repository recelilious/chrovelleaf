// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyTouchInput} from './compare-menu-coarse-popover.mjs';

const plan = JSON.parse(readFileSync(new URL('../examples/menus-consumer/src/menu-intrinsic-cases.json', import.meta.url)));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
const commands = [['open',true], ['action','pdf'], ['open',false]];
const near = (a,b,tolerance,label) => assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= tolerance,
  label + ': ' + a + ' vs ' + b);
const identity = ({width,density,control,label,size='M',fixed=false,live=false,edge='left'}) =>
  JSON.stringify([width,density,control,label,size,fixed,live,edge]);
const columnIdentity = ({width,density,rtl}) => JSON.stringify([width,density,rtl]);
const rootCap = ({width,density}) => Math.min(width-24, density === 'coarse' ? 400 : 320);
const rowHeight = (density, size='M') => ({S:24,M:32,L:40,XL:48})[size] * (density === 'coarse' ? 1.25 : 1);

function expectedCases(picker) {
  const cases = plan.widths.flatMap(width => plan.densities.flatMap(density =>
    plan.controls.flatMap(control => plan.labels.map(label => ({width,density,control,label})))));
  for (const density of plan.densities) {
    for (const control of plan.controls) cases.push({...plan.flip,density,control});
    for (const size of ['S','L','XL']) cases.push({width:820,density,control:'menu-trigger',label:plan.labels.at(-1),size});
    for (const fixed of [false,true]) cases.push({width:820,density,control:'menu-trigger',label:'A',fixed,live:true});
    if (picker) cases.push({width:390,density,control:'picker',label:plan.updatedRoot});
  }
  return cases;
}

function indexed(records, expected, key, label) {
  assert(Array.isArray(records), label + ' records');
  assert.deepEqual(records.map(key).sort(),expected.map(key).sort(),label + ' complete case matrix');
  return new Map(records.map(record => [key(record),record]));
}

function rect(value) {
  assert(value && ['x','y','height','width'].every(k=>Number.isFinite(value[k])), 'finite rectangle');
  assert(value.width > 0 && value.height > 0, 'positive rectangle');
  return value;
}

function row(sample, name) {
  const measured = sample.rows.find(row => row.name === name);
  assert(measured, 'visible row ' + name);
  return rect(measured.bounds);
}

function painted(sample, text) {
  const item = sample.paintedText.find(item=>item.text===text);
  assert(item,'visible text slot ' + text);
  return rect(item.bounds);
}

function nativeSnapshot(snapshot, depth) {
  assert.equal(snapshot.open, depth > 0);
  if (depth === 0) {
    // The public surface rectangle remains queryable after the reduced-motion popup is hidden.
    assert.deepEqual(snapshot.rows,[],'closed command panels have no visible rows');
    return [];
  }
  assert.equal(snapshot.panels.length,depth);
  return snapshot.panels.map(rect);
}

function input(caseResult, profile, contacts) {
  const {input,density} = caseResult;
  const acquire = density === 'fine' ? 'directed-mouse' : profile === 'win32' ? 'windows-touch' : 'directed-touch';
  if (acquire === 'windows-touch') {
    const winit = input.filter(event => event.layer === 'winit' && ['down','up','cancel'].includes(event.type));
    const sources = input.filter(event => event.layer === 'win32' &&
      (event.type === 'pointer-down' || event.type === 'pointer-up'));
    assert.equal(winit.length, contacts * 2);
    assert.equal(sources.length, contacts * 2);
    assert(!input.some(event => event.promotedTouch && ['left-down','left-up','mouse-down','mouse-up'].includes(event.type)));
    for (let index=0; index<contacts; index++) {
      const down = verifyTouchInput([winit[2*index],sources[2*index]], acquire, 'down');
      assert.equal(verifyTouchInput([winit[2*index+1],sources[2*index+1]],acquire,'up'),down);
    }
  } else {
    assert.deepEqual(input,Array.from({length:contacts}, () => ['down','up']
      .map(type=>({layer:'slint',type,source:acquire}))).flat(),'complete directed input sequence');
  }
}

function nativeEnvironment(measured, profile) {
  assert.deepEqual(measured.environment.viewport,[measured.width,844]);
  assert.equal(measured.environment.dpr,1);
  assert.equal(measured.environment.requestedFontFamily,'Arial');
  assert(profile === 'xwayland'
    ? ['xlib','xcb'].includes(measured.environment.protocol)
    : measured.environment.protocol === profile, 'actual window handle protocol');
}

function compareCase(browser,native,profile) {
  nativeEnvironment(native,profile);
  const opened = nativeSnapshot(native.opened,1)[0];
  const trigger = rect(native.opened.trigger);
  const base = rowHeight(native.density,native.size);
  near(trigger.height,base,0.1,'density and control height');
  near(opened.y-trigger.y-trigger.height,native.control === 'picker' ? 6 : 8,0.75,'anchor gap');
  nativeSnapshot(native.settled,0);
  const mouseReflow = native.live && native.fixed && native.density==='fine';
  const expected = native.control==='picker'||mouseReflow
    ? [['open',true],['action','export'],['open',false]] : commands;
  assert.deepEqual(native.events,expected,'command at the final pointer target');
  assert.deepEqual(native.settled.events,native.events,'settled event order');
  assert.equal(native.settled.focus,'trigger');
  input(native, profile, native.control === 'picker' ? 2 : 3);
  if (native.control === 'picker') {
    near(opened.width,210,0.25,'Picker follows field width');
    near(trigger.width,210,0.25,'Picker field override');
    return;
  }
  const [root,child] = nativeSnapshot(native.expanded,2);
  const [webRoot,webChild] = browser.expanded.panels;
  assert(browser.fonts.some(font=>font.familyName && font.glyphCount>0),'Chromium platform font evidence');
  const webTrigger = rect(browser.expanded.trigger);
  assert.equal(browser.expanded.panels.length,2);
  assert.deepEqual(browser.events,expected,'browser command order after the same gesture');
  if (native.control === 'action-menu') near(trigger.width,base,0.25,'icon-only trigger remains square');
  else if (native.fixed) near(trigger.width,128,0.25,'text width override');
  else {
    assert(trigger.width > base,'text trigger fits its label');
    near(trigger.width,webTrigger.width,11,'natural text trigger width across font stacks');
  }

  near(root.width,rect(webRoot.bounds).width,native.fixed || native.label === plan.labels.at(-1) ? 0.25 : 21,'root width');
  near(child.width,rect(webChild.bounds).width,12,'independent child width');
  assert(Math.abs(root.width-child.width)>10 || native.fixed,'separate root and child sizing');
  assert(child.width <= rootCap(native),'child viewport-wide cap');
  const more = row(native.expanded,'More');
  const first = row(native.expanded,native.label);
  near(first.y+first.height,more.y,0.25,'submenu branch follows laid-out predecessor');
  near(child.y,more.y-8,0.75,'submenu cross offset');
  const end = native.edge !== 'right';
  assert.equal(webChild.placement,end ? 'right' : 'left');
  near(end ? child.x : child.x+child.width,end ? more.x+more.width-2 : more.x+2,0.75,'child resolves relative to branch');
  if (!native.fixed && end) assert(child.width <= Math.max(base,native.width-child.x) + 0.25,'submenu fits remaining space');

  if (browser.expanded.panels[0].rows[0].lines > 1) assert(first.height > base,'long row wraps');
  else near(first.height,base,0.75,'single-line height');
  const text = painted(native.expanded,native.label);
  if (browser.expanded.panels[0].rows[0].lines > 1) {
    assert(text.height > painted(native.expanded,'More').height,'text wraps inside the expanded row');
  }
  assert(text.y>=first.y && text.y+text.height<=first.y+first.height,'text fits its measured row');
  // Font rasterizers may choose different word breaks but rows and panel offsets must agree.
  near(root.height,16+first.height+more.height,0.75,'root height includes wrapping and insets');
  if (native.fixed) near(child.width,160,0.25,'child width override');
  if (native.live) {
    const expectedDepth=mouseReflow ? 1 : 2;
    assert.equal(browser.updated.panels.length,expectedDepth,'browser depth after reflow');
    const [updatedRoot,updatedChild] = nativeSnapshot(native.updated,expectedDepth);
    assert.deepEqual(native.updated.events,[['open',true]],'layout changes dispatch no action');
    assert.deepEqual(browser.updated.events,native.updated.events);
    if (native.density==='coarse') {
      assert.equal(browser.updated.focusKey,null,'Chromium touch retains panel focus');
      assert.equal(native.updated.focus,'menu:'+plan.updatedTrigger,'native touch keeps the panel focus owner');
      assert.equal(native.updated.focusRow,'More','native touch delegates from the panel to the touched branch');
    } else {
      const expectedRow = browser.updated.focusKey==='export' ? plan.updatedRoot : 'More';
      assert.equal(native.updated.focusRow,expectedRow,'focused row after reflow');
    }
    assert.equal(native.updated.rows.some(row=>row.name===plan.updatedChild),expectedDepth===2,'only the still-open branch exposes its child');
    if (native.fixed) {
      near(updatedRoot.width,160,0.25,'root override after rename');
      if (updatedChild) near(updatedChild.width,160,0.25,'child override after rename');
      near(native.updated.trigger.width,128,0.25,'trigger override after rename');
      assert(row(native.updated,plan.updatedRoot).height > base,'explicit width still wraps');
    } else {
      assert(updatedRoot.width > root.width && updatedChild.width > child.width,'live labels remeasure independently');
      assert(native.updated.trigger.width > trigger.width,'live trigger text remeasures');
    }
  }
}

function compareColumns(browser,native,profile,matchedFont) {
  nativeEnvironment(native,profile);
  assert.equal(browser.phases.length,7);
  assert.equal(native.phases.length,7);
  if (matchedFont) assert(browser.fonts.every(font=>font.familyName==='Arial'),'matched font is Arial');
  assert.deepEqual(browser.events,[['open',true],['action','save'],['open',false]]);
  assert.deepEqual(native.events,browser.events);
  assert.equal(native.settled.focus,'trigger');
  nativeSnapshot(native.settled,0);
  const widths = [];
  for (const [index,phase] of native.phases.entries()) {
    const [panel] = nativeSnapshot(phase,1);
    widths.push(panel.width);
    const web = browser.phases[index];
    assert.equal(web.focusKey,'save','browser focus remains on Save');
    assert.equal(phase.activeKey,'save','native focus remains on Save');
    assert.equal(phase.focus,'menu:Actions');
    assert(web.frames.length >= 12 && new Set(web.frames.slice(-12)).size === 1, '12 stable Chromium frames');
    const save = row(phase,'Save');
    const close = row(phase,'Close');
    const webSave = rect(web.panels[0].rows.find(row=>row.key==='save').bounds);
    near(panel.width,web.panels[0].bounds.width,index===3 ? 0.25 : matchedFont ? 1 : 23,'shared label and shortcut columns');
    near(save.height,webSave.height,matchedFont ? 0.01 : 1,'description adds one or more lines');
    near(close.y,save.y+save.height+(index === 4 ? 0 : rowHeight(native.density)),0.75,'successor follows measured row');
    const label = painted(phase,'Save');
    if (matchedFont) assert(phase.paintedText.filter(text=>text.text==='Save').every(text=>text.font==='Arial'));
    if (index > 0 && index < 6) {
      const description = painted(phase,index===3
        ? 'Archive every document in the selected workspace and include all review notes' : 'Keep a local copy');
      near(description.x,label.x,0.25,'shared label and description edge');
      near(description.y,label.y+label.height+1,0.25,'description follows its label');
      assert(description.y+description.height<=save.y+save.height,'description fits its row');
      if (index===3) assert(description.height>painted(native.phases[2],'Keep a local copy').height,'long description wraps');
    }
    if ([2,3,5].includes(index)) {
      const shortcut = painted(phase,'Ctrl+Shift+E');
      const exportLabel = painted(phase,'Export');
      near(exportLabel.x,label.x,0.25,'shared label column across rows');
      near(exportLabel.width,label.width,0.25,'shared label column size across rows');
      near(native.rtl ? exportLabel.x-shortcut.x-shortcut.width : shortcut.x-exportLabel.x-exportLabel.width,
        8,0.25,'separate shortcut column has its own gap');
    }
  }
  assert(widths[0]<widths[1] && widths[1]<widths[2] && widths[2]<widths[3]);
  near(widths[1],widths[4],0.25,'removing shortcut frees its shared column');
  near(widths[2],widths[5],0.25,'restoring shortcut restores width');
  assert.deepEqual(native.phases[6].panels,native.phases[0].panels,'reset restores initial panel');
  assert.deepEqual(native.phases[6].rows,native.phases[0].rows,'reset restores initial rows');
  near(widths[3],rootCap(native),0.25,'viewport and density cap with columns');
}

function compareStatus(browser,native,profile) {
  nativeEnvironment(native,profile);
  assert.equal(native.phases.length,4);
  const labels = ['No results','No workspace commands available','Fetching available commands','No results'];
  const inset = native.density === 'coarse' ? 35 : 32;
  const widths = native.phases.map((phase,index)=>{
    const [panel] = nativeSnapshot(phase,1);
    const text = painted(phase,labels[index]);
    assert.deepEqual(phase.rows,[],'status stays outside command navigation');
    assert.deepEqual(phase.events,[['open',true]]);
    if (index === 2 && Object.hasOwn(phase,'progress')) {
      assert.equal(phase.progress.length,1,'empty loading has one progress indicator');
      const [indicator] = phase.progress;
      assert.equal(indicator.name,labels[index]);
      const expected = native.density === 'coarse' ? 20 : 16;
      const diameter = indicator.bounds.width;
      near(diameter,expected,1,'loading indicator follows the matched Arial line height');
      near(indicator.bounds.height,diameter,0.25,'loading indicator is circular');
      near(panel.height,diameter+32,0.25,'loading height fits indicator and insets');
      near(indicator.bounds.x-panel.x,(panel.width-diameter)/2,0.25,'loading indicator is centered');
      return panel.width;
    }
    const text = painted(phase,labels[index]);
    near(panel.height,16+rowHeight(native.density),0.25,'status occupies one control row');
    near(text.x-panel.x,inset,0.25,'status starts at the command text inset');
    near(panel.x+panel.width-text.x-text.width,inset,0.25,'status ends at the command text inset');
    return panel.width;
  });
  assert.deepEqual(native.events,[['open',true],['open',false]]);
  assert.deepEqual(browser.events,native.events);
  assert.equal(native.settled.focus,'trigger');
  nativeSnapshot(native.settled,0);
  const webPanel=rect(browser.opened.panels[0].bounds);
  const webText=rect(browser.text);
  near(webText.x-webPanel.x,inset,0.25,'browser status text starts at its fitted edge');
  near(widths[0],webPanel.width,13,'default no-results panel fits the status text across font stacks');
  assert(widths[0]<widths[1],'empty labels remeasure the open panel');
  if (Object.hasOwn(native.phases[2],'progress')) assert(widths[2]<widths[0],'loading fits the circle without the status text');
  else assert(widths[0]<widths[2],'historical loading labels remeasure the open panel');
  assert.deepEqual(native.phases[0].panels,native.phases[3].panels,'restoring the empty label restores the original bounds');
}

export function compareReports(browser,native,profile) {
  assert.equal(browser.upstream?.commit,s2.commit);
  assert.equal(browser.browser,'141.0.7390.37');
  assert.equal(native.backend,'winit/software');
  assert.equal(native.platform,profile==='win32'?'windows':'linux');
  assert.equal(native.coarseInput,profile==='win32'?'windows-touch':'directed-touch');
  assert.equal(native.fineInput,'directed-mouse');
  const webCases = indexed(browser.intrinsicMenuWidths,expectedCases(false),identity,'browser');
  const nativeCases = indexed(native.intrinsicMenuWidths,expectedCases(true),identity,profile);
  const columns = plan.widths.flatMap(width=>plan.densities.flatMap(density=>[false,true].map(rtl=>({width,density,rtl}))));
  const webColumns = indexed(browser.sharedMenuColumns,columns,columnIdentity,'browser columns');
  const matchedColumns = indexed(browser.sharedMenuColumnsArial,columns,columnIdentity,'browser Arial columns');
  const nativeColumns = indexed(native.sharedMenuColumns,columns,columnIdentity,profile+' columns');
  for (const [key,value] of nativeCases) {
    try { compareCase(webCases.get(key),value,profile); }
    catch (error) { throw new Error(profile+' '+key+' '+error.message,{cause:error}); }
  }
  for (const [key,value] of nativeColumns) {
    try {
      compareColumns(webColumns.get(key),value,profile,false);
      compareColumns(matchedColumns.get(key),value,profile,true);
    }
    catch (error) { throw new Error(profile+' columns '+key+' '+error.message,{cause:error}); }
  }
  const statusKey = ({width,density}) => JSON.stringify([width,density]);
  const statuses=plan.densities.map(density=>({width:390,density}));
  const webStatus=indexed(browser.statusMenuWidths,statuses,statusKey,'browser status');
  const nativeStatus=indexed(native.statusMenuWidths,statuses,statusKey,profile+' status');
  for (const [key,value] of nativeStatus) {
    try { compareStatus(webStatus.get(key),value,profile); }
    catch (error) { throw new Error(profile+' status '+key+' '+error.message,{cause:error}); }
  }
  return {profile, commands:46, picker:2, sharedColumns:8, matchedFontPhases:56, emptyStatusCases:2};
}

export function rejectCorruptions(browser,native,profile) {
  const checks = [
    ['missing configuration', copy=>copy.intrinsicMenuWidths.pop(), /case matrix/],
    ['legacy global width', copy=>{ copy.intrinsicMenuWidths[0].expanded.panels[0].width=192; }, /root width/],
    ['lost wrapping', copy=>{
      const item=copy.intrinsicMenuWidths.find(entry=>entry.width===820 && entry.density==='coarse' && entry.label===plan.labels.at(-1));
      item.expanded.rows.find(row=>row.name===item.label).bounds.height=40;
    }, /laid-out predecessor|long row wraps/],
    ['stale live open branch', copy=>{
      const item=copy.intrinsicMenuWidths.find(entry=>entry.live&&entry.fixed&&entry.density==='fine');
      item.updated.panels.push(item.expanded.panels[1]);
    }, /strictly equal/],
    ['stale live row focus', copy=>{
      const item=copy.intrinsicMenuWidths.find(entry=>entry.live&&entry.fixed&&entry.density==='fine');
      item.updated.focusRow='More';
    }, /focused row after reflow/],
    ['stale live child width', copy=>{
      const item=copy.intrinsicMenuWidths.find(entry=>entry.live&&!entry.fixed);
      item.updated.panels[1].width=item.expanded.panels[1].width;
    }, /live labels remeasure/],
    ['lost shortcut column after restoration', copy=>{
      const phases=copy.sharedMenuColumns[0].phases;
      phases[5].panels[0].width=phases[4].panels[0].width;
    }, /shared label and shortcut columns|restoring shortcut/],
    ['clipped no-results text', copy=>{ copy.statusMenuWidths[0].phases[0].panels[0].width=40; },
      /status ends at the command text inset/],
    ['short multiline description', copy=>{
      const phase=copy.sharedMenuColumns.find(entry=>entry.density==='coarse').phases[3];
      phase.rows.find(row=>row.name==='Save').bounds.height-=2;
    }, /description adds one or more lines/],
    ['missing reset', copy=>{ copy.sharedMenuColumns[0].phases.pop(); }, /strictly equal/],
    ['stale provider target', copy=>{ copy.sharedMenuColumns[0].phases[4].activeKey='export'; }, /native focus remains on Save/],
    ['missing touch delivery', copy=>{ copy.intrinsicMenuWidths.find(entry=>entry.density==='coarse').input.pop(); },
      /complete directed input|Expected values to be strictly equal/],
  ];
  for (const [name,change,expected] of checks) {
    const copy=structuredClone(native);
    change(copy);
    assert.throws(()=>compareReports(browser,copy,profile),expected,name);
  }
  const copy=structuredClone(browser);
  copy.sharedMenuColumns[0].phases[0].frames.length=2;
  assert.throws(()=>compareReports(copy,native,profile),/12 stable Chromium frames/);
  return checks.length+1;
}

export function compareStationary(browser,native,profile) {
  const sources=profile==='win32' ? ['directed-mouse','windows-mouse'] : ['directed-mouse'];
  const fractions=[0.2,0.5,0.85];
  const key = ({fixed,neighbour,fraction})=>JSON.stringify([fixed,neighbour,Number(fraction.toFixed(2))]);
  const variants=[{fixed:false,neighbour:'item'},...['item','disabled','sibling'].map(neighbour=>({fixed:true,neighbour}))];
  const expected=variants.flatMap(variant=>fractions.map(fraction=>({...variant,fraction})));
  const web = browser.stationaryMenuPointer;
  for (const repeat of [1,2]) indexed(web.filter(caseResult=>caseResult.repeat===repeat),
    expected,key,'stationary Chromium repetition '+repeat);
  const nativeCases=native.stationaryPointer;
  assert.equal(nativeCases.length,expected.length+(profile==='win32'?6:0),'complete native stationary matrix');
  function nativeBranch(snapshot) {
    return snapshot.rows.some(row=>row.name==='CSV')?'export'
      : snapshot.rows.some(row=>row.name==='SVG')?'more':null;
  }
  function webBranch(snapshot) {
    return snapshot.panels[1]?.name==='Export options'?'export':snapshot.panels[1]?.name==='More'?'more':null;
  }
  for (const source of sources) {
    const configurations=source==='windows-mouse'?expected.filter(caseResult=>caseResult.neighbour==='item'):expected;
    const cases=indexed(nativeCases.filter(caseResult=>caseResult.input===source),configurations,key,source);
    for (const [id,record] of cases) {
      nativeEnvironment(record,profile);
      const hitNeighbour=record.fixed && record.fraction<0.6;
      const focusNeighbour=hitNeighbour && record.neighbour!=='disabled';
      const activate=hitNeighbour && record.neighbour==='item';
      const sibling=hitNeighbour && record.neighbour==='sibling';
      const hit=hitNeighbour?'export':'more';
      const focused=focusNeighbour?'export':'more';
      const title=focusNeighbour?plan.updatedRoot:'More';
      const branch=activate?null:sibling?'export':'more';
      const expectedDepth=activate?1:2;
      nativeSnapshot(record.before,2);
      assert.equal(record.before.focusRow,'More');
      const references=web.filter(caseResult=>id===key(caseResult));
      for (const index of [0,1]) near(record.stationary[index],references[0].stationary[index],
        1,'same stationary row-relative coordinates');
      assert.equal(record.updateFrames.length,25,'bounded native frame measurements');
      assert(record.updateFrames.every(frame=>Number.isFinite(frame.ms) && frame.ms>0
        && JSON.stringify(frame.events)===JSON.stringify([['open',true]])),'layout frames have timing and no command');
      assert.equal(record.updateFrames.at(-1).branch,branch,'stationary branch settles before the next move');
      if(sibling) assert(record.updateFrames.some(frame=>frame.branch===null),'old native descendant closes before the sibling opens');
      const updateMoves=record.updateInput.filter(event=>event.type==='move');
      assert.deepEqual(updateMoves,[],'no movement delivered during native reflow');
      if (source==='windows-mouse') {
        assert.equal(record.inputEvents.filter(event=>event.layer==='winit'&&event.source==='mouse'
          && ['down','up'].includes(event.type)).length,6);
        assert.equal(record.inputEvents.filter(event=>event.layer==='win32'
          && ['mouse-down','mouse-up'].includes(event.type)&&!event.promotedTouch).length,6);
        assert(record.inputEvents.some(event=>event.layer==='winit'&&event.type==='move'&&event.source==='mouse'));
      }
      for (const phase of ['updated','moved']) {
        nativeSnapshot(record[phase],expectedDepth);
        assert.equal(record[phase].focusRow,title,'actual delegated focus after '+phase);
        assert.equal(nativeBranch(record[phase]),branch,'visible native branch after '+phase);
        assert.deepEqual(record[phase].events,[['open',true]],'no action during '+phase);
      }
      const actions=activate?[['open',true],['action','export'],['open',false]]:[['open',true]];
      nativeSnapshot(record.after,activate?0:2);
      assert.deepEqual(record.after.events,actions);
      for (const ref of references) {
        assert(Number.isInteger(ref.beforeSettleMoves) && ref.beforeSettleMoves>0);
        assert.equal(ref.updatedMoveCount,ref.beforeSettleMoves,'no Chromium move during relayout');
        assert.equal(ref.before.focusKey,'more');
        assert.equal(ref.updateFrames.length,25,'bounded Chromium frame measurements');
        assert(ref.updateFrames.every(frame=>Number.isFinite(frame.ms) && frame.ms>=0
          && JSON.stringify(frame.events)===JSON.stringify([['open',true]])),'Chromium layout frames have timing and no command');
        assert.equal(ref.updateFrames.at(-1).panels,expectedDepth,'Chromium settles before the next mouse motion');
        if (sibling) {
          const closing=ref.updateFrames.findIndex(frame=>frame.branch==='More' && frame.exiting>0 && frame.focusKey==='export');
          const opened=ref.updateFrames.findIndex(frame=>frame.branch==='Export options' && frame.exiting===0);
          assert(closing>=0 && opened>closing,'Chromium starts exiting More before the sibling settles');
        }
        for (const phase of ['updated','moved']) {
          assert.equal(ref[phase].hit,hit);
          assert.equal(ref[phase].focusKey,focused);
          assert.equal(webBranch(ref[phase]),branch,'visible browser branch after '+phase);
          assert.equal(ref[phase].panels.length,expectedDepth);
          assert.deepEqual(ref[phase].events,[['open',true]]);
        }
        assert.equal(ref.after.panels.length,activate?0:2);
        assert.deepEqual(ref.after.events,actions);
      }
    }
  }
  const keyboard=native.keyboardReflow;
  nativeEnvironment(keyboard,profile);
  nativeSnapshot(keyboard.before,2);
  assert.equal(keyboard.before.focusRow,'PDF','keyboard holds the child before reflow');
  nativeSnapshot(keyboard.updated,2);
  assert.equal(keyboard.updated.focusRow,plan.updatedChild,'keyboard focus takes precedence over a stale pointer');
  assert.deepEqual(keyboard.updated.events,[['open',true]]);
  nativeSnapshot(keyboard.after,0);
  assert.deepEqual(keyboard.after.events,commands,'Return uses the surviving child key');
  return nativeCases.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [chromium,windows,wayland,xwayland,windowsPointer,waylandPointer,xwaylandPointer] = process.argv.slice(2);
  assert.equal(process.argv.length,9,
    'usage: compare-menu-intrinsic-width.mjs CHROMIUM WINDOWS WAYLAND XWAYLAND WINDOWS_POINTER WAYLAND_POINTER XWAYLAND_POINTER');
  const read = path => JSON.parse(readFileSync(join(path,'observed.json'),'utf8'));
  const browser = read(chromium);
  for (const [path,profile,pointer] of [[windows,'win32',windowsPointer],
    [wayland,'wayland',waylandPointer],[xwayland,'xwayland',xwaylandPointer]]) {
    const native=read(path);
    console.log({...compareReports(browser,native,profile),rejectedCorruptions:rejectCorruptions(browser,native,profile),
      stationaryCases:compareStationary(browser,read(pointer),profile)});
  }
}
