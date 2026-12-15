// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const checkpoints = [
  ['wide-tab', 'overview', 'a', 'Overview'],
  ['wide-draft', '{TAB}', 'a', 'Overview'],
  ['typed-draft', 'abc', 'a', 'Overview'],
  ['draft-caret-left', '{LEFT}', 'a', 'Overview'],
  ['narrow-resize', 'narrow', 'a', 'Sections Overview'],
  ['draft-wide-again', 'wide', 'a', 'Overview'],
  ['narrow-again', 'narrow', 'a', 'Sections Overview'],
  ['narrow-picker', 'picker', 'a', 'Sections Overview'],
  ['narrow-draft', '{TAB}', 'a', 'Sections Overview'],
  ['narrow-name-edit', 'rename', 'a', 'Sections Summary'],
  ['narrow-picker-after-edit', 'picker', 'a', 'Sections Summary'],
  ['narrow-open-picker', '{ENTER}', 'a', 'Sections Summary'],
  ['narrow-history-option', '{DOWN}', 'a', 'Sections Summary'],
  ['narrow-history-selected', '{ENTER}', 'c', 'Sections History'],
  ['narrow-history-panel', '{TAB}', 'c', 'Sections History'],
  ['wide-history', 'wide', 'c', 'History'],
  ['wide-history-tab', 'history', 'c', 'History'],
  ['wide-overview-selected', '{LEFT}', 'a', 'Summary'],
  ['wide-overview-draft', '{TAB}', 'a', 'Summary'],
  ['wide-name-restored', 'restore', 'a', 'Overview']
];
const names = {
  'wide-tab': 'Overview', 'wide-history-tab': 'History', 'wide-overview-selected': 'Summary'
};
const openPicker = new Set(['narrow-open-picker', 'narrow-history-option']);
const drafts = ['wide-draft', 'narrow-draft', 'wide-overview-draft'];

async function jsonl(directory, name) {
  const text = await readFile(join(directory, name), 'utf-8');
  return text.trim().split(/\r?\n/).map(line => JSON.parse(line));
}
async function load(directory, kind) {
  const phase = kind === 'browser' ? 'browser' : 'native';
  const app = await jsonl(directory, phase + '.jsonl');
  const steps = await jsonl(directory, 'steps.jsonl');
  assert.deepEqual(app.map(row => [row.event, row.step ?? null]),
    [[phase + '-ready', null], ...checkpoints.map(([id]) => ['sample', id])], phase + ' fixture checkpoints');
  for (const [index, step] of steps.entries()) assert.deepEqual(step.app, app[index + 1], phase + ' sample provenance');
  return {kind, steps, events: await jsonl(directory, 'nvda-speech.jsonl'), ready: app[0]};
}

const equalId = (x, y) => Array.isArray(x) && x.length > 0 && JSON.stringify(x) === JSON.stringify(y);
const speech = event => event.text?.join(' ').replace(/\s+/g, ' ').trim() ?? '';
const role = node => node?.role?.split('.').at(-1);
function state(run, id) { return run.steps.find(step => step.id === id); }
function events(run, step) {
  const phase = run.kind === 'browser' ? 'browser' : 'native';
  return run.events.filter(event => event.step === step.id && event.phase === phase &&
    event.ms >= step.start && event.ms <= step.end);
}
function focus(run, id, name, expectedRole, wanted) {
  const step = state(run, id);
  const trace = events(run, step);
  const event = trace.find(row => row.event === 'gain-focus-event' && row.name === name && row.role === expectedRole);
  assert.ok(event, run.kind + '/' + id + ' missing NVDA gain-focus event for ' + name);
  const settled = trace.filter(row => row.event === 'focus').at(-1);
  assert.ok(settled?.role === expectedRole && settled.name === name && equalId(settled.runtimeId, event.runtimeId),
    run.kind + '/' + id + ' settled reader focus identity');
  const submission = trace.find(row => row.event === 'synth-submit' && row.ms >= event.ms &&
    row.focus?.name === name && equalId(row.focus.runtimeId, event.runtimeId) && wanted.test(speech(row)));
  assert.ok(submission, run.kind + '/' + id + ' missing timed synth submission on the focused object');
  return submission.ms - step.start;
}

function panel(run, id) {
  const step = state(run, id);
  return step.provider.nodes.find(node => node.name === step.app.panel && ['Group', 'Pane'].includes(role(node)));
}
function verifyApplication(run) {
  const browser = run.kind === 'browser';
  const reader = run.events.filter(row => row.event === 'ready');
  assert.equal(reader.length, 1, run.kind + ' reader readiness');
  assert.deepEqual([reader[0].version, reader[0].synth, reader[0].language.toLowerCase(), reader[0].volume],
    ['2026.2', 'espeak', 'en-us', 0], run.kind + ' NVDA configuration');
  assert.ok(run.events.some(row => row.event === 'uia-ready'), run.kind + ' NVDA UIA readiness');
  assert.ok(Number.isInteger(run.ready.processId) && run.ready.processId > 0, run.kind + ' fixture process');
  if (browser) {
    assert.deepEqual([run.ready.browser, run.ready.s2, run.ready.commit, run.ready.reactAria, run.ready.reactAriaCommit],
      ['141.0.7390.37', '1.8.2', '064154814f6de5cd96968947b982431f8e6ff605', '3.53.1',
        '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'], 'pinned browser identity');
  }
  assert.deepEqual(run.steps.map(step => [step.id, step.input]), checkpoints.map(([id, input]) => [id, input]),
    run.kind + ' required step order and inputs');
  let last = 0;
  const committed = [];
  for (const [index, [id,, key, label]] of checkpoints.entries()) {
    const {app, start, end, provider} = run.steps[index];
    const tag = run.kind + '/' + id;
    assert.ok(Number.isInteger(start) && Number.isInteger(end) && start >= last &&
      end - start >= 750 && end - start < 6500, tag + ' sample bounds');
    last = end;
    const compact = id.startsWith('narrow-');
    assert.equal(app.key, key, tag + ' selected key');
    assert.equal(app.compact, compact, tag + ' layout');
    assert.equal(app.panel, browser && openPicker.has(id) ? '' : label, tag + ' panel name');
    if (id === 'narrow-history-selected' || id === 'wide-overview-selected') committed.push(key);
    assert.deepEqual(browser ? app.commits : app.commits.split(',').filter(Boolean), committed, tag + ' user commits');
    if (browser && openPicker.has(id)) {
      assert.ok(!provider.nodes.some(node => node.name === label), tag + ' popup excludes background panel');
    } else {
      const node = panel(run, id);
      assert.ok(node, tag + ' named provider panel');
      const grouped = compact && (browser || run.kind === 'extended');
      assert.equal(role(node), grouped ? 'Group' : 'Pane', tag + ' provider panel role');
      if (browser) assert.deepEqual(app.panelAx, {role: compact ? 'group' : 'tabpanel', name: label}, tag + ' browser AX panel');
    }
    if (!compact) {
      const selected = provider.nodes.filter(node => role(node) === 'TabItem' && node.selected === true);
      assert.deepEqual(selected.map(node => node.name), [label], tag + ' provider selected tab');
    }
  }
  const typed = state(run, 'draft-caret-left');
  const resized = ['narrow-resize', 'draft-wide-again', 'narrow-again'].map(id => state(run, id));
  const returned = state(run, 'wide-overview-draft');
  const focusedDraft = node => node?.name === 'Draft field' && role(node) === 'Edit' && node.focus;
  assert.ok(focusedDraft(typed.provider.lineage[0]), run.kind + ' typed UIA draft focus');
  assert.ok(focusedDraft(returned.provider.lineage[0]), run.kind + ' restored UIA draft focus');
  if (browser) {
    assert.deepEqual([typed.app.draft.text, typed.app.draft.caret, typed.app.draft.focused], ['abc', 2, true], 'browser typed draft');
    for (const step of resized) {
      assert.deepEqual([step.app.draft.text, step.app.draft.caret, step.app.draft.focused], ['', 0, false], 'browser remounted draft');
      assert.equal(role(step.provider.lineage[0]), 'Document', 'browser focus falls back to its document');
    }
    assert.equal(new Set([typed, ...resized, returned].map(step => step.app.draft.id)).size, 5,
      'browser replaces the editor at each breakpoint and when returning to Overview');
    assert.equal(returned.app.draft.text, '', 'browser restored an empty draft');
    assert.ok(events(run, resized[0]).some(event => event.event === 'gain-focus-event' && event.role === 'DOCUMENT'),
      'browser gains document focus on the first breakpoint crossing');
  } else {
    assert.equal(typed.app.draft, 'abc|2|3|true', run.kind + ' typed draft and caret');
    for (const step of resized) {
      assert.equal(step.app.draft, typed.app.draft, run.kind + '/' + step.id + ' focused draft through resize');
      assert.ok(focusedDraft(step.provider.lineage[0]), run.kind + '/' + step.id + ' provider draft focus through resize');
      assert.ok(!events(run, step).some(event => event.event === 'gain-focus-event'),
        run.kind + '/' + step.id + ' resize keeps the existing reader focus');
    }
    assert.ok(returned.app.draft.startsWith('abc|') && returned.app.draft.endsWith('|3|true'),
      run.kind + ' restored uncommitted draft after selection');
    for (const id of [...resized.map(step => step.id), 'narrow-name-edit', 'wide-overview-draft', 'wide-name-restored']) {
      const step = state(run, id);
      assert.ok(equalId(typed.provider.lineage[0].id, step.provider.lineage[0].id), run.kind + '/' + id + ' draft provider identity');
      assert.ok(equalId(panel(run, typed.id).id, panel(run, id).id), run.kind + '/' + id + ' panel provider identity');
    }
  }
  const option = state(run, 'narrow-history-option');
  const [active, list] = option.provider.lineage;
  assert.deepEqual([active?.name, role(active), active?.selected, active?.focus, list?.name, role(list)],
    ['History','ListItem',false,true,'Sections','List'], run.kind + ' focused unselected picker option');
  const history = state(run, 'narrow-history-panel').provider.lineage[0];
  const wideHistory = state(run, 'wide-history').provider.lineage[0];
  assert.equal(history?.name, 'Sections History', run.kind + ' focused compact panel name');
  if (browser) {
    assert.equal(role(wideHistory), 'Document', 'browser document focus after widening');
  } else {
    assert.ok(wideHistory?.name === 'History' && wideHistory.focus && equalId(history.id, wideHistory.id),
      run.kind + ' focus and panel identity when widening');
  }
}

function verifyReader(run) {
  const browser = run.kind === 'browser';
  const result = {};
  for (const [id, label] of Object.entries(names)) {
    const step = state(run, id);
    const active = step.provider.lineage[0];
    assert.deepEqual([active?.name, role(active), active?.selected, active?.focus],
      [label, 'TabItem', true, true], run.kind + '/' + id + ' actual selected tab focus');
    result[id] = focus(run, id, label, 'TAB', new RegExp(label + '.*\\btab\\b.*\\bselected\\b', 'i'));
    assert.ok(!events(run, step).some(row => row.event === 'synth-submit' && /^unknown$/i.test(speech(row))),
      run.kind + '/' + id + ' unnamed focus submission');
  }
  for (const id of drafts) result[id] = focus(run, id, 'Draft field', 'EDITABLETEXT', /\bDraft field\b.*\bedit\b/i);
  for (const [id, label] of [['narrow-picker', 'Overview'], ['narrow-picker-after-edit', 'Summary'],
    ['narrow-history-selected', 'History']]) {
    result[id] = focus(run, id, browser ? label + ' Sections' : 'Sections', browser ? 'MENUBUTTON' : 'BUTTON',
      browser ? new RegExp(label + ' Sections.*menu button', 'i') : new RegExp('Sections.*button.*' + label, 'i'));
  }
  result['narrow-history-option'] = focus(run, 'narrow-history-option', 'History', 'LISTITEM', /\bHistory\b.*not selected/i);
  result['narrow-history-panel'] = focus(run, 'narrow-history-panel', 'Sections History',
    browser || run.kind === 'extended' ? 'GROUPING' : 'PANE', /\bSections History\b/i);
  for (const id of ['narrow-name-edit', 'wide-name-restored']) {
    const step = state(run, id);
    const trace = events(run, step);
    assert.ok(trace.some(event => event.event === 'name-change-event' && event.name === step.app.panel &&
      (browser || equalId(event.runtimeId, panel(run, id).id))), run.kind + '/' + id + ' actual panel name-change event');
    assert.ok(!trace.some(event => event.event === 'gain-focus-event' || event.event === 'synth-submit'),
      run.kind + '/' + id + ' name edit keeps focus without a synth submission');
  }
  const draftContext = Object.fromEntries(drafts.map(id => {
    const step = state(run, id);
    const context = events(run, step).some(event => event.event === 'synth-submit' &&
      event.focus?.name === 'Draft field' && speech(event).startsWith(step.app.panel + ' '));
    assert.equal(context, browser || (run.kind === 'extended' && id === 'narrow-draft'),
      run.kind + '/' + id + ' named ancestor submission');
    return [id, context];
  }));
  return {submissionMs: result, draftContext};
}

function verify(run) {
  verifyApplication(run);
  return verifyReader(run);
}

const [browserDir, nativeDir, mode = 'stock', option] = process.argv.slice(2);
assert.ok(browserDir && nativeDir && ['stock','extended'].includes(mode) && [undefined,'--negative'].includes(option),
  'usage: node tools/tab-panel-reader/compare.mjs <browser-dir> <native-dir> [stock|extended] [--negative]');
const [browser, native] = await Promise.all([load(browserDir, 'browser'), load(nativeDir, mode)]);
const report = {browser: verify(browser), [mode]: verify(native)};
if (option === '--negative') {
  const mutations = [
    [/required step order/, run => { run.steps.splice(4, 1); }],
    [/panel name/, run => { state(run, 'narrow-name-edit').app.panel = 'Sections Overview'; }],
    [/actual selected tab focus/, run => { state(run, 'wide-tab').provider.lineage[0].role = 'ControlType.Custom'; }],
    [/missing NVDA gain-focus event/, run => {
      run.events = run.events.filter(row => !(row.event === 'gain-focus-event' && row.step === 'narrow-draft'));
    }],
    [/timed synth submission/, run => {
      for (const row of run.events) if (row.event === 'synth-submit' && row.step === 'narrow-draft') row.ms = 0;
    }],
    [/timed synth submission/, run => {
      for (const row of run.events) if (row.event === 'synth-submit' && row.step === 'wide-tab' && row.focus) {
        row.focus.runtimeId = [42, 0];
      }
    }],
    [/unnamed focus submission/, run => {
      const step = state(run, 'wide-tab');
      const submission = events(run, step).find(row => row.event === 'synth-submit');
      run.events.push({...submission, text: ['unknown']});
    }],
    [/panel name-change event/, run => {
      run.events = run.events.filter(row => !(row.event === 'name-change-event' && row.step === 'narrow-name-edit'));
    }],
    [/draft provider identity/, run => { state(run, 'narrow-resize').provider.lineage[0].id = [42, 0]; }]
  ];
  for (const [message, mutate] of mutations) {
    const tampered = structuredClone(native);
    mutate(tampered);
    assert.throws(() => verify(tampered), message);
  }
  report.rejectedMutations = mutations.length;
}
console.log(JSON.stringify(report, null, 2));
