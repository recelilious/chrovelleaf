import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [referencePath, archivePath, outputPath] = process.argv.slice(2);
assert(referencePath && archivePath && outputPath,
  'Usage: node tools/capture-button-styles.mjs <reference directory> <S2 tarball> <output JSON>');
const reference = resolve(referencePath);
const s2 = JSON.parse(readFileSync('research/upstreams.json')).s2;
const lock = JSON.parse(readFileSync(join(reference, 'package-lock.json')));
const locked = lock.packages[`node_modules/${s2.name}`];
const installed = JSON.parse(readFileSync(join(reference, 'node_modules', s2.name, 'package.json')));
assert.equal(locked.integrity, s2.integrity);
assert.equal(locked.resolved, s2.tarball);
assert.equal(installed.gitHead, s2.commit);
assert.equal(installed.version, s2.version);
assert.equal(`sha512-${createHash('sha512').update(readFileSync(archivePath)).digest('base64')}`, s2.integrity);

const require = createRequire(join(reference, 'package.json'));
const { build } = require('esbuild');
const { chromium } = require('playwright');
const variants = ['primary', 'secondary', 'accent', 'negative', 'premium', 'genai'];
const fills = ['fill', 'outline'];
const contexts = ['none', 'white', 'black', 'auto-white', 'auto-black'];
const cases = contexts.flatMap(context => variants.flatMap(variant => fills.map(fill => ({ context, variant, fill }))));
const source = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {Button} from '@react-spectrum/s2/Button';
  import {createIcon} from '@react-spectrum/s2/Icon';
  import {Text} from '@react-spectrum/s2/Text';
  import '@react-spectrum/s2/page.css';
  const IconSample = createIcon(props => <svg {...props} viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>);
  const cases = ${JSON.stringify(cases)};
  const contexts = ${JSON.stringify(contexts)};
  const control = (id, context, variant, fillStyle, props = {}, children = 'Reference button') => {
    const staticColor = context.startsWith('auto') ? 'auto' : context === 'none' ? undefined : context;
    const backdrop = {'white':'#000000','black':'#ffffff','auto-white':'#1e3250','auto-black':'#f5dcaa'}[context];
    return <div key={id} style={{padding:'5px',backgroundColor:backdrop,'--s2-container-bg':backdrop}}>
      <Button id={id} variant={variant} fillStyle={fillStyle} staticColor={staticColor} {...props}>{children}</Button>
    </div>;
  };
  const sizeCases = ['S','M','L','XL'].flatMap(size => ['fill','outline'].flatMap(fill => [
    control(size+'-'+fill, 'none', 'primary', fill, {size}, <><IconSample/><Text>Reference button</Text></>),
    control(size+'-'+fill+'-icon', 'none', 'primary', fill, {size,'aria-label':'Icon'}, <IconSample/>),
  ]));
  createRoot(document.getElementById('app')).render(<>
    <section>{cases.map(({context,variant,fill}, i) => control('normal-'+i,context,variant,fill))}</section>
    <section>{cases.map(({context,variant,fill}, i) => control('disabled-'+i,context,variant,fill,{isDisabled:true}))}</section>
    <section>{sizeCases}</section>
    <section>{contexts.map(context => control('pending-'+context,context,'primary','fill',{isPending:true}))}</section>
  </>);
`;
const { outputFiles } = await build({
  stdin: { contents: source, resolveDir: reference, loader: 'jsx' },
  bundle: true, write: false, outfile: join(reference, 'button-styles.js'), target: 'chrome141',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><style>
  :root { --s2-font-family-sans: Arial; } body { margin: 0; }
  section { display: grid; grid-template-columns: repeat(6, 190px); }
</style><link rel="stylesheet" href="/button-styles.css"><div id="app"></div><script src="/button-styles.js"></script></html>`;
const server = createServer((request, response) => {
  const file = outputFiles.find(value => value.path.endsWith(request.url.slice(1)));
  if (file && request.url !== '/') {
    response.setHeader('Content-Type', request.url.endsWith('css') ? 'text/css' : 'text/javascript');
    response.end(file.contents);
  } else {
    response.setHeader('Content-Type', 'text/html');
    response.end(html);
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

async function readButton(page, id) {
  return page.locator(`#${id}`).evaluate(button => {
    const { color, backgroundColor, borderTopColor, borderTopWidth, outlineColor, outlineOffset,
      outlineWidth, columnGap, fontSize, lineHeight, minHeight, paddingInlineStart,
      transitionDuration, transitionTimingFunction } = getComputedStyle(button);
    // A pressed subject is already transformed. Offsets report layout geometry.
    const { offsetWidth, offsetHeight } = button;
    const gradient = getComputedStyle(button.firstElementChild).backgroundImage;
    const label = button.querySelector('[data-rsp-slot=text]');
    const icon = button.querySelector('[slot=icon] svg');
    const progress = button.querySelector('[role=progressbar]');
    const spinner = progress && [...progress.querySelectorAll('circle')].map(circle => getComputedStyle(circle).stroke);
    return { color, backgroundColor, borderTopColor, borderTopWidth, outlineColor, outlineOffset,
      outlineWidth, columnGap, fontSize, lineHeight, minHeight, paddingInlineStart, gradient,
      offsetWidth, offsetHeight, iconMargin: icon && getComputedStyle(icon).marginInlineStart,
      iconWidth: icon && getComputedStyle(icon).width, labelPadding: label && getComputedStyle(label).paddingTop,
      transitionDuration, transitionTimingFunction, spinner, spinnerSize: progress && getComputedStyle(progress).width,
      spinnerVisible: progress && getComputedStyle(progress).visibility,
      labelVisible: label && getComputedStyle(label).visibility };
  });
}

let browser;
try {
  browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-gpu'] });
  const output = { s2, chromium: browser.version(), palette: {}, metrics: {}, pending: {} };
  for (const profile of ['light', 'dark', 'coarse', 'reduced', 'forced']) {
    const context = await browser.newContext({ viewport: { width: 1160, height: 1200 }, deviceScaleFactor: 2,
      locale: 'en-US', colorScheme: profile === 'dark' ? 'dark' : 'light', hasTouch: profile === 'coarse',
      reducedMotion: profile === 'reduced' ? 'reduce' : 'no-preference',
      forcedColors: profile === 'forced' ? 'active' : 'none' });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.locator('#M-fill').waitFor({ timeout: 5000 });
    await page.evaluate(() => document.fonts.ready);
    output.metrics[profile] = {};
    for (const size of ['S', 'M', 'L', 'XL']) {
      for (const fill of fills) {
        for (const suffix of ['', '-icon']) {
          const id = size + '-' + fill + suffix;
          output.metrics[profile][id] = await readButton(page, id);
        }
      }
    }
    // Finish every transition before reading the settled appearance of each real input state.
    const settle = button => {
      void getComputedStyle(button).backgroundColor;
      void getComputedStyle(button.firstElementChild).backgroundImage;
      button.getAnimations({subtree: true}).filter(animation => animation instanceof CSSTransition)
        .forEach(animation => animation.finish());
    };
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#pending-none [data-rsp-slot=text]')).visibility === 'hidden');
    output.pending[profile] = {};
    for (const color of contexts) {
      const id = 'pending-' + color;
      await page.locator('#' + id).evaluate(settle);
      output.pending[profile][color] = await readButton(page, id);
    }
    if (profile === 'coarse' || profile === 'reduced') {
      assert.deepEqual(errors, []);
      await context.close();
      continue;
    }
    output.palette[profile] = [];
    for (const [i, testCase] of cases.entries()) {
      const id = `normal-${i}`;
      const subject = page.locator('#' + id);
      await subject.evaluate(button => button.blur());
      await subject.evaluate(settle);
      const idle = await readButton(page, id);
      await subject.hover();
      await subject.evaluate(settle);
      const hover = await readButton(page, id);
      await page.mouse.down();
      await subject.evaluate(settle);
      const press = await readButton(page, id);
      await page.mouse.up();
      await page.mouse.move(1159, 0);
      await page.keyboard.press('Tab');
      await subject.focus();
      assert(await subject.evaluate(button => button.hasAttribute('data-focus-visible')));
      await subject.evaluate(settle);
      const focus = await readButton(page, id);
      await subject.evaluate(button => button.blur());
      output.palette[profile].push({ ...testCase, idle, hover, press, focus, disabled: await readButton(page, `disabled-${i}`) });
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  writeFileSync(outputPath, JSON.stringify(output, null, 2) + '\n');
} finally {
  await browser?.close();
  server.close();
}
