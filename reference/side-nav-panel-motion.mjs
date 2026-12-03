import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const [dependencies, output, reactDependencies] = process.argv.slice(2).map(path => resolve(path));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = await json(join(dependencies, 'package-lock.json'));
const library = load(join(dependencies, 'node_modules', s2.name, 'package.json'));
assert.equal(library.version, s2.version);
assert.equal(library.gitHead, s2.commit);
assert.equal(lock.packages[`node_modules/${s2.name}`].integrity, s2.integrity);
const plugins = [];
if (reactDependencies) {
  const pinned = await json(join(here, 'side-nav-motion-react/package-lock.json'));
  const installed = await json(join(reactDependencies, 'package-lock.json'));
  assert.deepEqual(installed.packages, pinned.packages);
  const react = createRequire(join(reactDependencies, 'package.json'));
  for (const name of ['react', 'react-dom']) {
    assert.equal(react(`${name}/package.json`).version, pinned.packages[`node_modules/${name}`].version);
  }
  plugins.push({name: 'side-nav-react', setup(bundle) {
    bundle.onResolve({filter: /^react(?:-dom)?(?:\/.*)?$/}, ({path}) => ({path: react.resolve(path)}));
  }});
}

const entry = 'side-nav-panel-motion-fixture';
const {outputFiles} = await build({
  absWorkingDir: here, entryPoints: [entry + '.jsx'], outdir: output, target: 'chrome141',
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')], plugins,
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><style>body{margin:0}.motion-panel{width:232px}</style><link rel="stylesheet" href="/${entry}.css"><div id="app"></div><script type="module" src="/${entry}.js"></script>`;
const server = createServer((request, response) => {
  if (request.url === '/') response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  else if (files.has(request.url)) response.writeHead(200, {
    'Content-Type': request.url.endsWith('.css') ? 'text/css' : 'text/javascript',
  }).end(files.get(request.url));
  else response.writeHead(404).end();
});

async function trace(page, collapsed, reverseAt) {
  const panel = page.getByRole('region', {name: 'Workspace panel'});
  const footer = panel.getByRole('button', {name: /side panel/});
  const label = collapsed ? 'Expand side panel' : 'Collapse side panel';
  if (await footer.getAttribute('aria-label') !== label) await footer.click();
  try {
    await page.waitForFunction(expected => {
      const panel = document.querySelector('[aria-label="Workspace panel"]');
      return panel.getBoundingClientRect().width === (expected ? 42 : 232)
        && panel.hasAttribute('data-side-panel-collapsed') === expected
        && !document.documentElement.matches(':active-view-transition');
    }, collapsed, {timeout: 6000});
  } catch (error) {
    const state = await panel.evaluate(node => ({width: node.getBoundingClientRect().width,
      rail: node.getAttribute('data-side-panel-collapsed'), events: window.sideNavMotion.events}));
    throw new Error(`Panel did not settle to collapsed=${collapsed}: ${JSON.stringify(state)}`, {cause: error});
  }
  await footer.focus();
  return panel.evaluate((panel, reverseAt) => new Promise(resolve => {
    const footer = panel.querySelector('button[aria-label$="side panel"]');
    const transitions = [];
    const samples = [];
    const actions = [];
    const type = (event) => {
      if (event.target === panel && event.propertyName === 'width') {
        transitions.push({type: event.type, time: performance.now() - start, active: event.elapsedTime * 1000});
      }
    };
    const names = ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel'];
    for (const name of names) panel.addEventListener(name, type);
    const measurement = element => {
      const {x, y, width, height} = element.getBoundingClientRect();
      return {x, y, width, height};
    };
    const sample = now => {
      const time = now - start;
      const rows = [...panel.querySelectorAll('[role="row"][data-key]')].map(row => ({
        key: row.dataset.key, current: row.hasAttribute('data-current'), ...measurement(row),
      }));
      const headers = [...panel.querySelectorAll('[data-motion-header]')].flatMap(label =>
        label.getClientRects().length ? [{text: label.textContent, ...measurement(label.parentElement)}] : []);
      const animations = document.getAnimations().flatMap(animation => {
        const effect = animation.effect;
        const pseudo = effect?.pseudoElement;
        if (!pseudo?.includes('view-transition')) return [];
        const {delay, duration, easing} = effect.getTiming();
        const {opacity, transform, width, height} = getComputedStyle(effect.target, pseudo);
        return [{pseudo, delay, duration, easing, opacity, transform, width, height,
          localTime: animation.currentTime, cssCurve: getComputedStyle(effect.target, pseudo).animationTimingFunction}];
      });
      const home = rows.find(row => row.key === 'home');
      const hit = home ? document.elementFromPoint(home.x + 20, home.y + 16)
        ?.closest('[role="row"]')?.dataset.key : null;
      samples.push({time, width: panel.getBoundingClientRect().width, hit,
        route: window.sideNavMotion.route,
        rail: panel.hasAttribute('data-side-panel-collapsed'), focus: document.activeElement === footer,
        viewTransition: document.documentElement.matches(':active-view-transition'), rows, headers, animations});
      if (time >= 700) {
        for (const name of names) panel.removeEventListener(name, type);
        resolve({actions, transitions, samples});
        return;
      }
      requestAnimationFrame(sample);
    };
    const click = () => { actions.push(performance.now() - start); footer.click(); };
    const start = performance.now();
    sample(start);
    click();
    if (reverseAt !== null) setTimeout(click, reverseAt);
  }), reverseAt);
}

await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const report = {upstream: s2, chromium: browser.version(), sampling: 'requestAnimationFrame (software)',
    profiles: {}};
  for (const colorScheme of ['light', 'dark']) {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const context = await browser.newContext({viewport: {width: 640, height: 560}, deviceScaleFactor: 1,
        locale: 'en-US', colorScheme, reducedMotion});
      try {
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin);
        const feature = await page.evaluate(() => window.sideNavMotion);
        const cases = {};
        for (const [name, collapsed, reverseAt] of [
          ['collapse', false, null], ['expand', true, null],
          ['reverse-width', true, 80], ['reverse-content', true, 295],
        ]) {
          cases[name] = await trace(page, collapsed, reverseAt);
          assert.equal(cases[name].samples.at(-1).width, reverseAt === null && collapsed ? 232 : 42, name);
        }
        assert.equal(cases.expand.samples.at(-1).width, 232);
        assert.equal(cases.collapse.samples.at(-1).width, 42);
        assert.equal(cases['reverse-width'].samples.at(-1).width, 42);
        assert(cases.expand.samples.at(-1).focus);
        await trace(page, true, null);
        await page.getByRole('link', {name: 'Settings', exact: true}).click();
        const route = await page.evaluate(() => window.sideNavMotion.events.filter(event => event.kind === 'route'));
        assert.deepEqual(route.map(event => event.value), ['#settings']);
        assert.deepEqual(errors, []);
        report.profiles[`${colorScheme}-${reducedMotion}`] = {react: feature.react,
          viewTransitions: feature.viewTransitions, cases, selected: route[0].value};
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(output, 'reference.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Captured locked S2 SideNavPanel stages in Chromium ${report.chromium}.`);
} finally {
  await browser?.close();
  server.close();
}
