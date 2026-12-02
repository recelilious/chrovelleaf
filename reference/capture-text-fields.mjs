import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {platform, release} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const directory = fileURLToPath(new URL('.', import.meta.url));
const verify = process.argv[2] === '--verify';
const output = resolve(process.argv[verify ? 3 : 2] ?? join(directory, 'artifacts/text-fields'));
const pins = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
const lock = JSON.parse(await readFile(new URL('package-lock.json', import.meta.url)));
const spectrum = lock.packages['node_modules/' + pins.s2.name];
assert.equal(spectrum.version, pins.s2.version);
assert.equal(spectrum.resolved, pins.s2.tarball);
assert.equal(spectrum.integrity, pins.s2.integrity);
const installed = JSON.parse(await readFile(new URL('node_modules/@react-spectrum/s2/package.json', import.meta.url)));
assert.equal(installed.version, pins.s2.version);
assert.equal(installed.gitHead, pins.s2.commit);

const bundle = await build({
  absWorkingDir: directory,
  entryPoints: ['text-fields-fixture.jsx'],
  outdir: output,
  bundle: true,
  write: false,
  format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
  target: 'chrome141'
});
const resources = new Map(bundle.outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8">' +
  '<link rel="stylesheet" href="/text-fields-fixture.css"><div id="app"></div>' +
  '<script type="module" src="/text-fields-fixture.js"></script></html>';
const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  } else if (resources.has(request.url)) {
    response.writeHead(200, {'Content-Type': request.url.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(resources.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const inspect = locator => locator.evaluate(input => {
  const group = input.closest('[role="group"]') ?? input.parentElement;
  const box = group.getBoundingClientRect();
  const style = getComputedStyle(group);
  const text = getComputedStyle(input);
  const describedBy = (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  return {
    box: [box.x, box.y, box.width, box.height],
    radius: style.borderTopLeftRadius,
    surface: style.backgroundColor,
    border: style.borderTopColor,
    outlineWidth: style.outlineWidth,
    outlineStyle: style.outlineStyle,
    font: text.fontFamily,
    fontSize: text.fontSize,
    lineHeight: text.lineHeight,
    placeholder: input.placeholder,
    disabled: input.disabled,
    readOnly: input.readOnly,
    required: input.required,
    invalid: input.getAttribute('aria-invalid') === 'true',
    description: describedBy.map(id => document.getElementById(id)?.textContent.trim() ?? '')
  };
});
const selection = input => input.evaluate(el => [el.selectionStart, el.selectionEnd, el.value]);
const readEvents = page => page.evaluate(() => window.fieldEvents.slice());
const settle = page => page.waitForTimeout(180);
const observations = {};
const form = {};
let browser;
try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: {width: 800, height: 680}, deviceScaleFactor: 2, locale: 'en-US', colorScheme: theme,
      permissions: ['clipboard-read', 'clipboard-write']
    });
    const errors = [];
    await context.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    const title = page.locator('input[name=title]:not([type=hidden])');
    const notes = page.locator('textarea[name=notes]');
    const query = page.locator('input[name=query]');
    const clear = page.getByRole('button', {name: 'Clear search'});
    await title.waitFor();
    await settle(page);
    const readMatrix = async () => {
      const matrix = {};
      for (const size of ['S', 'M', 'L', 'XL']) {
        matrix[size] = await inspect(page.locator('.case[data-size="' + size + '"] input'));
      }
      return matrix;
    };
    const matrix = await readMatrix();
    const result = {title: await inspect(title), notes: await inspect(notes),
      search: await inspect(query), matrix};
    assert.equal(result.title.placeholder, 'Add a title');
    assert.deepEqual(result.title.description, ['Shown in your library']);
    assert.equal(await clear.count(), 1);
    assert.equal(await clear.getAttribute('tabindex'), '-1');
    await page.screenshot({path: join(output, 'browser-' + theme + '-idle.png')});

    for (const [state, code] of [['invalid-top', 1], ['disabled-side', 2]]) {
      await page.evaluate(code => window.setMatrixState(code), code);
      await page.locator('.matrix[data-state="' + code + '"]').waitFor();
      await settle(page);
      result[state] = await readMatrix();
      await page.screenshot({path: join(output, 'browser-' + theme + '-' + state + '.png')});
    }
    await page.evaluate(() => window.setMatrixState(0));
    await page.evaluate(() => window.selectReadOnly(true));
    await page.waitForFunction(() => document.querySelector('input[name=query]').readOnly);
    await settle(page);
    result.searchReadOnly = await inspect(query);
    await page.screenshot({path: join(output, 'browser-' + theme + '-readonly.png')});
    await page.evaluate(() => window.selectReadOnly(false));
    await page.waitForFunction(() => !document.querySelector('input[name=query]').readOnly);

    await title.hover();
    await settle(page);
    result.hover = await inspect(title);
    await page.screenshot({path: join(output, 'browser-' + theme + '-hover.png')});
    await page.mouse.move(780, 620);
    await settle(page);
    await page.keyboard.press('Tab');
    assert.equal(await title.evaluate(el => el === document.activeElement), true);
    await settle(page);
    result.keyboardFocus = await inspect(title);
    await page.screenshot({path: join(output, 'browser-' + theme + '-focus.png')});
    await page.keyboard.press('Enter');
    await settle(page);
    result.validation = await inspect(title);
    assert(result.validation.invalid);
    assert.deepEqual(result.validation.description, ['Enter a title.']);
    assert.equal(await title.evaluate(el => el === document.activeElement), true);
    form[theme] = {
      invalid: result.validation.invalid,
      focused: await title.evaluate(el => el === document.activeElement ? el.name : ''),
      emptySubmissions: (await readEvents(page)).filter(([event]) => event === 'form-submit').length,
    };
    await page.screenshot({path: join(output, 'browser-' + theme + '-invalid.png')});

    await title.fill('Alpha Beta');
    await page.keyboard.press('End');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    result.wordSelection = await selection(title);
    assert.deepEqual(result.wordSelection, [6, 10, 'Alpha Beta']);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('End');
    await page.keyboard.press('Space');
    await page.keyboard.press('Control+v');
    assert.deepEqual(await selection(title), [15, 15, 'Alpha Beta Beta']);
    await page.keyboard.press('Control+z');
    assert.equal((await selection(title))[2], 'Alpha Beta ');
    await page.keyboard.press('Control+Shift+z');
    assert.equal((await selection(title))[2], 'Alpha Beta Beta');
    const titleBox = await title.boundingBox();
    await page.mouse.move(titleBox.x + 70, titleBox.y + titleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(titleBox.x + 2, titleBox.y + titleBox.height / 2, {steps: 4});
    await page.mouse.up();
    const drag = await selection(title);
    assert(drag[1] > drag[0]);
    result.dragSelection = drag;
    await settle(page);
    await page.screenshot({path: join(output, 'browser-' + theme + '-selection.png')});
    const beforeTitleEnter = (await readEvents(page)).length;
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    const formSubmission = ['form-submit', [
      ['title', 'Alpha Beta Beta'], ['notes', 'First line\nSecond line'], ['query', 'maps'], ['title', 'original']
    ]];
    const titleEnterEvents = (await readEvents(page)).slice(beforeTitleEnter);
    assert.deepEqual(titleEnterEvents, [formSubmission, formSubmission]);
    result.titleEnterEvents = titleEnterEvents.map(([event]) => event);
    form[theme].submissions = titleEnterEvents.map(([, data]) => data);
    await notes.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('第三行');
    assert.equal(await notes.inputValue(), 'First line\nSecond line\n第三行');
    await notes.fill(Array.from({length: 18}, (_, i) => 'Line ' + (i + 1)).join('\n'));
    await page.keyboard.press('Control+End');
    result.areaScrolls = await notes.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollTop > 0);
    assert(result.areaScrolls);

    await query.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual((await readEvents(page)).at(-1), ['search-submit', 'maps']);
    result.searchModifiers = {};
    for (const withKeys of [
      'Shift', 'Control', 'Alt', 'Meta',
      'Control+Shift', 'Alt+Shift', 'Meta+Shift', 'Control+Alt', 'Control+Meta', 'Alt+Meta',
      'Control+Alt+Shift', 'Control+Meta+Shift', 'Alt+Meta+Shift', 'Control+Alt+Meta',
      'Control+Alt+Meta+Shift'
    ]) {
      for (const key of ['Enter', 'Escape']) {
        const chord = withKeys + '+' + key;
        await query.fill('maps');
        const beforeChord = (await readEvents(page)).length;
        await page.keyboard.press(chord);
        result.searchModifiers[chord] = {
          value: await query.inputValue(),
          events: (await readEvents(page)).slice(beforeChord).map(([event]) => event)
        };
        assert.deepEqual(result.searchModifiers[chord], key === 'Escape'
          ? {value: '', events: ['search-edit']}
          : {value: 'maps', events: withKeys === 'Shift' ? ['form-submit'] : []}, chord);
      }
    }
    await query.fill('maps');

    const button = await clear.boundingBox();
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down();
    await page.mouse.move(780, 620);
    await page.mouse.up();
    assert.equal(await query.inputValue(), 'maps');
    await clear.click();
    assert.deepEqual((await readEvents(page)).slice(-2), [['search-edit', ''], ['search-clear']]);
    assert(await query.evaluate(el => el === document.activeElement));
    assert.equal(await clear.count(), 0);
    await page.keyboard.insertText('nearby');
    await page.keyboard.press('Escape');
    assert.deepEqual((await readEvents(page)).slice(-2), [['search-edit', ''], ['search-clear']]);

    await page.keyboard.insertText('fixed');
    await page.evaluate(() => window.selectReadOnly(true));
    await page.waitForFunction(() => document.querySelector('input[name=query]').readOnly);
    assert.equal(await clear.count(), 0);
    await query.focus();
    await query.selectText();
    assert.deepEqual(await selection(query), [0, 5, 'fixed']);
    const previous = await readEvents(page);
    for (const key of ['Control+x', 'Control+v', 'Enter', 'Escape']) await page.keyboard.press(key);
    await page.keyboard.insertText('x');
    const readOnlyEvents = (await readEvents(page)).slice(previous.length);
    assert.deepEqual(readOnlyEvents.map(([event]) => event), ['form-submit']);
    result.readOnlyEvents = readOnlyEvents.map(([event]) => event);
    assert.equal(await query.inputValue(), 'fixed');
    await settle(page);
    result.readOnly = await inspect(query);

    await page.evaluate(() => window.selectReadOnly(false));
    await page.waitForFunction(() => !document.querySelector('input[name=query]').readOnly);
    await query.fill('');
    const cdp = await context.newCDPSession(page);
    const eventIndex = (await readEvents(page)).length;
    await cdp.send('Input.imeSetComposition', {text: 'にほん', selectionStart: 3, selectionEnd: 3});
    result.referencePreedit = {
      visibleValue: await query.inputValue(),
      editEvents: (await readEvents(page)).slice(eventIndex)
    };
    const beforeEnter = (await readEvents(page)).length;
    await page.keyboard.press('Enter');
    result.referenceCompositionEnter = (await readEvents(page)).slice(beforeEnter);
    assert(!result.referenceCompositionEnter.some(([event]) => event === 'search-submit'));
    result.referenceCompositionEnter = result.referenceCompositionEnter.map(([event]) => event);
    await cdp.send('Input.insertText', {text: '日本'});
    assert.equal(await query.inputValue(), '日本');
    result.referenceCommit = (await readEvents(page)).at(-1);
    await page.getByRole('button', {name: 'Reset'}).click();
    assert.equal(await query.inputValue(), 'maps');
    assert.equal(await title.inputValue(), '');
    form[theme].reset = [await title.inputValue(), await query.inputValue()];
    assert.deepEqual(errors, []);
    observations[theme] = result;
    await context.close();
  }

  const record = {
    upstream: pins.s2.commit,
    browser: browser.version(),
    platform: platform(),
    release: release(),
    logicalViewport: [800, 680],
    scale: 2,
    observations,
    form
  };
  await writeFile(join(output, 'browser.json'), JSON.stringify(record, null, 2) + '\n');
  if (verify) {
    const expected = JSON.parse(await readFile(new URL('../research/text-fields-browser.json', import.meta.url)));
    assert.deepEqual(record.observations, expected.observations);
    assert.equal(record.browser, expected.browser);
    assert.equal(record.upstream, expected.upstream);
  }
  console.log('Text field browser checks passed: ' + output);
} finally {
  await browser?.close();
  server.close();
}
