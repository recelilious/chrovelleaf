import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.argv[2] ?? dir);
const output = resolve(process.argv[3] ?? join(dir, 'artifacts/ime-editors'));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const pins = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json')));
const srcLock = JSON.parse(await readFile(new URL('package-lock.json', import.meta.url)));
for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately']) {
  const key = 'node_modules/' + name;
  const installed = JSON.parse(await readFile(join(dependencies, key, 'package.json')));
  assert.equal(installed.version, srcLock.packages[key].version);
  assert.equal(lock.packages[key].integrity, srcLock.packages[key].integrity);
  if (name === pins.s2.name) {
    assert.equal(srcLock.packages[key].integrity, pins.s2.integrity);
    assert.equal(installed.gitHead, pins.s2.commit);
  }
}
const {outputFiles} = await build({
  absWorkingDir: dir, entryPoints: ['text-fields-fixture.jsx'], outdir: output,
  nodePaths: [join(dependencies, 'node_modules')], bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const resources = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
      '<!doctype html><html lang="en-US"><meta charset="utf-8"><div id="app"></div>' +
      '<link rel="stylesheet" href="/text-fields-fixture.css">' +
      '<script type="module" src="/text-fields-fixture.js"></script>');
  } else if (resources.has(request.url)) {
    response.writeHead(200, {'Content-Type': request.url.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(resources.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({headless: true});
  const page = await browser.newPage({locale: 'en-US', viewport: {width: 800, height: 680}});
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(origin);
  const title = page.locator('input[name=title]:not([type=hidden])');
  const notes = page.locator('textarea[name=notes]');
  const cdp = await page.context().newCDPSession(page);
  const composition = text => cdp.send('Input.imeSetComposition',
    {text, selectionStart: text.length, selectionEnd: text.length});
  const tall = Array.from({length: 12}, (_, i) => 'Line ' + String(i).padStart(2, '0') + ' atlas row').join('\n');
  const cases = [
    ['single', title, 'Atlas seed', 5],
    ['newline', notes, 'first line\nsecond row\nthird line', 17],
    ['wrapped', notes, 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima', 47],
    ['scrolled', notes, tall, tall.lastIndexOf(' atlas') + 6],
  ];
  const result = [];
  for (const [name, editor, seed, offset] of cases) {
    const snapshot = () => editor.evaluate(element => ({
      value: element.value, caret: [element.selectionStart, element.selectionEnd],
      focused: document.activeElement === element, scrollTop: element.scrollTop,
      events: window.fieldEvents.slice(),
    }));
    const reset = async () => {
      await editor.fill(seed);
      await editor.evaluate((element, {name, offset}) => {
        if (element.tagName === 'TEXTAREA') {
          element.style.width = '290px';
          element.style.maxHeight = '85px';
          element.style.overflowY = 'auto';
        }
        element.setSelectionRange(offset, offset);
        if (name === 'scrolled') element.scrollTop = element.scrollHeight;
        window.fieldEvents.length = 0;
      }, {name, offset});
      const state = await snapshot();
      assert.deepEqual(state.caret, [offset, offset]);
      assert(state.focused);
      if (name === 'scrolled') assert(state.scrollTop > 0);
      return state;
    };
    const baseline = await reset();
    await composition('shijie');
    const preedit = await snapshot();
    await composition('');
    const canceled = await snapshot();
    assert.equal(canceled.value, seed);
    assert.deepEqual(canceled.caret, [offset, offset]);
    assert(canceled.focused);
    await reset();
    await composition('nihao');
    await page.keyboard.press('Enter');
    const injectedEnter = await snapshot();
    await composition('');
    await reset();
    await composition('nihao');
    await cdp.send('Input.insertText', {text: '你好'});
    const commit = await snapshot();
    assert.equal(commit.value, seed.slice(0, offset) + '你好' + seed.slice(offset));
    assert.deepEqual(commit.caret, [offset + 2, offset + 2]);
    assert(commit.focused);
    await page.keyboard.press('Enter');
    const plainEnter = await snapshot();
    if (editor === title) assert(plainEnter.events.some(([event]) => event === 'form-submit'));
    else assert.equal(plainEnter.value, commit.value.slice(0, offset + 2) + '\n' + commit.value.slice(offset + 2));
    result.push({name, baseline, preedit, canceled, injectedEnter, commit, plainEnter});
  }
  await mkdir(output, {recursive: true});
  await writeFile(join(output, 'browser.json'), JSON.stringify({
    chromium: browser.version(), upstream: pins.s2.commit, input: 'Chromium DevTools Protocol', cases: result,
  }, null, 2) + '\n');
  console.log('Recorded pinned Chromium editor composition and Return.');
} finally {
  await browser?.close();
  server.close();
}
