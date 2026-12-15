// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const expectations = JSON.parse(await readFile(new URL('./menu-async-loading/command-menu-ax-states.json', import.meta.url), 'utf8'));
const pin = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url), 'utf8')).s2;
const hosts = ['standalone', 'trigger'];
const densities = ['fine', 'coarseFrench'];
const sizes = ['S', 'M', 'L', 'XL'].flatMap(size => ['fine', 'coarse'].map(density => size + '-' + density));
const shortStages = ['initial', 'initialEnter', 'refresh', 'idle', 'pending', 'error', 'retry', 'append',
  'next', 'keyboard', 'disabled', 'pointer', 'empty'];
const geometryStages = ['initial', 'pending', 'error', 'idle', 'replaced'];
const scrollStages = ['top', 'beforeThreshold', 'threshold', 'outside', 'reentry', 'pending', 'pendingVisible', 'appended', 'end'];
const rowKeys = {a: 'Alpha', b: 'Beta', g: 'Gamma', z: 'Last command'};

function keys(actual, expected, label) {
  assert.deepEqual(Object.keys(actual).sort(), [...expected].sort(), label);
}

function near(a, b, tolerance, label) {
  assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance,
    label + ': ' + a + ' vs ' + b);
}

function timeline(state, scope) {
  let last = 0;
  for (const event of state.events) {
    assert(Number.isFinite(event.at) && event.at >= last, scope + ' has ordered input and callback times');
    last = event.at;
  }
  return type => state.events.filter(event => event.type === type).map(event => event.value);
}

function nativeFocus(state) {
  return state.focus === 'menu' ? rowKeys[state.active] ?? (state.active ? 'other-row' : 'menu') : state.focus;
}

function browserFocus(state) {
  return state.active.isMenu ? 'menu' : state.active.text;
}

function rowSignature(state) {
  return state.rows.map(row => [row.name, row.disabled]).sort((a, b) => a[0].localeCompare(b[0]));
}

function progress(reference, client, scope, tolerance) {
  if (reference.bounds) assert.equal(reference.font.family, 'Arial', scope + ' matched Chromium font');
  assert.equal(client.progress.length, reference.progress.length, scope + ' progress count');
  for (const [i, aria] of reference.progress.entries()) {
    const native = client.progress[i];
    assert.equal(native.name, aria.name, scope + ' localized progress label');
    assert.deepEqual(reference.ax[i], {role: 'progressbar', name: aria.name, focusable: false}, scope + ' Chromium progress semantics');
    assert.equal(aria.tab, -1, scope + ' has no progress tab stop');
    assert(aria.animations > 0, scope + ' Chromium progress animates');
    near(native.bounds.width, aria.bounds.width, tolerance, scope + ' progress diameter');
    near(native.bounds.width, native.bounds.height, 0.15, scope + ' circular indicator');
    near(native.bounds.x - client.bounds.x, (client.bounds.width - native.bounds.width) / 2, 0.15, scope + ' centered progress');
    if (client.viewport?.offset === 0) {
      near(native.bounds.y - client.bounds.y, aria.bounds.y - reference.bounds.y, tolerance, scope + ' progress position');
    }
  }
}

function compareShort(web, client, host, density, tolerance) {
  keys(web, shortStages, host + ' Chromium short stages');
  keys(client, shortStages, host + ' native short stages');
  for (const stage of shortStages) {
    const a = web[stage];
    const b = client[stage];
    const path = [host, density, stage].join('/');
    const expected = timeline(a, path);
    const actual = timeline(b, path);
    assert.deepEqual(actual('action'), expected('action'), path + ' actions');
    assert.deepEqual(actual('intent'), expected('intent'), path + ' page intents');
    assert.deepEqual(actual('open'), expected('open'), path + ' open and close callbacks');
    assert.equal(nativeFocus(b), browserFocus(a), path + ' settled focus');
    assert.deepEqual(rowSignature(b), rowSignature(a), path + ' current commands and disabled flags');
    if (a.bounds) {
      near(b.bounds?.width, a.bounds.width, 1, path + ' host width');
      near(b.bounds?.height, a.bounds.height, tolerance, path + ' menu height');
    } else {
      assert.equal(b.bounds, null, path + ' popup fully removed');
    }
    progress(a, b, path, tolerance);
  }
  assert.deepEqual(client.initial.status, [], host + ' uses painted progress in place of loading text');
  assert.deepEqual(client.empty.status, [density === 'fine' ? 'No results' : 'Aucun résultat'], host + ' completed empty label');
  assert.deepEqual(timeline(client.empty, host)('action'), ['b', 'g'], host + ' keyboard and pointer each commit once');
  assert.deepEqual(timeline(client.empty, host)('intent'), ['idle', 'loadingMore', 'error'], host + ' raw phase intents');
  const {inkPixels, changedPixels} = client.pending.motion;
  assert(inkPixels > 0, host + ' paints a progress arc');
  assert(density === 'fine' ? changedPixels > 0 : changedPixels === 0, host + ' native motion preference');
}

function compareGeometry(web, client, host, tolerance) {
  keys(web, sizes, host + ' Chromium size matrix');
  keys(client, sizes, host + ' native size matrix');
  for (const size of sizes) {
    keys(web[size], geometryStages, size + ' Chromium publication stages');
    keys(client[size], [...geometryStages, 'beforeReplacement'], size + ' native publication stages');
    for (const stage of geometryStages) {
      const a = web[size][stage];
      const b = client[size][stage];
      const path = [host, size, stage].join('/');
      near(b.bounds?.height, a.bounds.height, tolerance, path + ' menu height');
      progress(a, b, path, tolerance);
      assert.deepEqual(timeline(b, path)('intent'), timeline(a, path)('intent'), path + ' raw sequence for each publication');
      assert.deepEqual(rowSignature(b), rowSignature(a), path + ' published commands');
      assert.deepEqual(timeline(b, path)('action'), [], path + ' no command triggered by model publication');
    }
    assert.equal(client[size].beforeReplacement.active, 'b', size + ' focused key before in-place replacement');
    assert.equal(nativeFocus(client[size].replaced), browserFocus(web[size].replaced), size + ' removed key focus');
  }
}

function verifyThreshold(state, offset, marker, label) {
  const visibleEnd = state.viewport.offset + 2 * state.viewport.height;
  assert(offset === 'inside' ? visibleEnd >= marker : visibleEnd < marker, label + ' genuine extended viewport crossing');
  if (offset === 'inside') assert(visibleEnd - marker <= 10, label + ' first threshold sample');
}

function compareVisibleRows(web, native, label) {
  const expected = new Map(web.rows.map(row => [row.name, row]));
  for (const row of native.rows) {
    const same = expected.get(row.name);
    assert(same, label + ' native row is in the published command model');
    assert.equal(row.disabled, same.disabled, label + ' disabled state');
  }
  const visible = state => state.rows.filter(row => {
    const y = row.bounds.y - state.viewport.bounds.y;
    return y >= 0 && y + row.bounds.height <= state.viewport.height;
  }).map(row => row.name);
  const startWeb = new Set(visible(web));
  const visibleNative = visible(native);
  assert(visibleNative.length >= Math.floor(native.viewport.height / 32) - 2, label + ' usable viewport rows');
  assert(visibleNative.filter(name => !startWeb.has(name)).length <= 1, label + ' names at the same scroll offset');
}

function compareScroll(web, client, host, tolerance) {
  keys(web, [...scrollStages, 'wheel'], host + ' Chromium scroll stages');
  keys(client, [...scrollStages, 'wheel'], host + ' native scroll stages');
  assert(client.wheel.viewport.offset > 0 && web.wheel.viewport.offset > 0, host + ' directed wheel actually scrolls');
  assert.equal(nativeFocus(client.top), browserFocus(web.top), host + ' initial scrolling menu focus');
  const inset = host === 'trigger' ? 8 : 0;
  for (const stage of scrollStages) {
    const a = web[stage];
    const b = client[stage];
    const path = [host, stage].join('/');
    assert.deepEqual(timeline(b, path)('intent'), timeline(a, path)('intent'), path + ' intent across threshold');
    compareVisibleRows(a, b, path);
    near(b.viewport.height, a.viewport.height, 2, path + ' viewport height');
    if (stage === 'beforeThreshold' || stage === 'threshold') {
      const position = stage === 'threshold' ? 'inside' : 'outside';
      const nativeMarker = b.viewport.content - inset;
      const webMarker = a.sentinel.y - a.viewport.bounds.y + a.viewport.offset;
      near(nativeMarker, 80 * 32 + inset, 0.2, path + ' sentinel follows the 80 command rows');
      near(webMarker, nativeMarker, 1, path + ' matching sentinel position');
      verifyThreshold(a, position, webMarker, path);
      verifyThreshold(b, position, nativeMarker, path);
    }
    if (stage !== 'pending') progress(a, b, path, tolerance);
  }
  near(client.outside.viewport.offset, 0, 0, host + ' returned above threshold');
  assert(client.reentry.viewport.offset > client.threshold.viewport.offset, host + ' measured scroll offset re-entered');
  assert.equal(intents(client.end), 2, host + ' precisely two threshold intents');
  near(client.pending.viewport.offset, client.reentry.viewport.offset, 1, host + ' pending does not scroll to active row');
  const visible = client.pendingVisible;
  const referenceEnd = web.pendingVisible;
  near(visible.viewport.content, referenceEnd.viewport.content, tolerance, host + ' page footer scroll extent');
  near(visible.progress[0].bounds.y - visible.viewport.bounds.y,
    referenceEnd.progress[0].bounds.y - referenceEnd.viewport.bounds.y, tolerance, host + ' page footer at viewport end');
  assert(visible.progress[0].bounds.y + visible.progress[0].bounds.height <= visible.viewport.bounds.y + visible.viewport.height,
    host + ' page progress fully visible at scroll end');
  near(client.appended.viewport.offset, client.pending.viewport.offset, 1, host + ' completion preserves scroll');
  assert.equal(client.appended.active, client.pending.active, host + ' completion preserves active command');
  assert.equal(nativeFocus(client.end), browserFocus(web.end), host + ' reaches appended command by keyboard');
}

function intents(state) {
  return timeline(state, 'page state')('intent').length;
}

export function verifyProvider(provider, profile) {
  if (profile !== 'windows') assert.equal(provider.protocol, profile, 'transport-specific AT-SPI receipt');
  const states = provider.states ?? provider;
  keys(states, Object.keys(expectations), profile + ' provider stages');
  for (const [stage, expected] of Object.entries(expectations)) {
    const observed = states[stage];
    assert.equal(observed.role, profile === 'windows' ? 'ControlType.List' : 'list-box', stage + ' actual native menu role');
    assert.equal(observed.name, stage.startsWith('standalone') ? 'Commands' : 'Actions', stage + ' list name');
    assert(observed.focused.includes(expected.focus), stage + ' native provider focus');
    if (profile !== 'windows') assert(observed.progress.every(item => item.indeterminate), stage + ' indeterminate provider state');
    const progress = observed.progress.map(item => ({
      name: item.Name ?? item.name, focusable: item.Focusable ?? item.focusable,
    }));
    assert.deepEqual(progress, expected.progress ? [{name: expected.progress, focusable: false}] : [], stage + ' native provider progress');
  }
  return Object.keys(expectations).length;
}

export function compareCommandMenuLoading(browser, native, profile, tolerance = 1) {
  assert.equal(browser.browser, '141.0.7390.37', 'pinned Chromium');
  assert.equal(browser.upstream.commit, pin.commit, 'pinned Spectrum 2');
  assert.equal(native.platform, profile === 'windows' ? 'windows' : 'linux');
  assert.equal(native.backend, 'winit/software');
  assert.equal(native.pointer, 'slint-directed');
  keys(browser.commandMenuLoading, hosts, 'Chromium hosts');
  keys(native.profiles, hosts, 'native command hosts');
  for (const host of hosts) {
    const a = browser.commandMenuLoading[host];
    const b = native.profiles[host];
    keys(a, [...densities, 'geometry', 'scroll'], host + ' pinned profiles');
    keys(b, [...densities, 'geometry', 'scroll', 'visibility'], host + ' native profiles');
    for (const density of densities) compareShort(a[density], b[density], host, density, tolerance);
    compareGeometry(a.geometry, b.geometry, host, tolerance);
    compareScroll(a.scroll, b.scroll, host, tolerance);
    const visibility = b.visibility;
    keys(visibility, ['hidden', 'visible', 'disabled', 'enabled', 'generation'], host + ' presentation stages');
    assert.deepEqual(Object.fromEntries(Object.entries(visibility).map(([stage, state]) => [stage, intents(state)])),
      {hidden: 0, visible: 1, disabled: 1, enabled: 2, generation: 3}, host + ' visibility and explicit generation gates');
    assert.equal(visibility.hidden.bounds, null, host + ' actually hidden from the presented tree');
  }
  return {profile, profiles: 4, sizeProfiles: 16, scrollingHosts: 2, visibilityHosts: 2};
}

function rejectCorruptions(browser, native, profile, tolerance) {
  const corruptions = [
    ['missing actual progress', copy => { copy.profiles.trigger.fine.initial.progress = []; }, /progress count/],
    ['wrong localized accessible name', copy => { copy.profiles.standalone.coarseFrench.pending.progress[0].name = 'Loading'; }, /localized/],
    ['fake focus on an unavailable command', copy => { copy.profiles.trigger.fine.refresh.active = 'disabled'; }, /settled focus/],
    ['lost pointer action', copy => { copy.profiles.trigger.fine.pointer.events.pop(); copy.profiles.trigger.fine.pointer.events.pop(); }, /actions/],
    ['initial request invisible', copy => { copy.profiles.trigger.visibility.hidden.events.push({type:'intent', value:'idle', at: 10000}); }, /visibility/],
    ['forged scroll', copy => { copy.profiles.standalone.scroll.threshold.viewport.offset = 0; }, /viewport crossing/],
  ];
  for (const [name, mutate, message] of corruptions) {
    const copy = structuredClone(native);
    mutate(copy);
    assert.throws(() => compareCommandMenuLoading(browser, copy, profile, tolerance), message, name);
  }
  return corruptions.length;
}

const load = path => readFile(path, 'utf8').then(JSON.parse);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [profile, chromium, directory, provider] = process.argv.slice(2);
  assert(['windows', 'wayland', 'x11'].includes(profile) && chromium && directory && provider,
    'Usage: node tools/compare-command-menu-loading.mjs windows|wayland|x11 chromium.json behavior-dir provider.json');
  const [browser, native, accessibility] = await Promise.all([
    load(chromium), load(join(directory, 'observed.json')), load(provider),
  ]);
  const results = compareCommandMenuLoading(browser, native, profile);
  console.log(JSON.stringify({...results, providerStages: verifyProvider(accessibility, profile),
    rejectedCorruptions: rejectCorruptions(browser, native, profile, 1)}));
}
