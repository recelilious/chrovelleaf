// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const [destination, profile] = process.argv.slice(2);
assert(destination && (profile === undefined || ['--segment', '--isolated-segment'].includes(profile)),
  'Usage: node reference/toggle-group-selection-parent.mjs OUTPUT_DIRECTORY [--segment|--isolated-segment]');
const segmentProbe = profile === '--segment';
const isolatedProbe = profile === '--isolated-segment';
const out = resolve(destination);
const require = createRequire(join(deps, 'package.json'));
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(here, 'package-lock.json'))).packages;
const aria = '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc';
for (const [name, commit] of [[s2.name, s2.commit], ['react-aria', aria], ['react-aria-components', aria]]) {
  const pkg = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(pkg.version, lock['node_modules/' + name].version);
  assert.equal(pkg.gitHead, commit);
}
assert.equal(lock['node_modules/' + s2.name].integrity, s2.integrity);
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);
const {outputFiles} = await require('esbuild').build({
  stdin: {contents: await readFile(join(here, 'toggle-group-selection-parent.jsx'), 'utf8'),
    sourcefile: 'toggle-group-selection-parent.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://toggle-group.test';
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css">'
  + '<link rel="icon" href="data:,"><div id="app"></div><script type="module" src="/fixture.js"></script>';
const cases = await json(join(here, '../tools', segmentProbe ? 'segment-parent-selection-cases.json' : 'toggle-group-selection-cases.json'));
const names = ['Switchable toggles', 'Multiple comparison', 'Segment comparison'];

const browser = await require('playwright').chromium.launch();
try {
  assert.equal(browser.version(), '141.0.7390.37');
  const page = await browser.newPage({viewport: {width: 640, height: 400}});
  const session = await page.context().newCDPSession(page);
  await session.send('Accessibility.enable');
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
    return files.has(url.pathname)
      ? route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: files.get(url.pathname)})
      : route.fulfill({status: 404, body: ''});
  });
  if (isolatedProbe) {
    const [failure] = await Promise.all([
      page.waitForEvent('pageerror', {timeout: 5000}),
      page.goto(origin + '/?isolated-segment'),
    ]);
    assert.equal(await page.evaluate(() => document.compatMode), 'CSS1Compat');
    const {nodes} = await session.send('Accessibility.getFullAXTree');
    const exposed = nodes.some(node => !node.ignored && node.name?.value === 'Isolated segment');
    assert.equal(failure.message, '<SharedElement> must be rendered inside a <SharedElementTransition>');
    assert.equal(exposed, false);
    const receipt = {browser: browser.version(), spectrum: s2.commit, aria,
      profile: 'isolated-segment', itemExposed: exposed, error: failure.message};
    await mkdir(out, {recursive: true});
    await writeFile(join(out, 'browser.json'), JSON.stringify(receipt, null, 2) + '\n');
    console.log('Recorded the isolated Spectrum segment mount failure.');
  } else {
    await sampleGroups(page, session);
  }
} finally {
  await browser.close();
}

async function sampleGroups(page, session) {
  await page.goto(origin + (segmentProbe ? '/?segment' : ''));
  await page.waitForFunction(() => !!window.updateGroup);
  assert.equal(await page.evaluate(() => document.compatMode), 'CSS1Compat');
  const row = (role, name) => page.getByRole('radiogroup', {name: names[segmentProbe ? 2 : 0]}).getByRole(role, {name, exact: true});
  const host = (field, value) => page.evaluate(([field, value]) => window.updateGroup(field, value), [field, value]);
  const rows = [];
  for (const [phase, command] of cases) {
    if (command === 'key-b') {
      await page.locator('#before').focus();
      for (const key of ['Tab', 'ArrowRight', 'Space']) await page.keyboard.press(key);
    } else if (command === 'arrow-b') {
      await page.locator('#before-segment').focus();
      for (const key of ['Tab', 'ArrowRight']) await page.keyboard.press(key);
    } else if (['pointer-a', 'provider-c', 'pointer-disabled', 'provider-b'].includes(command)) {
      const target = row('radio', { 'pointer-a': 'A', 'provider-b': 'B' }[command] ?? 'C');
      const box = await target.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    } else if (command === 'focus-b') { await row('radio', segmentProbe ? 'B revised' : 'B').focus(); }
    else if (command === 'key-current') { await page.keyboard.press('Space'); }
    else if (command === 'outside') { await page.locator('#after').focus(); }
    else if (command === 'host-clear') { await host(segmentProbe ? 'segment' : 'single', segmentProbe ? '' : []); }
    else if (command === 'host-disabled') { await host(segmentProbe ? 'segment' : 'single', segmentProbe ? 'C' : ['C']); }
    else if (command === 'remove-c' || command === 'restore-c') { await host('includeC', command === 'restore-c'); }
    else if (command === 'replace-b') { await host('renameB', true); }
    else if (command === 'host-a' || command === 'host-b') { await host('segment', command.at(-1).toUpperCase()); }
    else if (command === 'rtl') { await host('rtl', true); }
    else if (command === 'rtl-arrow') { await page.keyboard.press('ArrowRight'); }
    else if (command === 'vertical') { await host('orientation', 'vertical'); }
    else if (command === 'multi' || command === 'single') { await host('mode', command === 'multi' ? 'multiple' : 'single'); }
    else if (command === 'disable') { await host('disabled', true); }
    const {nodes} = await session.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map(node => [node.nodeId, node]));
    const props = node => Object.fromEntries((node.properties ?? []).map(prop => [prop.name, prop.value.value]));
    const groups = names.map(name => {
      const [group, duplicate] = nodes.filter(node => !node.ignored && node.name?.value === name);
      assert(group && !duplicate);
      const state = props(group);
      const members = group.childIds.map(id => byId.get(id)).filter(node => !node.ignored);
      return {name, role: group.role.value, orientation: state.orientation, enabled: !state.disabled,
        children: members.map(child => {
          const values = props(child);
          return {name: child.name.value, id: child.backendDOMNodeId, role: child.role.value, selected: (values.checked ?? values.pressed) === 'true',
            enabled: !values.disabled, focused: !!values.focused};
        })};
    });
    const after = nodes.find(node => !node.ignored && node.role.value === 'button' && node.name?.value === 'After');
    assert(after);
    rows.push({phase, groups, afterFocused: !!props(after).focused, events: await page.evaluate(() => window.takeGroupEvents())});
  }
  await mkdir(out, {recursive: true});
  await writeFile(join(out, 'browser.json'), JSON.stringify({browser: browser.version(), spectrum: s2.commit, aria,
    profile: segmentProbe ? 'segment' : 'toggle', rows}, null, 2) + '\n');
  console.log('Recorded ' + rows.length + ' Chromium accessibility stages.');
}
