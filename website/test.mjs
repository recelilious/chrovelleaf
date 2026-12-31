// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync, readdirSync} from 'node:fs';
import {extname, join, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from '../reference/node_modules/playwright/index.mjs';
import {checkNavigation} from './test-navigation.mjs';
import {checkArticle} from './test-article.mjs';
import {checkSearch} from './test-search.mjs';
import {checkSidebar} from './test-sidebar.mjs';
import {assertRegistryLesson, firstWindowLesson, rebaseLesson, registryAvailability} from './install.mjs';
import {previewDirectory} from './preview.mjs';
import {assertReleaseReferences, releaseAnchors, selectCandidatePreview, windowsGuidance} from './publication.mjs';
import {publication as published, schedule} from './release.mjs';

const {values: options} = parseArgs({options: {preview: {type: 'string'}, 'static-only': {type: 'boolean'}}});
const publication = options.preview ? selectCandidatePreview(schedule) : published;
const {archive, archiveName, bundleDigest, bundleName, digest, evidence, release, releaseLabel, releaseNotes,
  revision, source, version, preview, registryUpload} = publication;
const anchors = releaseAnchors(publication);
const windows = windowsGuidance(version);
const root = preview ? previewDirectory(options.preview) + sep : fileURLToPath(new URL('./dist/', import.meta.url));
const lessonText = name => {
  const wiki = readFileSync(new URL('../docs/wiki/'+name+'.md',import.meta.url),'utf8').replaceAll('\r\n','\n');
  return name === 'First-Window' ? firstWindowLesson(wiki, publication) : rebaseLesson(wiki, publication);
};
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
assert.equal(pages.length,144);
const controls = pages.filter(path=>path.startsWith(prefix+'components/') && path!==prefix+'components/');
assert.equal(controls.length,137);
assert(html('').includes('href="'+release+'"') && html('').includes(releaseLabel));
assert(html('components/').replaceAll('<!-- -->','').includes(releaseLabel+' · Reference'));
assert(html('llms.txt').includes(release));
const tasks = html('llms.txt').split('## Build a screen\n')[1]?.split('## Slint imports')[0];
for (const name of ['TreeView','Tabs','TabPanel','SegmentedControl','RadioGroup','ToggleButton']) {
  assert(tasks?.includes('components/'+name+'/') && files.has(prefix+'components/'+name+'/'), name+' task entry');
}
assert(tasks.includes(source+'docs/menus.md#asynchronous-results'));
if (!preview && version === '0.1.2') {
  for (const lesson of ['README','updates','choices'])
    assert(tasks.includes(source+'docs/two-files/'+lesson+'.md'), lesson+' release task');
  for (const [control, api] of Object.entries({Tabs:'remeasure-on-content-change', TreeView:'decoration-for',
    ListView:'highlight-descriptions', TextField:'password'})) {
    assert(html('components/'+control+'/page.md').includes('| `'+api+'` |'), control+' exposes '+api);
  }
  assert(html('platforms/').includes('The 0.1.2 Wayland and X11 clients'));
  assert(!html('llms.txt').includes('0.1.2 development'));
}
for (const id of anchors.downloadAliases)
  assert(html('guides/first-window/').includes('id="'+id+'"'), id);
for (const id of [...anchors.upgradeAliases, anchors.upgrade])
  assert(html('platforms/').includes('id="'+id+'"'), id);
assert(html('agents/').includes('/platforms/#'+anchors.upgrade));
for (const path of ['guides/first-window/', 'agents/chrovelleaf.md']) {
  const packageLinks = preview ? [archiveName, registryAvailability(publication)] : [archive+archiveName, archive+'SHA256SUMS'];
  for (const value of [...packageLinks, digest, revision, '../chrovelleaf-'+version])
    assert(html(path).includes(value), path+' must match the frozen '+releaseLabel+' package: '+value);
}
assert(html('agents/chrovelleaf.md').includes('version = "='+version+'"'));
assert(html('agents/chrovelleaf.md').includes(bundleDigest));
assert(html('examples/').includes('Both captures show Preview 7 controls'));
const numberFieldRegression = source+'docs/numberfield-stock-tab.md#'+windows.regression;
for (const path of ['platforms/', 'agents/chrovelleaf.md']) {
  for (const value of [preview ? bundleName : archive+bundleName, evidence, releaseNotes, source+'docs/windows-host.md',
    source+'docs/overlays.md#stock-modal-commands', 'notify-on-fine-escape: false', 'remember_before_clear()',
    source+'docs/text-fields-verification.md#selection-replacement-history', numberFieldRegression,
    windows.table, source+'docs/tables-accessibility.md#adapter-limits'])
    assert(html(path).includes(value), path+' must point to '+value);
}
assert(html('components/NumberField/').includes(source+'docs/windows-host.md'));
assert(html('components/NumberField/').includes(source+'docs/numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling'));
assert(html('components/NumberField/').includes(numberFieldRegression));
assert(html('components/TableView/page.md').includes('| `notify-on-fine-escape` | `bool` | in |'));
assert(html('components/EditableCell/page.md').includes('| `notify-on-escape` | `bool` | in |'));
for (const name of ['TextField','TextArea','SearchField'])
  assert(html('components/'+name+'/page.md').includes('Stock Slint 1.19.1 keeps separate deletion and insertion steps.'), name);
for (const name of ['Dialog','AlertDialog']) {
  const markdown = html('components/'+name+'/page.md');
  assert(markdown.includes('| `guard-actions` | `bool` | in |'), name);
  assert(markdown.includes('| `actions-enabled` | `bool` | out |'), name);
  assert(markdown.includes(source+'docs/overlays.md#stock-modal-commands'), name);
}
for (const [path, data] of files) {
  if (!/\/$|\.(md|txt)$/.test(path)) continue;
  assertReleaseReferences(data.toString(), publication, path);
}
assert(html('agents/chrovelleaf.md').includes(lessonText('First-Window').split('[Continue to the settings panel]')[0].trim()));
if (preview || registryUpload) assertRegistryLesson(html('agents/chrovelleaf.md'), publication);
for (const path of controls) {
  const name = path.split('/').at(-2);
  assert(html('llms.txt').includes((preview ? '' : 'chrovelleaf/')+'components/'+name+'/'));
  const version=html('web/demo.html').match(/frame\.js\?v=([a-f0-9]{16})/)[1];
  assert(files.get(path).includes('web/demo.html?control='+name+'&amp;v='+version+'"'),name);
  assert(files.get(path).includes('This demo runs in your browser'),name);
  const markdown=files.get(path+'page.md').toString();
  assert(markdown.includes('/'+revision+'/examples/'),name+' must link to the release example');
  assert(!/^\| `\d+` \|/m.test(markdown),name+' has a numeric API name');
  if (['CloseButton','Card','AssetCard','ProductCard','UserCard'].includes(name)) {
    const prop=name==='CloseButton'?'system-canvas-present':'preview-visible';
    assert(markdown.includes('| `'+prop+'` | `bool` | in |'),name+' must parse comparisons after the property type');
  }
}
assert(html('web/notices.txt').includes('@react-spectrum/s2 1.8.2'));
assert.equal(files.has(prefix+'.nojekyll'), !preview);
assert(!html('components/ActionButton/').match(/<code[^>]*>toggled<\/code>/));
assert(html('components/ToggleButton/').match(/<code[^>]*>toggled<\/code>/));
assert(html('components/Collection/').includes('[ListViewRow]'));
assert(html('components/Button/').match(/<code[^>]*>text<\/code>/));
assert(!html('examples/').includes('NATIVEIMAGE'));
for (const [path,lesson] of [['guides/first-window/','First-Window'],['guides/settings-panel/','Settings-Panel']]) {
  const md = lessonText(lesson);
  const snippets = [...md.matchAll(/```\w+\n([\s\S]*?)\n```/g)].map(m=>m[1]);
  const rendered = [...html(path).matchAll(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code>/g)].map(m=>m[1]
    .replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"')
    .replaceAll('&#x27;',"'").replaceAll('&amp;','&'));
  assert.deepEqual(rendered,snippets,lesson);
}
let checked = 0;
for (const path of pages) {
  const text = files.get(path).toString();
  if (preview) {
    assert(text.includes('noindex, nofollow') && text.includes(registryAvailability(publication)), path+' candidate notice');
    assert(!text.includes('rel="canonical"'), path+' candidate canonical URL');
  }
  assert(!/undefined|~\/site\/|file:\/\/\/|\.project-local/.test(text),path);
  assert(text.includes('site-provider') && /web\/spectrum-[a-f0-9]{16}\.css/.test(text) &&
    /web\/site-[a-f0-9]{16}\.js/.test(text) && /web\/site-[a-f0-9]{16}\.css/.test(text) &&
    text.includes('data-rac'),path+' must render the S2 site before hydration');
  assert(!text.includes('assets/search.js'),path+' must not depend on a separate startup data script');
  const props=JSON.parse(text.match(/id="page-data">([^<]*)<\/script>/)[1]);
  if (props.blocks) {
    const md=html(props.path+'page.md');
    assert(md.startsWith('# '+props.title+' · Chrovelleaf '+releaseLabel),path);
    assert(!/undefined|~\/site\/|file:\/\/\/|\.project-local|NATIVEIMAGE/.test(md),path);
  }
  assert.equal(props.search.length,142);
  assert.equal(props.groups.flatMap(g=>g.names).length,137);
  for (const [,link] of text.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (link.startsWith('https://')) continue;
    const {pathname,hash} = new URL(link,'http://localhost'+path);
    assert(files.has(pathname),path+' -> '+link);
    if (hash) assert(files.get(pathname).includes('id="'+hash.slice(1)+'"'),path+' -> '+link);
    checked++;
  }
}
console.log(pages.length+' pages, '+checked+' local links, assets and anchors. Verified both tutorial listings.');
if (options['static-only']) process.exit(0);

const types = {'.js':'text/javascript','.css':'text/css','.png':'image/png','.gif':'image/gif',
  '.svg':'image/svg+xml','.woff2':'font/woff2','.txt':'text/plain','.md':'text/markdown'};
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
  await checkNavigation(browser,base,5000,preview);
  await checkArticle(browser,base);
  await checkSearch(browser,base);
  await checkSidebar(browser,base);
  const page = await browser.newPage({viewport:{width:1400,height:935}});
  page.setDefaultTimeout(4000);
  const errors = new Set();
  const monitor = p=>{
    p.on('pageerror',e=>{if(!errors.has(e.message)) console.warn(e.message.slice(0,200)); errors.add(e.message);});
    p.on('response',res=>{if(!res.ok()) errors.add(res.url());});
    p.on('console',msg=>{if(msg.type()==='error') errors.add(msg.text().slice(0,220));});
    p.on('request',req=>{if(!req.url().startsWith(base) && !req.url().startsWith('data:')) errors.add(req.url());});
  };
  monitor(page);
  const shot = async name=>{
    if (process.env.PAGES_SHOTS) await page.screenshot({path:join(process.env.PAGES_SHOTS,name+'.png')});
  };
  // Keep the user's clipboard and foreground applications untouched.
  await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.copied=text;}}
  }));
  const visit = async path => {
    await page.goto(base+path);
    await page.waitForSelector('html[data-ready=true]');
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflow at '+page.viewportSize().width);
  };
  await visit('');
  assert.equal(await page.evaluate(()=>document.querySelectorAll('h1').length),1);
  const demo = name=>page.frameLocator('iframe[title^="'+name+' ·"]');
  await Promise.all(['Button','Switch','Slider'].map(name=>demo(name).locator('#app[data-status=ready]').waitFor()));
  await shot('overview');
  await page.click('[data-mode=flower]');
  assert.match(await page.getAttribute('#art','src'),/flower\.svg$/);
  await page.click('[data-hue="-94"]');
  assert.equal(await page.textContent('#hex'),'#10BAA1');
  await page.getByRole('slider',{name:'Opacity'}).press('ArrowLeft');
  assert.equal(await page.evaluate(()=>document.querySelector('#art').style.opacity),'0.99');
  const volume = demo('Slider').getByRole('slider');
  await volume.press('End');
  assert.equal(await volume.inputValue(),'100');
  await demo('Button').getByText('Save changes').click();
  await demo('Button').getByText('Saved',{exact:true}).waitFor();
  await demo('Button').getByText('Reset').click();
  await demo('Button').getByText('Save changes').waitFor();
  await demo('Switch').getByText('Auto-update').click();
  assert(await demo('Switch').getByRole('switch').last().isChecked());
  await page.click('.agent-link');
  await page.waitForURL(base+'agents/');
  await shot('agents');
  await page.getByRole('button',{name:'Copy prompt'}).click();
  assert.match(await page.evaluate(()=>window.copied),/agents\/chrovelleaf.md/);
  assert.match(await page.evaluate(()=>window.copied),/@chrovelleaf/);
  const [download] = await Promise.all([page.waitForEvent('download'),page.click('.agent-files a')]);
  assert.equal(download.suggestedFilename(),'chrovelleaf.md');
  assert.equal(readFileSync(await download.path(),'utf8'),html('agents/chrovelleaf.md'));
  await page.click('.theme');
  await page.keyboard.press('Control+k');
  await page.fill('[role=dialog] input','Button');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForURL(base+'components/Button/');
  await demo('Button').locator('html[data-color-scheme=dark]').waitFor();
  await page.locator('.prose table[aria-label="Button reference"]').waitFor({state:'attached'});
  await shot('dark-button');
  assert.equal(await page.getAttribute('html','data-theme'),'dark');
  await page.locator('.code .copy').first().click();
  assert.equal(await page.evaluate(()=>window.copied),'import { Button } from "@chrovelleaf";');
  await page.click('.search');
  await page.locator('[role=dialog] input').fill('NoSuchWidget');
  await page.getByText('No matches. Try a guide title or a component name.').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[role=dialog]').waitFor({state:'hidden'});
  await page.locator('.sidebar [role=treegrid]').getByText('Checkboxes, switches and radios',{exact:true}).first().click();
  await page.locator('.sidebar a[href$="/Switch/"]').first().click();
  await page.waitForURL(base+'components/Switch/');
  await page.click('#nav a[href$="components/"]');
  await page.waitForURL(base+'components/');
  await page.waitForSelector('html[data-ready=true]');
  assert.equal(await page.locator('.names a').count(),137);
  await page.fill('.filter input','NoSuchControl');
  await page.locator('#empty').waitFor();
  await page.fill('.filter input','ComboBox');
  await page.locator('.names a').first().waitFor();
  assert(await page.locator('.names a:visible').count()>0);
  assert(await page.locator('.names a:visible').count()<137);
  await page.click('.theme');
  for (const width of [1211,1051,946,900,390,320]) {
    await page.setViewportSize({width,height:840});
    for (const path of ['','agents/','components/','components/SegmentedControlItem/','guides/first-window/',
      'guides/settings-panel/','platforms/','examples/']) await visit(path);
  }
  await page.click('#replay');
  await page.waitForFunction(()=>document.querySelector('#recording').src.endsWith('.gif') &&
    document.querySelector('#recording').naturalWidth>0);
  await page.click('#replay');
  assert.match(await page.getAttribute('#recording','src'),/preview\.png$/);
  await page.click('.hamburger');
  await page.getByRole('menuitem',{name:'Guides'}).click();
  await page.waitForURL(base+'guides/first-window/');
  const plain = await browser.newPage({javaScriptEnabled:false,viewport:{width:375,height:800}});
  await plain.goto(base);
  await plain.click('.primary');
  await plain.click('.next-page');
  assert.equal(plain.url(),base+'guides/settings-panel/');
  // Older pages populated window.docIndex instead of window.docs. Replaying
  // that cache or blocking the data request used to erase the entire page.
  const recovery=await browser.newPage({colorScheme:'dark',viewport:{width:390,height:820}});
  recovery.setDefaultTimeout(4500);
  await recovery.addInitScript(()=>{
    localStorage.setItem('chrovelleaf.theme','dark');
    window.docIndex=[];
  });
  await recovery.route('**/assets/search.js',r=>r.abort());
  await recovery.goto(base);
  await recovery.waitForSelector('html[data-ready=true][data-theme=dark]');
  await recovery.locator('.agent-link').click();
  await recovery.waitForURL(base+'agents/');
  await recovery.waitForSelector('html[data-ready=true]');
  await recovery.route('**/web/site-*.js',r=>r.abort());
  await recovery.goto(base);
  await recovery.locator('.primary').click();
  await recovery.waitForURL(base+'guides/first-window/');
  assert(await recovery.locator('.prose h1').isVisible());
  await recovery.unrouteAll();
  for (const corrupt of ['"not-nav":[','"nav":[null,']) {
    // The second variant passes the shape check and forces a render failure.
    await recovery.route(base,r=>r.fulfill({contentType:'text/html',body:html('').replace('"nav":[',corrupt)}));
    await recovery.goto(base);
    await recovery.waitForSelector('html[data-ready=static]');
    assert(await recovery.locator('h1').isVisible());
    await recovery.locator('.primary').click();
    await recovery.waitForURL(base+'guides/first-window/');
    await recovery.unrouteAll();
  }
  await recovery.close();
  console.log('Checked dark mode with stale data, blocked scripts, incomplete data and a failed React render.');
  const touch = await browser.newPage({viewport:{width:360,height:820},hasTouch:true,isMobile:true});
  monitor(touch);
  await touch.goto(base);
  await touch.waitForSelector('html[data-ready=true]');
  assert(await touch.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await touch.locator('.hamburger').tap();
  await touch.getByRole('menuitem',{name:'For agents'}).tap();
  await touch.waitForURL(base+'agents/');
  for (const width of [320,641,1201,1281]) {
    await touch.setViewportSize({width,height:800});
    assert(await touch.evaluate(()=>['.ch-header-row','.search'].every(selector=>{
      const el=document.querySelector(selector);
      return el.scrollWidth<=el.clientWidth+1;
    })), 'Touch header overflow at '+width);
  }
  await touch.close();
  await page.setViewportSize({width:390,height:840});
  await visit('components/Switch/');
  await demo('Switch').getByText('Auto-update').waitFor();
  await shot('phone');
  await demo('Switch').getByRole('switch').last().press('Space');
  assert(await demo('Switch').getByRole('switch').last().isChecked());
  await page.click('.restart');
  await demo('Switch').locator('#app[data-status=ready]').waitFor();
  assert(!await demo('Switch').getByRole('switch').last().isChecked());
  await visit('components/Menu/');
  const settled = name=>demo(name).locator('body').evaluate(async ()=>{
    for (let i=0;i<3;i++) {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const animations = document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity);
      await Promise.all(animations.map(a=>a.finished.catch(()=>{})));
    }
  });
  await demo('Menu').getByRole('button').first().press('Enter');
  await demo('Menu').locator('[role="menu"]:focus-within').waitFor();
  await settled('Menu');
  await page.keyboard.press('Escape');
  await demo('Menu').getByRole('menu').first().waitFor({state:'hidden'});
  await visit('components/Dialog/');
  const trigger = demo('Dialog').getByRole('button',{name:'Review changes'});
  await trigger.press('Enter');
  await demo('Dialog').locator('[role="dialog"]:focus-within').waitFor();
  await settled('Dialog');
  await shot('overlay');
  await page.keyboard.press('Escape');
  await demo('Dialog').getByRole('dialog').waitFor({state:'hidden'});
  await demo('Dialog').locator('button:focus').waitFor();
  assert(await trigger.evaluate(el=>el.matches(':focus')));
  await visit('components/ComboBox/');
  await demo('ComboBox').getByRole('combobox').fill('Lis');
  await demo('ComboBox').getByRole('option',{name:'Lisbon'}).waitFor();
  await settled('ComboBox');
  await shot('combo');
  await demo('ComboBox').getByRole('option',{name:'Lisbon'}).click();
  await settled('ComboBox');
  assert.equal(await demo('ComboBox').getByRole('combobox').inputValue(),'Lisbon');
  await visit('components/Tabs/');
  await demo('Tabs').getByRole('tab',{name:'Activity'}).click();
  await demo('Tabs').getByText('Alex updated the draft this morning.').waitFor();
  const queue = controls.slice();
  await Promise.all([0,1,2].map(async ()=>{
    const p=await browser.newPage({viewport:{width:390,height:800}});
    monitor(p);
    while(queue.length) {
      const path=queue.shift();
      await p.goto(base+path.slice(prefix.length));
      const frame=p.frameLocator('iframe');
      await frame.locator('#app[data-status]').waitFor({timeout:6000});
      const ok=await frame.locator('#app').evaluate(app=>app.dataset.status==='ready' && !!app.querySelector('.stage>*'));
      if (!ok) errors.add(path);
      const layout=await frame.locator('html').evaluate(el=>[el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight]);
      if(layout[0]>layout[1]+2 || layout[2]>layout[3]+2) errors.add('Overflow '+path+' '+layout);
    }
    await p.close();
  }));
  assert.deepEqual([...errors],[]);
  console.log('Checked live S2 imports and compositions on all '+controls.length+' component pages.');
  console.log('Headless Chromium passed at desktop and phone widths, with and without JavaScript.');
} finally {
  await browser?.close();
  server.close();
}
