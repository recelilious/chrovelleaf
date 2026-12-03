import assert from 'node:assert/strict';
import {once} from 'node:events';
import {access, mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const here = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.argv[2] ?? here);
const output = resolve(process.argv[3] ?? join(here, 'artifacts/form-validation'));
const reader = process.argv[4] === '--reader';
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const pins = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
const expected = JSON.parse(await readFile(new URL('package-lock.json', import.meta.url)));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json')));
const versions = {};
for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately']) {
  const key = `node_modules/${name}`;
  const installed = JSON.parse(await readFile(join(dependencies, key, 'package.json')));
  assert.equal(installed.version, expected.packages[key].version);
  assert.equal(lock.packages[key].integrity, expected.packages[key].integrity);
  if (name === pins.s2.name) {
    assert.equal(installed.gitHead, pins.s2.commit);
    assert.equal(expected.packages[key].integrity, pins.s2.integrity);
  }
  versions[name] = installed.version;
}

const {outputFiles} = await build({
  absWorkingDir: here, entryPoints: ['form-validation-fixture.jsx'], outdir: output,
  nodePaths: [join(dependencies, 'node_modules')], bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const resources = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  if (path === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
      '<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Form Validation Browser Fixture</title><div id="app"></div>' +
      '<link rel="stylesheet" href="/form-validation-fixture.css">' +
      '<script type="module" src="/form-validation-fixture.js"></script>');
  } else if (resources.has(path)) {
    response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(resources.get(path));
  } else {
    response.writeHead(404).end();
  }
});
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
let context;

async function readValidationSnapshot(page, visible = false) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.getByRole('form', {name: 'Validation form'}).evaluate((form, includeVisible) => ({
    focus: document.activeElement?.form === form
      ? document.activeElement.name || document.activeElement.textContent.trim() : '',
    events: window.validationTrace,
    fields: Array.from(form.querySelectorAll('input, textarea'), input => {
      const targets = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
        .map(id => document.getElementById(id));
      return {
        name: input.name,
        value: input.value,
        required: input.required || input.getAttribute('aria-required') === 'true',
        validates: input.willValidate,
        invalid: input.getAttribute('aria-invalid') === 'true',
        describedBy: targets.map(element => element?.textContent.trim() ?? ''),
        errorMessage: input.getAttribute('aria-errormessage'),
        ...(includeVisible ? {visible: targets.filter(element => element?.checkVisibility({visibilityProperty: true}))
          .map(element => element.textContent.trim())} : {}),
      };
    }),
  }), visible);
}

async function runReader() {
  context = await chromium.launchPersistentContext(join(output, 'browser-profile'), {
    headless: false, locale: 'en-US', serviceWorkers: 'block',
    args: ['--app=' + origin, '--force-renderer-accessibility=complete', '--disable-gpu'],
  });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = context.pages()[0];
  await page.goto(origin + '/?reader');
  await page.getByRole('textbox', {name: 'Title', exact: true}).waitFor();
  const browserVersion = context.browser().version();
  assert.equal(browserVersion, '141.0.7390.37');
  const cdp = await context.browser().newBrowserCDPSession();
  const {processInfo} = await cdp.send('SystemInfo.getProcessInfo');
  const processId = processInfo.find(info => info.type === 'browser')?.id;
  assert(processId);
  console.log(JSON.stringify({event: 'browser-ready', browserVersion, versions, processId, upstream: pins.s2.commit}));
  const limit = Date.now() + 70_000;
  const stateFile = join(output, 'browser-state.json');
  while (Date.now() < limit) {
    if (await access(join(output, 'form-stop')).then(() => true, () => false)) return;
    const state = await readValidationSnapshot(page, true);
    await writeFile(stateFile + '.next', JSON.stringify({...state, ms: Date.now()}));
    await rename(stateFile + '.next', stateFile);
    await sleep(75);
  }
  assert.fail('The isolated desktop runner did not finish the browser Form sequence.');
}

async function runDirected() {
  browser = await chromium.launch({headless: true});
  const page = await browser.newPage({locale: 'en-US', viewport: {width: 800, height: 680}});
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const click = name => page.getByRole('button', {name, exact: true}).click();
  const title = page.getByRole('textbox', {name: 'Title', exact: true});
  const notes = page.getByRole('textbox', {name: 'Notes', exact: true});
  const snapshot = () => readValidationSnapshot(page);

  await page.goto(origin);
  const native = {initial: await snapshot()};
  await title.press('A');
  assert.equal(await title.inputValue(), 'A');
  await title.press('Backspace');
  await notes.focus();
  native.returnedToInitial = await snapshot();
  await click('Submit');
  native.empty = await snapshot();
  await title.fill('Atlas');
  native.typing = await snapshot();
  await notes.focus();
  native.blurred = await snapshot();
  await click('Submit');
  native.second = await snapshot();
  await notes.fill('Routes');
  await click('Submit');
  native.valid = await snapshot();
  await click('Reject title');
  native.server = await snapshot();
  const original = await title.inputValue();
  await title.fill('Temporary title');
  await title.fill(original);
  await notes.focus();
  native.returnedToServerValue = await snapshot();
  await title.fill('Atlas revised');
  native.typingServer = await snapshot();
  await notes.focus();
  native.correctedServer = await snapshot();
  await click('Reject title');
  await title.fill('Atlas final');
  await title.press('Enter');
  native.enter = await snapshot();
  await click('Reset');
  native.reset = await snapshot();

  const constraints = {};
  for (const kind of ['optional', 'disabled', 'readonly']) {
    const change = () => page.evaluate(kind => window.setValidationConstraint(kind), kind);
    await page.goto(origin);
    await title.waitFor();
    await change();
    await click('Submit');
    const initial = await snapshot();
    await page.goto(origin);
    await click('Submit');
    await change();
    constraints[kind] = {initial, shown: await snapshot()};
  }

  await page.goto(origin + '/?mode=aria');
  const aria = {initial: await snapshot()};
  await click('Submit');
  aria.empty = await snapshot();
  await click('Reject title');
  await click('Submit');
  aria.server = await snapshot();
  await writeFile(join(output, 'reference.json'), JSON.stringify({browser: browser.version(), versions, native, aria, constraints}, null, 2) + '\n');
  assert.equal(native.empty.focus, 'title');
  assert.equal(native.second.focus, 'notes');
  assert.equal(native.valid.events.at(-1)[0], 'submit');
  assert.equal(aria.empty.events.at(-1)[0], 'submit');
  const field = (snapshot, name) => snapshot.fields.find(field => field.name === name);
  assert.deepEqual(native.empty.events, [['invalid', 'title'], ['invalid', 'notes']]);
  assert.deepEqual(native.returnedToInitial.events, []);
  assert.equal(field(native.returnedToInitial, 'title').value, '');
  assert.equal(field(native.returnedToInitial, 'title').invalid, false);
  assert.deepEqual(field(native.initial, 'title').describedBy, ['Shown in your library.']);
  assert.deepEqual(field(native.empty, 'title').describedBy, ['Enter a title.']);
  assert.deepEqual(field(native.empty, 'notes').describedBy, ['Enter notes.']);
  assert.equal(field(native.typing, 'title').invalid, true);
  assert.equal(field(native.blurred, 'title').invalid, false);
  assert.equal(field(native.blurred, 'notes').invalid, true);
  assert.equal(field(native.typingServer, 'title').invalid, true);
  assert.equal(field(native.returnedToServerValue, 'title').invalid, true);
  assert.deepEqual(field(native.returnedToServerValue, 'title').describedBy, ['Already assigned.']);
  assert.equal(field(native.correctedServer, 'title').invalid, false);
  assert.equal(native.enter.focus, 'title');
  assert.equal(native.enter.events.filter(([kind]) => kind === 'submit').length, 2);
  assert.equal(field(native.enter, 'title').invalid, false);
  assert.equal(field(native.reset, 'title').invalid, false);
  assert.equal(field(aria.initial, 'title').required, true);
  assert.equal(field(aria.empty, 'title').invalid, false);
  assert.equal(field(aria.server, 'title').invalid, true);
  assert.equal(aria.server.events.at(-1)[0], 'submit');
  assert(native.empty.fields.every(item => item.errorMessage === null));
  for (const {initial, shown} of Object.values(constraints)) {
    assert.equal(initial.focus, 'notes');
    assert.equal(field(initial, 'title').invalid, false);
    assert.equal(field(shown, 'title').invalid, true);
    assert.deepEqual(field(shown, 'title').describedBy, ['Enter a title.']);
  }
  console.log(`Pinned form validation trace recorded with Chromium ${browser.version()}.`);
}

try {
  if (reader) await runReader();
  else await runDirected();
} finally {
  await context?.close();
  await browser?.close();
  server.close();
}
