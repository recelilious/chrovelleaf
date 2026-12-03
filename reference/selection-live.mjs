import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const [outputArg, app, capture] = process.argv.slice(2);
const referenceOnly = app === '--reference-only';
assert(outputArg && (referenceOnly ? !capture : Boolean(app) === Boolean(capture)),
  'Usage: node reference/selection-live.mjs OUTPUT [--reference-only | PACKAGED_EXE DXGI_CAPTURE_EXE]');
const output = resolve(outputArg);
const fixture = fileURLToPath(new URL('.', import.meta.url));
const readJson = async name => JSON.parse(await readFile(join(fixture, name), 'utf8'));
const {s2} = await readJson('../research/upstreams.json');
const npm = (await readJson('package-lock.json')).packages;
const pinned = npm['node_modules/' + s2.name];
assert.equal(pinned.version, s2.version);
assert.equal(pinned.resolved, s2.tarball);
assert.equal(pinned.integrity, s2.integrity);
assert.equal((await readJson('node_modules/' + s2.name + '/package.json')).gitHead, s2.commit);
for (const name of ['react-aria', 'react-aria-components', 'react-stately']) {
  assert.equal((await readJson('node_modules/' + name + '/package.json')).version, npm['node_modules/' + name].version);
}

function schedule() {
  const steps = [];
  const cases = [];
  for (const rtl of [false, true]) {
    for (const checked of [false, true]) {
      for (const kind of ['fast', 'slow', 'reduced', 'commit']) {
        const span = kind === 'fast' ? 50 : kind === 'slow' ? 100 : 75;
        const caseSteps = [[90, 'reset'], [180, 'enter'], [50, 'down']];
        if (kind === 'commit') {
          caseSteps.push([span, 'up-inside']);
        } else if (kind === 'reduced') {
          // Give the projected desktop time to show the drag-exit marker before
          // the release replaces it. The first captured exit is still checked.
          caseSteps.push([span, 'reduce'], [55, 'exit'], [70, 'up-outside']);
        } else {
          caseSteps.push([span, 'exit'], [kind === 'fast' ? 90 : 85, 'enter'],
            [185, 'exit'], [190, 'up-outside']);
        }
        caseSteps.push([230, 'observe'], [30, 'exit']);
        const first = steps.length + 1;
        steps.push(...caseSteps.map(([wait, action]) => ({wait, action, rtl, checked})));
        cases.push({rtl, checked, kind, first, last: steps.length});
      }
    }
  }
  return {steps, cases};
}

const {outputFiles} = await build({
  absWorkingDir: fixture, entryPoints: ['selection-fixture.jsx'], outdir: output,
  bundle: true, write: false, define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8">
<title>Spectrum Switch live reference</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/selection-fixture.css">
<style>body { margin: 0; background: white; } * { font-family: Arial, sans-serif !important; }</style>
<div id="app"></div><script src="/selection-fixture.js"></script>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
  else if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css')
    ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else response.writeHead(404).end();
});
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const url = rtl => `${origin}/?live&dir=${rtl ? 'rtl' : 'ltr'}`;
const rgb = step => [0, 4, 8].map(shift => 12 + ((step >> shift) & 15) * 16);
const browserArgs = ['--force-color-profile=srgb', '--disable-gpu'];
let browser;

const thumb = page => page.locator('#live-switch label > div:last-of-type > div > div');
async function seek(page, time) {
  return thumb(page).evaluate(async (handle, time) => {
    void getComputedStyle(handle).transform;
    const animation = handle.getAnimations().find(item => item.transitionProperty === 'transform');
    if (!animation) throw new Error('Expected an active Switch transform transition');
    animation.pause();
    animation.currentTime = time === 'midpoint' ? animation.effect.getTiming().duration / 2 : time;
    await animation.ready;
    const bounds = handle.getBoundingClientRect();
    return [animation.effect.getTiming().duration, bounds.width];
  }, time);
}

async function oracle(page) {
  const rows = [];
  for (const rtl of [false, true]) {
    for (const checked of [false, true]) {
      for (const at of [50, 100]) {
        await page.goto(url(rtl));
        await thumb(page).waitFor();
        await page.evaluate(checked => {
          window.setMotion(checked);
          const handle = document.querySelector('#live-switch label > div:last-of-type > div > div');
          void getComputedStyle(handle).transform;
          for (const animation of handle.getAnimations()) animation.finish();
        }, checked);
        const inside = rtl ? 112 : 208;
        await page.mouse.move(inside, 48);
        await page.mouse.down();
        const [duration, pressed] = await seek(page, at);
        assert.equal(duration, 150);
        await page.mouse.move(20, 100);
        const [releasing, handoff] = await seek(page, 0);
        const [, middle] = await seek(page, 'midpoint');
        await page.mouse.move(inside, 48);
        const [reentry, secondHandoff] = await seek(page, 0);
        const [, secondMiddle] = await seek(page, 'midpoint');
        const [, endpoint] = await seek(page, reentry);
        assert(releasing > 0 && releasing < 150 && reentry > 0 && reentry < 150);
        assert(Math.abs(pressed - handoff) < 0.02 && Math.abs(middle - secondHandoff) < 0.02);
        await page.mouse.move(20, 100);
        const [fullRelease, releaseMidpoint] = await seek(page, 'midpoint');
        const [, resting] = await seek(page, fullRelease);
        assert.equal(fullRelease, 150);
        await page.mouse.up();
        assert.equal(await page.locator('#live-switch input').isChecked(), checked);
        rows.push([rtl, checked, at, releasing, pressed, middle, reentry, secondMiddle, endpoint, releaseMidpoint, resting]);
      }
    }
  }
  return ['rtl\tchecked\tinterrupt_ms\treverse_ms\tinterrupted_width\treverse_mid_width\treentry_ms\treentry_mid_width\tpressed_width\tfull_release_mid_width\trest_width',
    ...rows.map(row => row.map((value, i) => i < 3 ? value : value.toFixed(4)).join('\t'))].join('\n') + '\n';
}

async function referenceLive(page, context, {steps, cases}) {
  const session = await context.newCDPSession(page);
  const frames = [];
  const stamps = [];
  session.on('Page.screencastFrame', frame => {
    void session.send('Page.screencastFrameAck', {sessionId: frame.sessionId}).catch(() => {});
    frames.push(frame.data);
    stamps.push(frame.metadata.timestamp);
  });
  await session.send('Page.startScreencast', {format: 'png', everyNthFrame: 1});
  let rtl;
  let reduced = false;
  const events = [];
  const started = performance.now();
  for (const [i, step] of steps.entries()) {
    if (step.rtl !== rtl) {
      rtl = step.rtl;
      await page.goto(url(rtl));
      await thumb(page).waitFor();
    }
    await wait(step.wait);
    const dispatched = performance.now() - started;
    const inside = rtl ? 112 : 208;
    if (step.action === 'reset') {
      if (reduced) await page.emulateMedia({reducedMotion: 'no-preference'});
      reduced = false;
      await page.evaluate(checked => window.setMotion(checked), step.checked);
    } else if (step.action === 'reduce') {
      await page.emulateMedia({reducedMotion: 'reduce'});
      reduced = true;
    } else if (step.action === 'enter' || step.action === 'exit') {
      await page.mouse.move(...(step.action === 'enter' ? [inside, 48] : [20, 100]));
    } else if (step.action === 'down') {
      await page.mouse.down();
    } else if (step.action.startsWith('up-')) {
      await page.mouse.up();
    }
    const state = await page.evaluate(channels => {
      document.querySelector('#phase').style.backgroundColor = 'rgb(' + channels.join(',') + ')';
      return {checked: document.querySelector('#live-switch input').checked,
        activations: window.selectionChanges.length};
    }, rgb(i + 1));
    events.push({step: i + 1, elapsedMs: dispatched, ...state});
  }
  await wait(300);
  await session.send('Page.stopScreencast');
  await session.detach();
  assert(stamps.every(Number.isFinite) && frames.length > cases.length * 10, 'Missing browser frames');
  await Promise.all([
    writeFile(join(output, 'browser.json'), JSON.stringify({source: 'headed Chromium CDP screencast',
      input: 'Playwright Mouse', version: browser.version(), dpr: 1, viewport: page.viewportSize(), stamps, events}, null, 2)),
    writeFile(join(output, 'browser-frames.json'), JSON.stringify(frames))
  ]);
}

async function nativeLive(trace) {
  const directory = join(output, 'native');
  await mkdir(directory);
  await writeFile(join(directory, 'schedule.tsv'), 'wait_ms\taction\trtl\tchecked\n'
    + trace.steps.map(({wait, action, rtl, checked}) => [wait, action, rtl, checked].join('\t')).join('\n') + '\n');
  const native = spawn(resolve(app), ['--live-switch', directory], {
    stdio: 'inherit', windowsHide: true, env: {...process.env, SLINT_SCALE_FACTOR: '1'}
  });
  const observer = spawn(resolve(capture), ['switch-crops', directory], {
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true
  });
  let outputJson = '';
  observer.stdout.setEncoding('utf8');
  observer.stdout.on('data', chunk => { outputJson += chunk; });
  try {
    const [[appCode], [captureCode]] = await Promise.all([once(native, 'exit'), once(observer, 'close')]);
    assert.equal(appCode, 0, 'Packaged Switch fixture failed');
    assert.equal(captureCode, 0, 'Windows crop observer failed');
    await writeFile(join(directory, 'native.json'), outputJson);
  } finally {
    if (observer.exitCode === null) observer.kill();
    if (native.exitCode === null) native.kill();
  }
}

try {
  browser = await chromium.launch({headless: !app, args: browserArgs});
  const context = await browser.newContext({viewport: {width: 320, height: 120}, deviceScaleFactor: 1,
    locale: 'en-US', colorScheme: 'light', forcedColors: 'none', reducedMotion: 'no-preference'});
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Keep very short reversals seekable even if the DevTools round trip is delayed.
  const clock = await context.newCDPSession(page);
  await clock.send('Animation.enable');
  await clock.send('Animation.setPlaybackRate', {playbackRate: 0});
  let observed;
  try {
    observed = await oracle(page);
  } finally {
    await clock.send('Animation.setPlaybackRate', {playbackRate: 1});
    await clock.detach();
  }
  await writeFile(join(output, 'press-oracle.tsv'), observed);
  if (app) {
    const trace = schedule();
    await writeFile(join(output, 'schedule.json'), JSON.stringify(trace, null, 2));
    await referenceLive(page, context, trace);
    await browser.close();
    browser = undefined;
    if (!referenceOnly) await nativeLive(trace);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.close();
}
