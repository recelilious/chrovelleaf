import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referencePath, ...nativePaths] = process.argv.slice(2);
assert(referencePath && nativePaths.length, 'Provide reference.json and at least one native.json');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(referencePath);
assert.deepEqual(browser.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);

const orientations = ['M-ltr', 'M-rtl', 'L-ltr', 'L-rtl'];
const shortSweep = [600, 200, 80, 600];
const fullSweep = [600, 420, 340, 300, 280, 260, 240, 220, 210, 200, 190, 180, 160, 120, 80, 200, 600];
const expectedWidths = new Map(orientations.flatMap(orientation => ['0', '1', '2', '4', '6', 'long']
  .map(model => [`${orientation}-${model}`, ['0', '1', '2'].includes(model) ? shortSweep : fullSweep])));

function verifyMatrix(report, widthProperty, source) {
  assert.deepEqual(Object.keys(report.profiles).sort(), [...expectedWidths.keys()].sort(),
    `${source} width profiles`);
  for (const [profile, widths] of expectedWidths) {
    assert.deepEqual(report.profiles[profile].frames.map(frame => frame[widthProperty]), widths,
      `${source} ${profile} width sequence`);
  }
  assert.deepEqual(Object.keys(report.interactions).sort(), [...orientations].sort(), `${source} interaction profiles`);
  for (const [orientation, cases] of Object.entries(report.interactions)) {
    assert.deepEqual(Object.keys(cases).sort(), ['moves-to-inline', 'removes', 'within'],
      `${source} ${orientation} resize cases`);
  }
}

verifyMatrix(browser, 'hostWidth', 'browser');
const downstream = nativePaths.map(path => {
  const report = read(path);
  verifyMatrix(report, 'width', 'native');
  return [path, report];
});

for (const [profile, cases] of Object.entries(browser.interactions)) {
  for (const [name, {escaped, activated}] of Object.entries(cases)) {
    assert.deepEqual(escaped.menu, [], `browser ${profile}/${name} Escape closes the menu`);
    assert.equal(escaped.focus, name === 'removes' ? 'body' : 'folder',
      `browser ${profile}/${name} Escape focus`);
    assert.deepEqual(escaped.events, activated.events, `browser ${profile}/${name} Escape emits no route`);
  }
}

const tabOrder = frame => frame.inline.filter(row => row.kind !== 'current')
  .map(row => row.kind === 'folder' ? 'folder' : row.key);
const inlineCount = frame => frame.inline.filter(row => row.kind !== 'folder').length;
const menuKeys = menu => menu.map(row => row.key);

for (const size of ['M', 'L']) {
  const legacy = width => browser.legacy[`${size}-${width}`];
  const narrow = legacy(200);
  const wide = legacy(600);
  for (const {dom} of [narrow, wide]) {
    assert.equal(dom.fontStatus, 'loaded');
    assert.equal(dom.hidden.inert, true);
    assert.equal(dom.hidden.visibility, 'hidden');
    assert.deepEqual(dom.hidden.rows.map(row => row.label), ['Home', 'Documents', 'Shared', 'Reports', 'Summary', 'Details']);
  }
  assert.deepEqual(narrow.dom.inline.map(row => row.kind), ['ancestor', 'folder', 'current']);
  assert.deepEqual(wide.dom.inline.map(row => row.kind), ['ancestor', 'folder']);
  assert(narrow.ax.some(node => node.role === 'StaticText' && node.name === 'Details'));
  assert(wide.ax.every(node => node.name !== 'Details'));
  assert.deepEqual(menuKeys(narrow.menu), ['Documents', 'Shared', 'Reports', 'Summary']);
  assert.deepEqual(menuKeys(wide.menu), [...menuKeys(narrow.menu), 'Details']);
}

function boundary(frame, changesFolder) {
  const widths = frame.hidden.rows.map(row => row.offset + 1);
  if (changesFolder) return widths.reduce((sum, width) => sum + width, 0) + widths.length * frame.gap;
  return widths[0] + frame.hidden.folder.offset + Number.parseInt(frame.hidden.folder.marginStart, 10)
    + widths.at(-1) + widths.at(-2) + 2 * frame.gap + 1;
}

function verifyActivation(state, key) {
  assert.deepEqual(state.events.filter(event => event.kind === 'action').map(event => event.value), [key]);
  assert.deepEqual(state.events.filter(event => event.kind === 'route').map(event => event.value), ['#' + key]);
}

function verifyInteractions(reference, native) {
  for (const [profile, cases] of Object.entries(reference)) {
    const actual = native[profile];
    assert.equal(cases.within.opened.focus, 'k2', profile);
    assert.equal(cases.within.resized.focus, 'k2', profile);
    assert.deepEqual(menuKeys(cases.within.resized.menu), ['k1', 'k2', 'k3']);
    verifyActivation(cases.within.activated, 'k2');
    assert.deepEqual(actual.within, {
      openAfterResize: true, openAfterEnter: false, activated: ['k2'], reopenedAfterEscape: true,
    });
    assert.equal(cases['moves-to-inline'].opened.focus, 'k4', profile);
    assert(['menu', 'k1'].includes(cases['moves-to-inline'].resized.focus), profile);
    assert.deepEqual(menuKeys(cases['moves-to-inline'].resized.menu), ['k1', 'k2', 'k3']);
    assert.deepEqual(cases['moves-to-inline'].activated.events, []);
    assert.deepEqual(actual['moves-to-inline'], {
      openAfterResize: true, openAfterEnter: true, activated: [], reopenedAfterEscape: true,
    });
    assert.equal(cases.removes.resized.focus, 'body', profile);
    assert.deepEqual(cases.removes.resized.menu, []);
    assert.deepEqual(cases.removes.activated.events, []);
    assert.deepEqual(actual.removes, {
      openAfterResize: false, openAfterEnter: false, activated: [], reopenedAfterEscape: false,
    });
    for (const trace of Object.values(cases)) verifyActivation(trace.inline, 'k0');
  }
}

for (const [path, native] of downstream) {
  const residuals = [];
  const coldBrowserDifferences = [];
  let comparisons = 0;
  for (const [profile, {frames, folders}] of Object.entries(browser.profiles)) {
    const actual = native.profiles[profile];
    for (const [index, settled] of frames.entries()) {
      // Use the same 600 px browser layout after a live resize if font-ready captured an empty collection.
      const web = index === 0 ? frames.at(-1) : settled;
      if (index === 0 && String(tabOrder(settled)) !== String(tabOrder(web))) coldBrowserDifferences.push(profile);
      const window = actual.frames[index];
      assert.equal(window.width, web.hostWidth);
      assert.equal(window.visible + window.overflow, web.hidden.rows.length);
      assert.equal(window.visible - window.inlineTabOrder.filter(key => key !== 'folder').length,
        web.hidden.rows.length ? 1 : 0, `${profile} has exactly one non-activatable current item`);
      if (web.ax && web.hidden.rows.length) {
        const current = web.inline.find(row => row.kind === 'current');
        assert.equal(current.key, web.hidden.rows.at(-1).key);
        assert(web.ax.some(node => node.role === 'StaticText' && node.name === current.label), profile);
      }
      comparisons++;
      const order = tabOrder(web);
      if (String(order) === String(window.inlineTabOrder)) {
        assert.equal(window.visible, inlineCount(web));
        continue;
      }
      const changesFolder = order.includes('folder') !== window.inlineTabOrder.includes('folder');
      const expectedBoundary = boundary(web, changesFolder);
      assert(Math.abs(expectedBoundary - window.width) <= 8,
        `${profile} at ${window.width} px differs away from the measured ${expectedBoundary} px boundary`);
      if (!changesFolder) {
        assert.deepEqual(order.slice(0, 2), ['k0', 'folder']);
        assert.deepEqual(window.inlineTabOrder.slice(0, 2), ['k0', 'folder']);
        assert.equal(Math.abs(order.length - window.inlineTabOrder.length), 1);
      }
      residuals.push({profile, width: window.width, browserBoundary: expectedBoundary, browser: order,
        native: window.inlineTabOrder, browserFont: web.inline[0].labelFont});
    }
    assert.deepEqual(actual.folders,
      Object.fromEntries(Object.entries(folders).map(([width, menu]) => [width, menuKeys(menu)])), profile);
  }
  verifyInteractions(browser.interactions, native.interactions);
  console.log(JSON.stringify({path, platform: native.platform, comparisons, coldBrowserDifferences, residuals}));
}
