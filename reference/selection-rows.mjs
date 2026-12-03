import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

assert(process.argv[2], 'Usage: node reference/selection-rows.mjs OUTPUT');
const output = resolve(process.argv[2]);
const root = fileURLToPath(new URL('.', import.meta.url));
const json = async path => JSON.parse(await readFile(join(root, path), 'utf8'));
const {s2} = await json('../research/upstreams.json');
const dep = (await json('package-lock.json')).packages['node_modules/' + s2.name];
assert.deepEqual([dep.version, dep.resolved, dep.integrity], [s2.version, s2.tarball, s2.integrity]);
assert.equal((await json('node_modules/' + s2.name + '/package.json')).gitHead, s2.commit);
const bundle = await build({absWorkingDir: root, entryPoints: ['selection-fixture.jsx'], outdir: output,
  bundle: true, write: false, define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'});
const files = new Map(bundle.outputFiles.map(item => ['/' + basename(item.path), item.contents]));
const html = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/selection-fixture.css">' +
  '<style>body{margin:0} *{font-family:Arial,sans-serif!important} [data-row]{padding:8px}</style>' +
  '<div id="app"></div><script src="/selection-fixture.js"></script>';
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type':'text/html'}).end(html);
  else if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css')
    ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else response.writeHead(404).end();
});

await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({args:['--force-color-profile=srgb']});
  const rows = [];
  for (const scale of [1, 2]) for (const coarse of [false, true]) {
    const context = await browser.newContext({deviceScaleFactor:scale, hasTouch:coarse,
      viewport:{width:300,height:1050}, reducedMotion:'reduce'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const theme of ['light', 'dark']) for (const dir of ['ltr', 'rtl']) for (const width of [144, 208]) {
      await page.goto(`http://127.0.0.1:${server.address().port}/?rows&dir=${dir}&theme=${theme}&width=${width + 16}`);
      const row = page.locator('[data-row]');
      await row.first().waitFor();
      assert.equal(await row.count(), 5);
      assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), coarse);
      for (const control of await row.all()) {
        const entry = await control.evaluate(element => {
          const box = element.getBoundingClientRect();
          return {kind:element.dataset.row, width:box.width, height:box.height,
            parts:Object.fromEntries([...element.querySelectorAll('[data-part]')].map(part => {
              const range = document.createRange();
              range.selectNodeContents(part);
              return [part.dataset.part, [...range.getClientRects()].map(line => [
                line.x-box.x,line.y-box.y,line.width,line.height])];
            })), labelLane: (() => {
              const label = element.querySelector('[data-part="label"]').parentElement;
              const style = getComputedStyle(label);
              return {width: label.getBoundingClientRect().width, font: style.font, wrap: style.textWrap};
            })()};
        });
        const key = [scale, coarse ? 'coarse' : 'fine', theme, dir, width, entry.kind].join('-');
        await control.screenshot({path:join(output,key+'.png'), animations:'disabled'});
        rows.push({key, scale, coarse, theme, dir, column:width, ...entry});
      }
      if (scale === 1 && !coarse && theme === 'light' && dir === 'ltr' && width === 144) {
        const cdp = await context.newCDPSession(page);
        const {nodes} = await cdp.send('Accessibility.getFullAXTree');
        await writeFile(join(output,'ax.json'), JSON.stringify(nodes.filter(node => ['group','radiogroup','radio','switch','checkbox']
          .includes(node.role?.value)), null, 2)+'\n');
        await cdp.detach();
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  await writeFile(join(output,'rows.json'), JSON.stringify({version:browser.version(),rows}, null, 2)+'\n');
  console.log(`Captured ${rows.length} complete Chromium rows.`);
} finally {
  await browser?.close();
  server.close();
}
