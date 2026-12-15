import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.TRANSFER_REFERENCE_DIR ?? here);
const font = process.env.TRANSFER_FONT ?? 'Arial';
const allocation = process.argv[3] === '--allocation';
const stackFlow = process.argv[3] === '--stack-flow';
assert((process.argv.length === 3 || (process.argv.length === 4 && (allocation || stackFlow))) && /^[\w -]+$/.test(font),
  'Usage: node reference/dragpreview-geometry.mjs new-output-directory [--allocation|--stack-flow]');
const output = resolve(process.argv[2]);
const require = createRequire(join(deps, 'package.json'));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(deps, 'package-lock.json'))).packages['node_modules/@react-spectrum/s2'];
const installed = await json(join(deps, 'node_modules/@react-spectrum/s2/package.json'));
assert.deepEqual([lock.version, lock.resolved, lock.integrity, installed.version, installed.gitHead],
  [s2.version, s2.tarball, s2.integrity, s2.version, s2.commit]);
const {outputFiles} = await require('esbuild').build({
  stdin: {contents: await readFile(join(here, stackFlow ? 'dragpreview-stack-flow.jsx' : allocation ? 'dragpreview-allocation.jsx' : 'dragpreview-geometry.jsx'), 'utf8'),
    loader: 'jsx', resolveDir: deps},
  outfile: 'preview.js', bundle: true, write: false,
  define: {'process.env.NODE_ENV': '"production"'},
});
const css = await readFile(join(deps, 'node_modules/@react-spectrum/s2/page.css'), 'utf8');
await mkdir(output);
const browser = await require('playwright').chromium.launch({channel: 'chromium', headless: true,
  args: ['--force-color-profile=srgb']});
try {
  assert.match(browser.version(), /^141\./);
  const reports = [];
  for (const dpr of [1, 1.25]) for (const theme of ['light', 'dark']) {
    for (const coarse of [false, true]) for (const dir of ['ltr', 'rtl']) {
      const name = [theme, coarse ? 'coarse' : 'fine', dir].join('-');
      const context = await browser.newContext({viewport: stackFlow ? {width: 1200, height: 630} : allocation ? {width: 1120, height: 520} : {width: 960, height: 400},
        deviceScaleFactor: dpr, colorScheme: theme, hasTouch: coarse, locale: 'en-US'});
      try {
        const page = await context.newPage();
        await page.setContent('<!doctype html><html dir="' + dir + '"><meta charset="utf-8"><div id="app"></div>');
        await page.addStyleTag({content: css + '\n:root{--s2-font-family-sans:"' + font +
          '";font-family:"' + font + '";} body{margin:0;background:#253545;} html{background:#253545;}'});
        for (const f of outputFiles) {
          if (f.path.endsWith('.css')) await page.addStyleTag({content: f.text});
          else await page.addScriptTag({content: f.text});
        }
        await page.locator('[data-preview]').last().waitFor();
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const geometry = await page.evaluate(stackFlow => {
          const rect = node => {
            if (!node) return null;
            const {x, y, width, height} = node.getBoundingClientRect();
            return {x, y, width, height};
          };
          const cases = [...document.querySelectorAll('[data-preview]')].map(host => {
            const wrapper = host.firstElementChild;
            const front = wrapper.lastElementChild;
            const label = front.querySelector('[slot=label]');
            const style = getComputedStyle(front);
            const measureText = element => {
              const range = document.createRange();
              range.selectNodeContents(element);
              return new Set([...range.getClientRects()].map(line => line.y)).size;
            };
            return {name: host.dataset.preview, host: rect(host), wrapper: rect(wrapper),
              front: rect(front), rear: rect(front.previousElementSibling),
              badge: front.previousElementSibling ? rect(front.lastElementChild) : null,
              ...(stackFlow && {sibling: rect(host.nextElementSibling),
                marker: rect(host.nextElementSibling.querySelector('[data-marker]')),
                descriptionLines: front.querySelector('[slot=description]')
                  ? measureText(front.querySelector('[slot=description]')) : 0}),
              graphic: rect(front.querySelector('svg')), label: rect(label),
              lines: measureText(label), overflow: getComputedStyle(label).whiteSpace,
              description: rect(front.querySelector('[slot=description]')),
              minHeight: parseFloat(style.minHeight), tracks: style.gridTemplateColumns,
              direction: style.direction, font: getComputedStyle(label).fontFamily};
          });
          return {coarse: matchMedia('(pointer: coarse)').matches,
            fineHover: matchMedia('(hover: hover) and (pointer: fine)').matches, cases};
        }, stackFlow);
        assert.equal(geometry.coarse, coarse);
        assert.equal(geometry.fineHover, !coarse);
        assert(geometry.cases.every(c => c.direction === dir));
        for (const c of geometry.cases) {
          assert.equal(c.front.width, coarse ? 250 : 200, c.name);
          assert.equal(c.minHeight, coarse ? 62.5 : 40, c.name);
        }
        if (stackFlow) {
          assert.equal(geometry.cases.length, 16);
          for (const c of geometry.cases) {
            assert.equal(c.sibling.y, c.host.y + c.host.height, c.name);
            if (c.name.includes("wrapped")) assert(c.descriptionLines > 1, c.name);
          }
        } else if (allocation) {
          assert.equal(geometry.cases.length, 18);
        } else {
          assert(geometry.cases[2].graphic.width > 0);
          assert(geometry.cases[4].lines > geometry.cases[5].lines);
        }
        await page.screenshot({path: join(output, dpr + '-' + name + '.png')});
        reports.push({name, dpr, ...geometry});
      } finally { await context.close(); }
    }
  }
  await writeFile(join(output, 'browser.json'),
    JSON.stringify({s2: installed.gitHead, chromium: browser.version(), font, reports}, null, 2) + '\n');
  console.log('Browser: ' + reports.length + ' density, theme, direction and scale combinations');
} finally { await browser.close(); }
