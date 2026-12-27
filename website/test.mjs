// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync, readdirSync} from 'node:fs';
import {extname, join, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../reference/node_modules/playwright/index.mjs';

const root = fileURLToPath(new URL('./dist/', import.meta.url));
const prefix = '/chrovelleaf/';
const files = new Map();
for (const item of readdirSync(root,{recursive:true,withFileTypes:true})) {
  if (item.isFile()) {
    const path = join(item.parentPath,item.name).slice(root.length).split(sep).join('/');
    files.set(prefix + path.replace(/index\.html$/,''),readFileSync(join(root,path)));
  }
}
const html = path => files.get(prefix+path).toString();
const pages = [...files.keys()].filter(path=>path.endsWith('/'));
assert.equal(pages.length,143);
assert(files.has(prefix+'.nojekyll'));
assert(!html('components/ActionButton/').includes('<code>toggled</code>'));
assert(html('components/ToggleButton/').includes('<code>toggled</code>'));
assert(html('components/Collection/').includes('[ListViewRow]'));
assert(html('components/Button/').includes('<code>text</code>'));
assert(!html('examples/').includes('NATIVEIMAGE'));
for (const [path,lesson] of [['guides/first-window/','First-Window'],['guides/settings-panel/','Settings-Panel']]) {
  const md = readFileSync(new URL('../docs/wiki/'+lesson+'.md',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const snippets = [...md.matchAll(/```\w+\n([\s\S]*?)\n```/g)].map(m=>m[1]);
  const rendered = [...html(path).matchAll(/<pre[^>]*><code>([\s\S]*?)<\/code>/g)].map(m=>m[1]
    .replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"')
    .replaceAll('&#x27;',"'").replaceAll('&amp;','&'));
  assert.deepEqual(rendered,snippets,lesson);
}
let checked = 0;
for (const path of pages) {
  const text = files.get(path).toString();
  assert(!/undefined|~\/site\/|file:\/\/\/|\.project-local/.test(text),path);
  for (const [,link] of text.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (link.startsWith('https://')) continue;
    const {pathname,hash} = new URL(link,'http://localhost'+path);
    assert(files.has(pathname),path+' -> '+link);
    if (hash) assert(files.get(pathname).includes('id="'+hash.slice(1)+'"'),path+' -> '+link);
    checked++;
  }
}
console.log(pages.length+' pages, '+checked+' local links, assets and anchors. Verified both tutorial listings.');

const types = {'.js':'text/javascript','.css':'text/css','.png':'image/png','.gif':'image/gif',
  '.svg':'image/svg+xml','.woff2':'font/woff2','.txt':'text/plain'};
const server = createServer((req,res) => {
  const path = new URL(req.url,'http://localhost').pathname;
  if (!files.has(path)) return res.writeHead(404).end();
  res.setHeader('Content-Type',types[extname(path)] || 'text/html; charset=utf-8');
  res.end(files.get(path));
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:' + server.address().port + prefix;
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:1400,height:935}});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',res=>{if(!res.ok()) errors.push(res.url());});
  // Keep the user's clipboard and foreground applications untouched.
  await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.copied=text;}}
  }));
  const visit = async path => {
    await page.goto(base+path);
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflow');
  };
  await visit('');
  assert.equal(await page.evaluate(()=>window.docIndex.length),141);
  await page.click('[data-mode=flower]');
  assert.match(await page.getAttribute('#art','src'),/flower\.svg$/);
  await page.click('[data-hue="-94"]');
  assert.equal(await page.textContent('#hex'),'#10BAA1');
  await page.press('#opacity','ArrowLeft');
  assert.equal(await page.evaluate(()=>document.querySelector('#art').style.opacity),'0.99');
  await page.press('#volume','End');
  assert.equal(await page.textContent('[for=volume]:is(output)'),'100%');
  await page.click('#save');
  assert.match(await page.textContent('#save'),/Saved/);
  await page.click('#discard');
  assert.equal(await page.textContent('#save'),'Save changes');
  await page.getByRole('switch').last().check();
  await page.click('.theme');
  await page.keyboard.press('Control+k');
  await page.fill('dialog input','Button');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForURL(base+'components/Button/');
  assert.equal(await page.getAttribute('html','data-theme'),'dark');
  await page.locator('.copy').first().click();
  assert.equal(await page.evaluate(()=>window.copied),'import { Button } from "@chrovelleaf";');
  await page.click('.search');
  await page.keyboard.press('Escape');
  assert(await page.locator('dialog').isHidden());
  await page.click('nav a[href$="components/"]');
  assert.equal(await page.locator('.names a').count(),137);
  await page.fill('.filter input','NoSuchControl');
  assert(await page.locator('#empty').isVisible());
  await page.fill('.filter input','ComboBox');
  assert(await page.locator('.names a:visible').count()>0);
  assert(await page.locator('.names a:visible').count()<137);
  await page.click('.theme');
  for (const width of [900,390,320]) {
    await page.setViewportSize({width,height:840});
    for (const path of ['','components/','components/SegmentedControlItem/','guides/first-window/',
      'guides/settings-panel/','platforms/','examples/']) await visit(path);
  }
  await page.click('#replay');
  await page.waitForFunction(()=>document.querySelector('#recording').src.endsWith('.gif') &&
    document.querySelector('#recording').naturalWidth>0);
  await page.click('#replay');
  assert.match(await page.getAttribute('#recording','src'),/preview\.png$/);
  await page.click('.hamburger');
  await page.click('nav a[href$="guides/first-window/"]');
  await page.waitForURL(base+'guides/first-window/');
  const plain = await browser.newPage({javaScriptEnabled:false,viewport:{width:375,height:800}});
  await plain.goto(base);
  await plain.click('.primary');
  await plain.click('.next-page');
  assert.equal(plain.url(),base+'guides/settings-panel/');
  assert.deepEqual(errors,[]);
  console.log('Headless Chromium passed at desktop and phone widths, with and without JavaScript.');
} finally {
  await browser?.close();
  server.close();
}
