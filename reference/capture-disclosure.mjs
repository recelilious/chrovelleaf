import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const directory = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv[2] ?? join(directory, 'artifacts/disclosure'));
const readJson = async name => JSON.parse(await readFile(join(directory, name), 'utf8'));
const {s2} = await readJson('../research/upstreams.json');
const {packages} = await readJson('package-lock.json');
const locked = packages['node_modules/' + s2.name];
assert.equal(locked.version, s2.version);
assert.equal(locked.resolved, s2.tarball);
assert.equal(locked.integrity, s2.integrity);
assert.equal((await readJson('node_modules/' + s2.name + '/package.json')).gitHead, s2.commit);

const {outputFiles} = await build({
  absWorkingDir: directory, entryPoints: ['disclosure-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8">
  <link rel="stylesheet" href="/disclosure-fixture.css">
  <style>
    :root { --s2-font-family-sans: Arial; font-family: Arial, sans-serif; }
    body { margin: 0; }
    #subject { box-sizing: border-box; width: 600px; padding: 24px; }
    section { margin: 12px 0; width: 320px; }
  </style>
  <div id="app"></div><script type="module" src="/disclosure-fixture.js"></script></html>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') return response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  const content = files.get(path);
  if (!content) return response.writeHead(404).end();
  const type = path.endsWith('.css') ? 'text/css' : 'text/javascript';
  response.writeHead(200, {'Content-Type': type}).end(content);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;

async function disclosureSemantics(browser) {
  const page = await browser.newPage({reducedMotion: 'reduce'});
  try {
    await page.goto(origin);
    await page.getByRole('heading', {name: 'Settings', level: 3}).getByRole('button').waitFor();
    const read = () => page.evaluate(() =>
      [...document.querySelectorAll('#disclosure [aria-expanded], #accordion [aria-expanded]')].map(button => {
        const id = button.getAttribute('aria-controls');
        const panel = document.getElementById(id);
        return {
          name: button.textContent.trim(), id, heading: button.closest('h3')?.localName,
          expanded: button.getAttribute('aria-expanded') === 'true',
          isLabelledByTrigger: panel?.getAttribute('aria-labelledby') === button.id,
          hidden: panel?.getAttribute('aria-hidden') === 'true',
          panelRole: panel?.getAttribute('role')
        };
      }));
    const closed = await read();
    assert.equal(closed.length, 4);
    assert.equal(new Set(closed.map(item => item.id)).size, 4);
    for (const item of closed) {
      assert.ok(item.id && item.heading === 'h3' && item.isLabelledByTrigger);
      assert.ok(!item.expanded && item.hidden && item.panelRole === 'group');
    }
    const button = page.getByRole('button', {name: 'Settings'});
    await button.click();
    const [opened] = await read();
    assert.ok(opened.expanded && !opened.hidden && opened.isLabelledByTrigger);
    await button.click();
    const [dismissed] = await read();
    assert.ok(!dismissed.expanded && dismissed.hidden && dismissed.isLabelledByTrigger);
    return {closed, opened, dismissed};
  } finally {
    await page.close();
  }
}

async function sample(page, trace, step) {
  trace[step] = await page.evaluate(() => {
    const disclosure = document.querySelector('#disclosure [aria-expanded]');
    const tabs = [...document.querySelectorAll('#tabs [role=tab]')];
    const accordion = [...document.querySelectorAll('#accordion [aria-expanded]')];
    const controlled = node => document.getElementById(node.getAttribute('aria-controls'));
    const exposed = node => !!node && !node.closest('[aria-hidden=true], [hidden]');
    const enabled = node => !node.matches(':disabled, [aria-disabled=true]');
    const expanded = node => node.getAttribute('aria-expanded') === 'true';
    const selected = node => node.getAttribute('aria-selected') === 'true';
    const body = controlled(disclosure);
    const titleRect = disclosure.getBoundingClientRect();
    const accessoryRect = document.querySelector('#sibling').getBoundingClientRect();
    const list = document.querySelector('#tabs [role=tablist]');
    const orderedTabs = ['Overview', 'Details', 'History'].map(name => tabs.find(tab => tab.textContent.trim() === name));
    const panels = [...document.querySelectorAll('#tabs [role=tabpanel]')];
    const panelFor = tab => panels.find(panel => exposed(panel) &&
      panel.getAttribute('aria-labelledby')?.split(/\s+/).includes(tab.id));
    const active = document.activeElement;
    return {
      expanded: disclosure.getAttribute('aria-expanded') === 'true',
      rows: [...document.querySelectorAll('#accordion [aria-expanded=true]')].map(item => item.textContent.trim()),
      selected: tabs.find(tab => tab.getAttribute('aria-selected') === 'true')?.textContent.trim() ?? '',
      focus: active === document.body ? '' :
        active.id && !active.id.startsWith('react-aria') ? active.id : active.textContent.trim(),
      events: window.fixture.events,
      parts: {
        disclosure: [expanded(disclosure), exposed(body) && body.matches('[role=group]'), exposed(body.querySelector('#inside'))],
        geometry: [document.querySelector('#disclosure > div').getBoundingClientRect().height,
          body.getBoundingClientRect().height, accessoryRect.x - titleRect.right,
          accessoryRect.y + accessoryRect.height / 2 - titleRect.y - titleRect.height / 2],
        keys: window.fixture.expandedKeys,
        commits: window.fixture.events.filter(([family]) => family === 'accordion').map(([, keys]) => keys),
        accordion: accordion.map((title, index) => {
          const panel = controlled(title);
          const group = exposed(panel) && panel.matches('[role=group]');
          return [enabled(title), expanded(title), group, group && panel.textContent.trim() === 'Body ' + 'ABC'[index]];
        }),
        children: [exposed(panelFor(orderedTabs[0])?.querySelector('#overview-body')),
          exposed(panelFor(orderedTabs[2])?.querySelector('#history'))],
        orientation: list.getAttribute('aria-orientation') ?? 'horizontal',
        count: tabs.length,
        selectedKey: window.fixture.selectedKey,
        tabs: orderedTabs.map(tab => [enabled(tab), selected(tab), tabs.indexOf(tab), !!panelFor(tab)])
      }
    };
  });
}

async function geometry(page) {
  return page.evaluate(() => {
    const describe = element => {
      const computed = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const props = ['color', 'backgroundColor', 'fontFamily', 'fontSize', 'borderColor', 'borderTopWidth',
        'columnGap', 'paddingInlineStart', 'outlineColor', 'outlineStyle', 'transitionDuration',
        'transitionTimingFunction', 'rotate'];
      return {
        bounds: [rect.x, rect.y, rect.width, rect.height].map(value => Math.round(value * 100) / 100),
        ...Object.fromEntries(props.map(property => [property, computed[property]]))
      };
    };
    return {
      disclosure: describe(document.querySelector('#disclosure > div')),
      trigger: describe(document.querySelector('#disclosure [aria-expanded]')),
      chevron: describe(document.querySelector('#disclosure svg')),
      panel: describe(document.querySelector('#disclosure [role=group]')),
      tabList: describe(document.querySelector('#tabs [role=tablist]')),
      tab: describe(document.querySelector('#tabs [aria-selected=true]')),
      indicator: describe(document.querySelector('#tabs [role=tab][aria-selected=true] > div'))
    };
  });
}

async function captureDefault(page, theme) {
  const trace = {};
  const button = page.getByRole('button', {name: 'Settings'});
  const capture = async step => sample(page, trace, step);
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().map(animation =>
    animation.finished.catch(() => {}))));
  const screenshot = step => page.screenshot({path: join(output, theme + '-' + step + '.png')});
  const styles = {idle: await geometry(page)};
  await capture('initial');
  await screenshot('idle');
  await button.hover();
  await settle();
  styles.hover = await geometry(page);
  await screenshot('hover');
  await page.mouse.down();
  await capture('disclosure-mouse-down');
  await settle();
  styles.pressed = await geometry(page);
  await screenshot('pressed');
  await page.mouse.move(500, 40);
  await page.mouse.up();
  await capture('disclosure-mouse-cancel');
  await button.click();
  await capture('disclosure-mouse-release');
  await settle();
  await capture('disclosure-open-settled');
  styles.expanded = await geometry(page);
  await screenshot('expanded');
  await page.locator('#inside').focus();
  await capture('disclosure-open-child-focused');
  await page.evaluate(() => window.fixture.open(false));
  await settle();
  await capture('disclosure-host-collapse');
  await page.locator('#before').focus();
  await page.keyboard.press('Tab');
  await settle();
  styles.focus = await geometry(page);
  await screenshot('focus');
  await page.keyboard.down('Enter');
  await capture('disclosure-enter-down');
  await page.keyboard.down('Enter');
  await capture('disclosure-enter-repeat');
  await page.keyboard.up('Enter');
  await capture('disclosure-enter-up');
  await page.keyboard.press('Space');
  await settle();
  await capture('disclosure-space');
  await page.locator('#sibling').click();
  await capture('disclosure-sibling');
  const first = page.getByRole('button', {name: 'Row A'});
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await capture('accordion-arrow');
  await page.keyboard.press('Enter');
  await settle();
  await capture('accordion-first');
  await page.keyboard.press('Tab');
  await capture('accordion-tab-skips-disabled');
  await page.keyboard.press('Space');
  await settle();
  await capture('accordion-third');
  const disabled = await page.getByRole('button', {name: 'Row B'}).boundingBox();
  await page.mouse.click(disabled.x + 30, disabled.y + disabled.height / 2);
  await capture('accordion-disabled-pointer');
  const overview = page.getByRole('tab', {name: 'Overview'});
  await overview.focus();
  await page.keyboard.press('ArrowRight');
  await capture('tabs-right-skips-disabled');
  await page.keyboard.press('ArrowRight');
  await capture('tabs-right-wrap');
  await page.keyboard.press('End');
  await capture('tabs-end');
  await page.keyboard.press('Tab');
  await capture('tabs-panel-child');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Home');
  await capture('tabs-home');
  await page.keyboard.press('Tab');
  await capture('tabs-panel-stop');
  await page.getByRole('tab', {name: 'History'}).hover();
  await page.mouse.down();
  await capture('tabs-mouse-down');
  await page.mouse.move(500, 40);
  await page.mouse.up();
  await capture('tabs-mouse-cancel');
  await page.evaluate(() => window.fixture.selection('a'));
  await page.evaluate(() => window.fixture.selection('c'));
  await settle();
  styles.indicatorSettled = await geometry(page);
  await screenshot('indicator-settled');
  await capture('tabs-host-selection');
  await page.evaluate(() => window.fixture.reverse());
  await capture('tabs-reorder');
  await settle();
  await page.evaluate(() => window.fixture.open(true));
  await settle();
  await page.evaluate(() => window.fixture.grow());
  styles.grown = await geometry(page);
  await screenshot('grown');
  return {trace, styles};
}

await mkdir(output, {recursive: true});
let browser;
try {
  browser = await chromium.launch({args: ['--force-color-profile=srgb', '--disable-gpu']});
  const result = {s2, browser: browser.version(), dpr: 1, cases: {}};
  result.disclosureSemantics = await disclosureSemantics(browser);
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({viewport: {width: 700, height: 680}, deviceScaleFactor: 1,
      locale: 'en-US', colorScheme});
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    await page.goto(origin);
    await page.getByRole('tab', {name: 'Overview'}).waitFor();
    result[colorScheme] = await captureDefault(page, colorScheme);
    await page.close();
  }
  for (const [name, query] of Object.entries({manual: '?manual', rtl: '?rtl', vertical: '?vertical',
    multiple: '?multiple', narrow: '?narrow', reduced: ''})) {
    const page = await browser.newPage({reducedMotion: name === 'reduced' ? 'reduce' : 'no-preference'});
    await page.goto(origin + query);
    const trace = result.cases[name] = {};
    if (name === 'narrow') {
      await page.getByRole('button', {name: /Sections/}).waitFor();
      trace.picker = await page.locator('#tabs').ariaSnapshot();
    } else if (name === 'multiple') {
      for (const row of ['Row A', 'Row C']) await page.getByRole('button', {name: row}).click();
      await sample(page, trace, 'multiple');
    } else if (name === 'reduced') {
      await page.getByRole('button', {name: 'Settings'}).click();
      trace.styles = await geometry(page);
    } else {
      await page.getByRole('tab', {name: 'Overview'}).focus();
      await page.keyboard.press(name === 'vertical' ? 'ArrowDown' : name === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
      await sample(page, trace, 'move');
      await page.keyboard.down('Space');
      await sample(page, trace, 'space-down');
      await page.keyboard.up('Space');
    }
    await page.close();
  }
  const motion = await browser.newPage();
  await motion.goto(origin);
  await motion.getByRole('tab', {name: 'Overview'}).waitFor();
  result.cases.motion = await motion.evaluate(async () => {
    const disclosure = document.querySelector('#disclosure [role=group]');
    const selection = () => document.querySelector('#tabs [aria-selected=true] > div');
    const frame = () => new Promise(requestAnimationFrame);
    const sample = async (element, property, time) => {
      await frame();
      const animation = element.getAnimations().find(a => (Array.isArray(property) ? property : [property])
        .includes(a.transitionProperty));
      if (!animation) return null;
      animation.pause();
      animation.currentTime = time;
      const bounds = element.getBoundingClientRect();
      return {time, duration: animation.effect.getTiming().duration, bounds: [bounds.x, bounds.y, bounds.width, bounds.height]};
    };
    window.fixture.open(true);
    const opening = await sample(disclosure, 'height', 60);
    window.fixture.open(false);
    const reversed = await sample(disclosure, 'height', 25);
    window.fixture.selection('c');
    const indicator = await sample(selection(), ['translate', 'width'], 60);
    window.fixture.selection('a');
    const indicatorReversed = await sample(selection(), ['translate', 'width'], 35);
    return {opening, reversed, indicator, indicatorReversed};
  });
  await motion.close();
  await writeFile(join(output, 'browser.json'), JSON.stringify(result, null, 2) + '\n');
} finally {
  await browser?.close();
  server.close();
}
