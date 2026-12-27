// SPDX-License-Identifier: Apache-2.0
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {marked} from 'marked';
import hljs from 'highlight.js/lib/core';
import rust from 'highlight.js/lib/languages/rust';
import ini from 'highlight.js/lib/languages/ini';
import bash from 'highlight.js/lib/languages/bash';
import {icon, art, logo} from './graphics.mjs';
import {agentGuide} from './agents.mjs';
import {buildBrowser} from './browser.mjs';
import {readRelease, repo, revision, release, source, labels, targets} from './release.mjs';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const {entries, families} = readRelease();
const output = join(process.cwd(),'dist');
rmSync(output, {recursive:true, force:true});
const put = (path, text) => {
  const target = join(output,path);
  mkdirSync(dirname(target), {recursive:true});
  writeFileSync(target, text);
};
put('.nojekyll','');
const web = await buildBrowser(entries);
if (entries.some(e=>!web[e.name])) throw Error('Missing web reference');
put('assets/mark.svg',logo);
const modes = ['leaf','flower','layers'];
for (const mode of modes) put('assets/'+mode+'.svg', art(mode));
for (const [file,path] of Object.entries({
  'inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'inter-license.txt':'node_modules/@fontsource-variable/inter/LICENSE',
  'site.css':'site.css','client.js':'client.js','preview.png':'../docs/media/preview.png',
  'interaction.gif':'../docs/media/interaction.gif','license.txt':'../LICENSE'
})) copyFileSync(path, join(output,'assets',file));
hljs.registerLanguage('rust',rust);
hljs.registerLanguage('toml',ini);
hljs.registerLanguage('sh',bash);
hljs.registerLanguage('slint',()=>({
  keywords:'export component inherits import from in out in-out property callback true false return if else',
  contains:[hljs.QUOTE_STRING_MODE,hljs.C_LINE_COMMENT_MODE,hljs.NUMBER_MODE,
    {className:'title',begin:/\b[A-Z][a-zA-Z]+/},{className:'attr',begin:/[\w-]+(?=\s*:(?!:))/}]
}));
function code(text, lang='slint', label=lang) {
  return `<div class="code"><div class="file"><span>${icon('code',16)} ${label}</span>
    <button class="copy" type="button" aria-label="Copy ${label}">${icon('copy',16)}<span>Copy</span></button></div>
    <pre tabindex="0"><code>${hljs.highlight(text,{language:lang}).value}</code></pre></div>`;
}
const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const nav = [['','Overview'],['guides/first-window/','Guides'],['components/','Components'],['examples/','Examples'],['platforms/','Platforms']];
const guides = [['guides/first-window/','Your first window'],['guides/settings-panel/','Build a settings panel'],['examples/','Native examples'],['platforms/','Platform support']];
nav.push(['agents/','For agents']);
guides.push(['agents/','Use with your AI agent']);
const linkTo = name => 'components/' + name + '/';
const search = [...guides.map(([path,name])=>({name,path,category:'Guide'})), ...entries.map(e=>({
  name:e.name,path:linkTo(e.name),category:families.find(f=>f.id===e.family).title
}))];
put('assets/search.js','window.docIndex = '+JSON.stringify(search)+';\n');
const baseURL = 'https://recelilious.github.io/chrovelleaf/';
function page(path, title, body, description='A native Spectrum 2 component library for Rust and Slint. Browse controls, build a desktop app and run the examples.') {
  const base='../'.repeat(path.split('/').filter(Boolean).length) || './';
  const section=path.split('/')[0];
  const navLinks=nav.map(([url,label])=>`<a href="${base+url}" ${url.split('/')[0]===section?'aria-current="page"':''}>${label}</a>`).join('');
  const brand=`<a class="brand" href="${base}"><img alt="" width="34" height="34" src="${base}assets/mark.svg">Chrovelleaf</a>`;
  put(path+'index.html',`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Chrovelleaf</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${baseURL+path}"><link rel="icon" href="${base}assets/mark.svg" type="image/svg+xml">
<link rel="preload" href="${base}assets/inter.woff2" as="font" type="font/woff2" crossorigin>
<script>document.documentElement.className='js';try{document.documentElement.dataset.theme=localStorage.getItem('chrovelleaf.theme')||'light'}catch{}</script>
<link href="${base}assets/site.css" rel="stylesheet">
<script src="${base}assets/search.js" defer></script><script src="${base}assets/client.js" defer></script>
</head><body data-base="${base}">
<a href="#main" class="skip">Skip to content</a>
<header><div class="shell bar">${brand}<nav id="nav">${navLinks}</nav>
<div class="tools">
<button class="search js-only" aria-label="Search documentation" aria-haspopup="dialog">${icon('search',17)}<span>Search docs</span><kbd>Ctrl K</kbd></button>
<button class="theme icon js-only" aria-label="Switch to dark theme">${icon('moon',20)}${icon('sun',20)}</button>
<a class="icon git" aria-label="GitHub repository" href="${repo}">${icon('github',23)}</a>
<button class="hamburger icon" aria-label="Navigation" aria-controls="nav" aria-expanded="false">${icon('menu',22)}</button></div>
</div></header>
<main id="main">${body.replaceAll('~/site/',base)}</main>
<footer><div class="shell"><div>${brand}<p>Independent implementation of Adobe Spectrum 2.</p></div>
<div class="footlinks"><a href="${base}examples/#sources-and-credits">Credits</a><a href="${base}web/notices.txt">Web licenses</a><a href="${base}assets/license.txt">Apache 2.0</a><a href="${base}assets/inter-license.txt">Inter OFL</a><a href="${repo}">GitHub ${icon('out',14)}</a></div></div></footer>
<dialog aria-label="Search documentation"><div class="query">${icon('search',22)}<input type="search" aria-label="Search guides and components" placeholder="Search guides and components…" autocomplete="off"><button class="icon" aria-label="Close search">${icon('x')}</button></div>
<div id="results"></div><div class="hint">↑ ↓ &nbsp; Navigate &nbsp; · &nbsp; Enter &nbsp; Open &nbsp; · &nbsp; Esc &nbsp; Close</div></dialog>
<div id="announcement" role="status"></div>
</body></html>`);
}
const arrow = icon('arrow',18);
const swatches=[['Indigo','#6845F5',0],['Blue','#337AFF',-28],['Teal','#10BAA1',-94],
  ['Gold','#FFB536',144],['Coral','#FF6255',104],['Pink','#EF58AF',63]];
const heroArt=`<div class="studio" aria-label="Interactive color and opacity preview" role="group">
  <img id="art" src="~/site/assets/leaf.svg" alt="A fan of folded multicolor leaves" width="550" height="440">
  <div class="shape glass js-only" role="group" aria-label="Illustration shape">
    ${modes.map((mode,i)=>`<button data-mode="${mode}" aria-label="${['Leaf','Flower','Layers'][i]} illustration" aria-pressed="${i===0}">${icon(mode,20)}</button>`).join('')}
  </div>
  <div class="palette glass js-only">
    <div class="line"><strong>Color</strong><output id="hex">#6845F5</output></div>
    <div class="swatches" role="group" aria-label="Color palette">${swatches.map(([name,color,hue])=>`<button style="--swatch:${color}" aria-label="${name}" title="${name}" data-hue="${hue}" aria-pressed="${!hue}">${icon('check',15)}</button>`).join('')}</div>
    <div class="line"><label for="opacity">Opacity</label><output for="opacity">100%</output></div>
    <input id="opacity" type="range" min="0" max="100" value="100">
  </div>
</div>`;
function frame(name,height) {
  return `<iframe title="${name} · Adobe Spectrum 2 web reference" loading="lazy" src="~/site/web/demo.html?control=${name}" height="${height}"></iframe>`;
}
function tile(name) {
  return `<article class="tile"><div class="specimen">${frame(name,150)}</div><a href="~/site/${linkTo(name)}">${name}${arrow}</a></article>`;
}
function webExample(name, family) {
  const height = {dates:410, menus:350, navigation:330, overlays:390, cards:350, disclosure:330,
    tables:320, collections:310, colors:330, transfer:280, selection:230, identity:250,
    notifications:290, 'text-fields':260}[family] || 192;
  return `<section class="reference js-only" aria-label="Web reference">
    <div class="file"><span>${icon('monitor',17)} Adobe Spectrum 2 · Web reference</span>
    <button class="copy restart" aria-label="Reset demo">${icon('refresh',16)} Reset</button></div>
    ${frame(name,height)}
    <p>Try the original behavior in <a href="~/site/examples/#web-reference">React Spectrum 2</a>. This demo runs in your browser. Chrovelleaf uses native Rust and Slint controls.</p>
    </section>`;
}
page('','Native UI for Rust and Slint',`
<section class="hero shell">
  <div class="intro">
    <a class="version" href="${release}"><span></span>Preview 8 ${icon('next',13)}</a>
    <h1>Native controls<br>for <em>Rust &amp; Slint.</em></h1>
    <p>Build desktop apps with 136 controls inspired by Adobe Spectrum 2. Runs on winit without a web runtime.</p>
    <div class="actions"><a class="primary" href="~/site/guides/first-window/">Get started ${arrow}</a><a class="secondary" href="~/site/components/">${icon('grid',17)} Browse components</a></div>
    <a class="agent-link" href="~/site/agents/">${icon('agent',19)} Use with your agent ${icon('next',15)}</a>
  </div>
  ${heroArt}
</section>
<section class="play wrap"><div class="shell">
  <div class="section-title"><h2>Component playground</h2><a class="text-link" href="~/site/components/">All components ${arrow}</a></div>
  <p class="caption">These web demos run <a href="~/site/examples/#web-reference">Adobe React Spectrum 2</a> to show the original behavior. Chrovelleaf itself runs <a href="~/site/examples/">natively in Rust and Slint</a>.</p>
  <div class="tiles">
  ${['Button','Switch','Slider'].map(tile).join('')}
  </div>
</div></section>
<section class="shell learning">
  <div><div class="eyebrow">Hands-on guide</div><h2>Build a settings panel</h2>
  <p>Connect a radio group, a checkbox and a switch to your application state. Let people review their choices before applying them.</p>
  <a class="text-link" href="~/site/guides/settings-panel/">Follow the tutorial ${arrow}</a></div>
  <a href="~/site/examples/"><img width="1600" height="1120" loading="lazy" src="~/site/assets/preview.png" alt="See the native Preview 7 export settings demo on Windows"></a>
</section>`);

function sidebar(path, family) {
  const links = list => list.map(([to,title])=>`<a ${path===to?'aria-current="page"':''} href="~/site/${to}">${title}</a>`).join('');
  return `<aside class="sidebar"><div class="eyebrow">Learn</div>${links(guides)}
  <div class="eyebrow">Reference</div>${links([['components/','All components']])}
  ${families.map(f=>`<details ${f===family?'open':''}><summary>${f.title}${icon('down',14)}</summary>${links(f.controls.map(e=>[linkTo(e.name), e.name]))}</details>`).join('')}</aside>`;
}
function doc(path, title, category, html, family=null) {
  const sections=[];
  const content=html.replace(/<h2>(.*?)<\/h2>/g,(_,name)=>{
    const id=name.toLowerCase().replace(/^\d+\. /,'').replace(/[^a-z0-9]+/g,'-').replace(/-$/,'');
    sections.push([id,name]);
    return `<h2 id="${id}">${name}</h2>`;
  });
  page(path,title,`<div class="shell doc">
  ${sidebar(path,family)}
  <article class="prose">
    <div class="crumb"><a href="~/site/${family?'components/':'guides/first-window/'}">${family?'Components':'Guides'}</a> ${icon('next',14)} ${category}</div>
    <h1>${title}</h1>${content}
  </article>
  <aside class="toc"><div class="eyebrow">On this page</div>${sections.map(([id,name])=>`<a href="#${id}">${name}</a>`).join('')}
  <a class="release" href="${release}">Preview 8 ${icon('out',14)}</a></aside></div>`);
}
agentGuide({baseURL,entries,put,doc,icon,code,esc});
for (const [index, file] of ['First-Window','Settings-Panel','Visual-Tour'].entries()){
  const [path]=guides[index];
  let md=readFileSync('../docs/wiki/'+file+'.md','utf8').replaceAll('\r\n','\n');
  const title=md.split('\n')[0].slice(2);
  md=md.slice(title.length+2).trim().replaceAll('](First-Window)','](~/site/guides/first-window/)')
    .replaceAll('](Settings-Panel)','](~/site/guides/settings-panel/)')
    .replaceAll('](Visual-Tour)','](~/site/examples/)')
    .replaceAll(source+'docs/components.md','~/site/components/')
    .replace(/\[Continue to the settings panel\]\(.*\)$/,'');
  if (file==='Visual-Tour') md=md.replace(/^!\[.*$/m,'NATIVEIMAGE')
    .replace(/^\[Watch the 7\.5-second.*?\)\. Both/m,'Both')
    .replace(/\[See all Preview 8 imports and examples\]\(.*?\)/,'[Browse the component directory](~/site/components/)');
  let n=0;
  const renderer = new marked.Renderer();
  renderer.code=({text,lang})=>code(text,lang,index===0?['Shell','Cargo.toml','build.rs','ui/main.slint','src/main.rs'][n++]:'ui/main.slint');
  let html=marked.parse(md,{renderer}).replaceAll('<table>','<div class="table"><table>').replaceAll('</table>','</table></div>')
    .replace('<p>NATIVEIMAGE</p>',`<figure><img id="recording" width="1600" height="1120" alt="Native export settings in Slint on Windows" src="~/site/assets/preview.png">
    <figcaption><button class="secondary js-only" id="replay">${icon('play',15)} Play interaction</button>
    <a href="~/site/assets/interaction.gif">Open GIF · 7.5 s</a></figcaption></figure>`);
  if (file==='Visual-Tour') html=html.replace('<h2>Sources and credits</h2>',`<h2>Web reference</h2>
    <p>The interactive demos in the <a href="~/site/components/">component directory</a> and on the homepage use Adobe’s <a href="https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2">@react-spectrum/s2 1.8.2</a> in your browser. Some examples show several parts together. Open a menu or dialog to see its contents.</p>
    <p>These demos illustrate upstream behavior. They use Inter in place of the Adobe font loader. Native rendering, keyboard behavior and platform support can differ. The Chrovelleaf application runs with Rust, Slint and winit, without React, JavaScript or a WebView. See each import’s test conditions and known differences.</p>
    <p><a href="~/site/web/notices.txt">Web package licenses and modifications</a></p><h2>Sources and credits</h2>`);
  if(index<2) html+=`<a class="next-page" href="~/site/${guides[index+1][0]}"><div><span>Next</span>${guides[index+1][1]}</div>${arrow}</a>`;
  doc(path,title,['Getting started','Tutorial','Examples'][index],html);
}
doc('platforms/','Platform support','Compatibility',`<p>Use Preview 8 with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.</p>
<h2>Windows</h2><p><b>Supported on Windows 11 x64.</b> Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The <a href="~/site/guides/first-window/">first window guide</a> uses Slint’s software renderer.</p>
<h2>Linux</h2><p><b>Beta.</b> The Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Other checks used private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.</p>
<p><a href="${source}docs/linux-wslg.md">Set up Fedora under WSLg</a> · <a href="${source}docs/linux-servers.md">Virtual display checks</a></p>
<h2>macOS</h2><p><b>Unsupported.</b> The project has compile checks for Intel and Apple Silicon. Neither target has a verified desktop runtime.</p>
<h2>Choosing a package</h2><p>Start with the stock Cargo archive. The <a href="${source}docs/extended-workspace.md">extended workspace</a> adds native accessibility and overlay behavior through patched dependencies. Check the <a href="${source}docs/distribution.md">licensing and distribution guide</a> before shipping an application.</p>
<p><a href="${release}">Release notes and known differences ${icon('out',14)}</a></p>`);
page('components/','Component directory',`<section class="shell directory">
<div class="eyebrow">Preview 8 · Reference</div><h1>Components</h1>
<p>Explore 136 visual controls and the Collection model. Try the original Adobe web behavior, then see the native Slint API, example command and platform evidence.</p>
<div class="filter js-only">${icon('search',20)}<input type="search" placeholder="Filter by name or family" aria-label="Filter components"><output aria-live="polite">137 imports</output></div>
<div class="catalog">${families.map(f=>`<section id="${f.id}"><h2>${f.title}</h2><div class="names">${f.controls.map(e=>`<a href="~/site/${linkTo(e.name)}">${e.name} ${icon('next',15)}</a>`).join('')}</div></section>`).join('')}</div>
<p hidden id="empty">No matching imports. Try “Button” or “Text”.</p></section>`);
const purpose = {
  actions:'Group related commands in a toolbar or keep a selection visible with a toggle.',
  artwork:'Place an illustration alongside a heading and a next step in an empty state.',
  button:'Trigger a command such as Save. Handle the activated callback to update your application state.',
  cards:'Display a set of choices with a title, preview and supporting details.',
  collections:'Present a scrolling list of records and use stable keys to track selection.',
  colors:'Let people choose, preview or edit a color.',
  content:'Arrange text and supporting content or share appearance settings across a section.',
  dates:'Let people enter a date or time, or choose a range on a calendar.',
  disclosure:'Organize related sections and let people decide which content to reveal.',
  divider:'Separate groups of content or actions with a horizontal or vertical rule.',
  identity:'Identify people and status, or reserve space while content loads.',
  indicators:'Show how much work remains or how a value compares with a limit.',
  menus:'Present a list of commands or let people choose a value from a popup.',
  navigation:'Help people find a destination or work with a set of tags.',
  notifications:'Communicate a result or draw attention to a problem while the user works.',
  numbers:'Let people edit a numeric value or choose a range.',
  overlays:'Show contextual help or a dialog above the current view.',
  selection:'Use a radio group for one choice, checkboxes for independent choices and a switch for an on/off setting.',
  tables:'Organize records into rows and columns or expand branches in a hierarchy.',
  'text-fields':'Collect text, handle edits and show validation feedback.',
  transfer:'Let people pick a file or transfer content by dragging it between views.'
};
for (const f of families) for (const entry of f.controls) {
  const {name,file,members,verification,alias,sample,usage}=entry;
  const imported = alias && alias!==name ? name+' as '+alias : name;
  const lesson = ['Button','Divider'].includes(name) ? 'guides/first-window/#build-the-ui'
    : ['Checkbox','RadioGroup','Switch'].includes(name) ? 'guides/settings-panel/#bind-the-draft-settings' : '';
  const ref=(path,label)=>`<a href="${source}docs/${path}">${label} ${icon('out',14)}</a>`;
  const rows=members.map(([key,type,role])=>`<tr><td><code>${esc(key)}</code></td><td>${esc(type)}</td><td>${role}</td></tr>`);
  const related=f.controls.filter(e=>e!==entry).map(e=>`<a href="~/site/${linkTo(e.name)}">${e.name}</a>`);
  doc(linkTo(name), name, f.title,`<p>${name==='Collection'?'Pass rows to a list with this data model.':purpose[f.id]}</p>
  ${webExample(name,f.id)}
  ${code('import { '+imported+' } from "@chrovelleaf";','slint','Slint import')}
  <p>New to Slint? <a href="~/site/guides/first-window/">Register the library in your application.</a></p>
  ${sample?`<h2>In context</h2><p>This excerpt uses the surrounding window’s imports and bindings. <a href="${sample.url}">View the full example ${icon('out',14)}</a></p>
  ${code(sample.block,'slint','Example excerpt')}`:''}
  ${lesson?`<p><a href="~/site/${lesson}">Follow the step-by-step tutorial ${arrow}</a></p>`:''}
  <h2>API reference</h2>
  ${rows.length?`<p>Selected declarations from Preview 8, including project-defined base types. See the family guide for defaults and usage.</p>
  <div class="table"><table><thead><tr><th>Name</th><th>Type or signature</th><th>Kind</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`:''}
  <p>${ref(f.api,'Family guide')} · <a href="${source+file}">Slint source ${icon('out',14)}</a></p>
  <h2>Run the example</h2>
  <p>From the root of the <a href="${repo}/tree/${revision}">Preview 8 source checkout</a>, run the family example with its lockfile.</p>
  ${code(f.command,'sh','Shell')}
  <p><a href="${usage || f.exampleURL}">Example source ${icon('out',14)}</a></p>
  <h2>Platform evidence</h2><p>These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See <a href="~/site/platforms/">platform support</a> for release status.</p>
  <div class="evidence">${Object.entries(targets).map(([id,title])=>`<div>${title}<b>${labels[verification[id].status]}</b></div>`).join('')}</div>
  <p>${ref(f.verification,'Test conditions')} · ${ref(f.differences,'Known differences')}</p>
  ${related.length?'<h2>Related imports</h2><div class="related">'+related.join('')+'</div>':''}`,f);
}
console.log('Built '+entries.length+' import pages in '+families.length+' families plus overview, guides, examples and platforms.');
