// SPDX-License-Identifier: Apache-2.0
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {parseFragment, serialize, serializeOuter} from 'parse5';
import {marked} from 'marked';
import hljs from 'highlight.js/lib/core';
import rust from 'highlight.js/lib/languages/rust';
import ini from 'highlight.js/lib/languages/ini';
import bash from 'highlight.js/lib/languages/bash';
import {icon, art, logo} from './graphics.mjs';
import {agentGuide} from './agents.mjs';
import {pageMarkdown} from './page-markdown.mjs';
import {buildBrowser} from './browser.mjs';
import {assertRegistryLesson, firstWindowLesson, publicSite, rebaseLesson, registryAvailability} from './install.mjs';
import {previewDirectory} from './preview.mjs';
import {assertFirstWindowRelease, assertReleaseReferences, preserveDownloadAnchors, releaseAnchors, sectionId,
  selectCandidatePreview, windowsGuidance} from './publication.mjs';
import {publication as published, readRelease, repo, labels, schedule, targets} from './release.mjs';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const {values: {preview: previewPath}} = parseArgs({options: {preview: {type: 'string'}}});
const publication = previewPath ? selectCandidatePreview(schedule) : published;
const {archive, archiveName, bundleName, evidence, releaseLabel, releaseNotes, revision, release, source,
  version, preview, registryUpload} = publication;
const anchors = releaseAnchors(publication);
const windows = windowsGuidance(version);
const lessons = ['First-Window', 'Settings-Panel', 'Visual-Tour'].map(name => {
  const wiki = readFileSync('../docs/wiki/' + name + '.md', 'utf8').replaceAll('\r\n', '\n');
  const text = name === 'First-Window' ? firstWindowLesson(wiki, publication) : rebaseLesson(wiki, publication);
  if (name === 'First-Window') {
    if (preview || registryUpload) assertRegistryLesson(text, publication);
    else assertFirstWindowRelease(text, publication);
  } else assertReleaseReferences(text, publication, name + '.md');
  return {name, text};
});
const {entries, families, editorLab} = readRelease(publication);
const output = preview ? previewDirectory(previewPath) : join(process.cwd(),'dist');
if (preview) mkdirSync(output);
else rmSync(output, {recursive:true, force:true});
const put = (path, text) => {
  if (typeof text === 'string' && /\.(?:html|md|txt)$/.test(path)) assertReleaseReferences(text, publication, path);
  const target = join(output,path);
  mkdirSync(dirname(target), {recursive:true});
  writeFileSync(target, text);
};
if (!preview) put('.nojekyll','');
const {groups:web,render} = await buildBrowser(entries, output, preview);
if (entries.some(e=>!web[e.name])) throw Error('Missing web reference');
// An old tab may still request the unversioned entries. New pages use an
// immutable URL for each bundle so cached files cannot cross releases.
function asset(name,ext) {
  const bytes=readFileSync(join(output,'web',name+'.'+ext));
  const hash=createHash('sha256').update(bytes).digest('hex').slice(0,16);
  const path='web/'+name+'-'+hash+'.'+ext;
  put(path,bytes);
  return path;
}
const siteJS=asset('site','js'), siteCSS=asset('site','css'), spectrumCSS=asset('spectrum','css');
put('assets/mark.svg',logo);
const modes = ['leaf','flower','layers'];
for (const mode of modes) put('assets/'+mode+'.svg', art(mode));
for (const [file,path] of Object.entries({
  'inter.woff2':'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'inter-license.txt':'node_modules/@fontsource-variable/inter/LICENSE',
  'preview.png':'../docs/media/preview.png',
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
  return `<div data-snippet="${esc(label)}" data-language="${lang}">${hljs.highlight(text,{language:lang}).value}</div>`;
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
const baseURL = publicSite;
const common = {nav,guides,repo,release,releaseLabel,search,
  groups:families.map(f=>({title:f.title,id:f.id,names:f.controls.map(e=>e.name)}))};
// Compatibility only for cached HTML from the first S2 site deployment.
put('assets/search.js','window.docs = '+JSON.stringify(common)+';\n');
const arrow = icon('arrow',18);
function page(path,title,data={},description='A native Spectrum 2 component library for Rust and Slint. Browse controls, build a desktop app and run the examples.') {
  const base='../'.repeat(path.split('/').filter(Boolean).length) || './';
  const props = {...common,base,path,title,description,siteJS,...data};
  const markup = render(props);
  put(path+'index.html',`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">${preview ? '\n<meta name="robots" content="noindex, nofollow">' : ''}
<script>{
  let scheme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
  try{const t=localStorage.getItem('chrovelleaf.theme');if(t==='dark'||t==='light')scheme=t}catch{}
  document.documentElement.dataset.theme=document.documentElement.dataset.colorScheme=scheme;
}</script>
<style>html[data-color-scheme=dark]{color-scheme:dark}html[data-color-scheme=light]{color-scheme:light}html{background:light-dark(#fff,#111)}${preview ? 'aside[aria-label="Release preview"]{background:light-dark(#eee9ff,#342a57);color:light-dark(#3b2468,#f0eaff);padding:6px 16px;font:500 13px/18px system-ui;text-align:center;text-wrap:balance}@media(min-width:1024px){html.js body .doc{height:calc(100dvh - 107px)}}' : ''}</style>
<title>${esc(title)} · Chrovelleaf</title>
<meta name="description" content="${esc(description)}">
${preview ? '' : `<link rel="canonical" href="${baseURL+path}">`}<link rel="icon" href="${base}assets/mark.svg" type="image/svg+xml">
<link rel="preload" href="${base}assets/inter.woff2" as="font" type="font/woff2" crossorigin>
<link href="${base}${spectrumCSS}" rel="stylesheet">
<link href="${base}${siteCSS}" rel="stylesheet">
<script src="${base}${siteJS}" type="module"></script>
</head><body data-base="${base}">${preview ? `<aside aria-label="Release preview">${registryAvailability(publication)}</aside>` : ''}<div id="docs">${markup}</div>
<script type="application/json" id="page-data">${JSON.stringify(props).replaceAll('<','\\u003c')}</script></body></html>`);
}
page('','Native UI for Rust and Slint');

// Convert the trusted local lessons to a small data tree once. The renderer
// turns semantic HTML into the same S2 components for static HTML and React.
function block(node) {
  const tag = node.tagName;
  if (!tag) return node.value || '';
  const attrs = Object.fromEntries(node.attrs.map(a=>[a.name,a.value]));
  if (attrs['data-snippet']) return {tag:'snippet',label:attrs['data-snippet'],body:serialize(node),prompt:attrs.class==='prompt'};
  if (tag==='svg') return {tag,body:serializeOuter(node)};
  const children = node.childNodes.map(block);
  return {tag,attrs,children};
}
function webExample(name,family) {
  const height = {dates:410, menus:350, navigation:330, overlays:390, cards:350, disclosure:330,
    tables:320, collections:310, colors:330, transfer:280, selection:230, identity:250,
    notifications:290, 'text-fields':260}[family] || 192;
  return `<div data-example="${name}" data-height="${height}"></div>`;
}
function doc(path,title,category,html,family=null) {
  const sections=[];
  const content=html.replace(/<h2>(.*?)<\/h2>/g,(_,name)=>{
    const id=sectionId(name);
    sections.push([id,name]);
    return `<h2 id="${id}">${name}</h2>`;
  });
  const base='../'.repeat(path.split('/').filter(Boolean).length);
  const fragment=parseFragment(content.replaceAll('~/site/',base));
  put(path+'page.md',pageMarkdown(title,baseURL+path,fragment,releaseLabel,preview));
  const blocks=fragment.childNodes.map(block).filter(b=>typeof b!=='string'||b.trim());
  page(path,title,{category,family:family?.id||null,sections,blocks});
}
agentGuide({baseURL,entries,put,doc,icon,code,esc,firstWindow:lessons[0].text,active:publication,anchors,windows,editorLab});
for (const [index, {name:file, text}] of lessons.entries()){
  const [path]=guides[index];
  let md=text;
  const title=md.split('\n')[0].slice(2);
  md=md.slice(title.length+2).trim().replaceAll('](First-Window)','](~/site/guides/first-window/)')
    .replaceAll('](Settings-Panel)','](~/site/guides/settings-panel/)')
    .replaceAll('](Visual-Tour)','](~/site/examples/)')
    .replaceAll(source+'docs/components.md','~/site/components/')
    .replace(/\[Continue to the settings panel\]\(.*\)$/,'');
  if (file==='Visual-Tour') md=md.replace(/^!\[.*$/m,'NATIVEIMAGE')
    .replace(/^\[Watch the 7\.5-second.*?\)\. Both/m,'Both')
    .replace('[See all '+releaseLabel+' imports and examples]', '[Browse the component directory]');
  let n=0;
  const renderer = new marked.Renderer();
  renderer.code=({text,lang})=>code(text,lang,index===0?['Shell','Cargo.toml','build.rs','ui/main.slint','src/main.rs'][n++]:'ui/main.slint');
  let html=marked.parse(md,{renderer}).replaceAll('<table>','<div class="table"><table>').replaceAll('</table>','</table></div>')
    .replace('<p>NATIVEIMAGE</p>','<figure></figure>');
  if (file==='First-Window') html=preserveDownloadAnchors(html,anchors);
  if (file==='Visual-Tour') html=html.replace('<h2>Sources and credits</h2>',`<h2>Web reference</h2>
    <p>This site uses Adobe React Spectrum 2 for its layout, navigation, typography and controls. The interactive demos in the <a href="~/site/components/">component directory</a> and on the homepage use Adobe’s <a href="https://github.com/adobe/react-spectrum/tree/064154814f6de5cd96968947b982431f8e6ff605/packages/%40react-spectrum/s2">@react-spectrum/s2 1.8.2</a> in your browser. Some examples show several parts together. Open a menu or dialog to see its contents.</p>
    <p>These demos illustrate upstream behavior. They use Inter in place of the Adobe font loader. Native rendering, keyboard behavior and platform support can differ. The Chrovelleaf application runs with Rust, Slint and winit, without React, JavaScript or a WebView. See each import’s test conditions and known differences.</p>
    <p><a href="~/site/web/notices.txt">Web package licenses and modifications</a></p><h2>Sources and credits</h2>`);
  if(index<2) html+=`<a class="next-page" href="~/site/${guides[index+1][0]}">${guides[index+1][1]}</a>`;
  doc(path,title,['Getting started','Tutorial','Examples'][index],html);
}
doc('platforms/','Platform support','Compatibility',`<p>Use ${releaseLabel} with Rust 1.95 or newer, Slint 1.19.1 and the winit backend. The application owns the window and event loop.</p>
<h2>Windows</h2><p><b>Supported on Windows 11 x64.</b> Install the MSVC toolchain, Visual Studio C++ build tools and the Windows SDK. The stock <a href="~/site/guides/first-window/">first window</a> was verified with Rust 1.95 and uses Slint’s software renderer.</p>
<h2>Linux</h2><p><b>Beta.</b> The ${preview ? '0.1.0' : releaseLabel} Wayland and X11 clients ran on Fedora 44 in WSLg, with XWayland for X11. Earlier builds also ran on private Weston and Xvfb displays. Native Linux desktop timing and compositor differences still need hardware testing.</p>
<p><a href="${source}docs/linux-wslg.md">Set up Fedora under WSLg</a> · <a href="${source}docs/linux-servers.md">Earlier virtual display checks</a></p>
<h2>macOS</h2><p><b>Unsupported.</b> Earlier Intel and Apple Silicon compile checks are available. ${releaseLabel} has no Mac desktop verification.</p>
<h2>Choosing a package</h2><p>${preview ? `${registryAvailability(publication)} Follow the <a href="~/site/guides/first-window/">local archive setup</a> with the retained <code>${archiveName}</code>. The retained <code>${bundleName}</code> adds native accessibility and overlay behavior through patched dependencies.`
  : `${registryUpload ? 'Start with the <a href="~/site/guides/first-window/">exact crates.io build dependency</a> or the verified GitHub archive for a local path.' : 'Start with the <a href="~/site/guides/first-window/">stock Cargo archive</a>.'} The <a href="${archive+bundleName}">matching extended bundle</a> adds native accessibility and overlay behavior through patched dependencies.`} <a href="${source}docs/build.md#choose-a-runtime">Compare the profiles and their limits</a>. Compare the ${preview ? 'retained files with their accompanying <code>SHA256SUMS</code>' : `download against its entry in <a href="${archive}SHA256SUMS">SHA256SUMS</a>`}. Follow the <a href="${source}docs/distribution.md">licensing and distribution guide</a> before shipping an application.</p>
<p>See the <a href="${evidence}">version-specific checks</a> for packaging and downstream evidence.</p>
${anchors.upgradeAliases.map(id=>`<a id="${id}"></a>`).join('')}<h2>Upgrading to ${releaseLabel}</h2>
<p>Keep the <code>@chrovelleaf</code> import and <code>library_paths()</code> build setup. Pin the resolved package to <code>${version}</code>.</p>
${editorLab ? `<p>For resizable file browsers, combine <a href="~/site/components/TreeView/">TreeView</a> with <a href="${source}docs/splitter.md">Splitter</a> and <a href="${source}docs/scroll-indicator.md">ScrollIndicator</a>. The <a href="${source}docs/two-files/README.md">packaged two-file editor</a> shows how to keep file selection and the active buffer in sync.</p>` : ''}
<ul><li>Use the extended bundle for one-step undo of text replacement. Stock Slint 1.19.1 still records deletion and insertion separately. <a href="${source}docs/text-fields-verification.md#selection-replacement-history">Replacement history</a></li>
<li>Set <code>notify-on-fine-escape: false</code> on <code>TableView</code> to dismiss a fine-pointer edit without a cancellation callback. The default preserves existing handlers. Explicit Cancel and coarse-pointer Escape still notify. <a href="${source}docs/tables-contract.md#model-and-input">Table editing rules</a></li>
<li>On Windows, the opt-in NumberField handoff lets Shift+Tab pass ${windows.focus} after a custom sibling explicitly clears focus. Call <code>remember_before_clear()</code> immediately before the clear through <code>windows-host</code> or the low-level adapter. ${windows.fallback} <a href="${source}docs/numberfield-stock-tab.md#${windows.regression}">Windows regression</a> · <a href="${source}docs/windows-host.md">Windows host setup</a></li></ul>
<p>Use the stock <a href="${source}docs/overlays.md#stock-modal-commands">guarded dialog setup</a> for background commands. Stock Slint may still expose covered content as disabled or readable. The extended profile provides full provider-tree isolation. ${windows.table} <a href="${source}docs/tables-accessibility.md#adapter-limits">Table accessibility limits</a></p>
<p><a href="${releaseNotes}">Release notes and known limits ${icon('out',14)}</a> · <a href="${release}">${preview ? 'Frozen source revision' : 'GitHub downloads'}</a></p>`);
page('components/','Components');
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
const descriptions = {
  Button:'Run a command such as saving changes. Handle the activated callback to update your application state.',
  Collection:'Pass rows to a list with this data model.',
  Divider:'Separate related content or controls with a horizontal or vertical rule.',
  Switch:'Turn a setting on or off.'
};
for (const f of families) for (const entry of f.controls) {
  const {name,file,members,verification,alias,sample,usage}=entry;
  const imported = alias && alias!==name ? name+' as '+alias : name;
  const lesson = ['Button','Divider'].includes(name) ? 'guides/first-window/#build-the-ui'
    : ['Checkbox','RadioGroup','Switch'].includes(name) ? 'guides/settings-panel/#bind-the-draft-settings' : '';
  const ref=(path,label)=>`<a href="${source}docs/${path}">${label} ${icon('out',14)}</a>`;
  const rows=members.map(([key,type,role])=>`<tr><th scope="row"><code>${esc(key)}</code></th><td><code>${esc(type)}</code></td><td>${esc(role)}</td></tr>`);
  const related=f.controls.filter(e=>e!==entry).map(e=>`<a href="~/site/${linkTo(e.name)}">${e.name}</a>`);
  const hostGuide = ['Dialog','AlertDialog','DialogTrigger','ActionBar'].includes(name)
    ? `<p>Use the ${ref('overlays.md#stock-modal-commands','guarded dialog setup')} to limit commands to the active modal layer.</p>`
    : ['NumberField','Menu','MenuTrigger','SubmenuTrigger'].includes(name)
      ? `<p>For stock Slint on Windows, see the opt-in ${ref('windows-host.md','Windows host setup')}.</p>` : '';
  const historyGuide = ['TextField','TextArea','SearchField'].includes(name)
    ? `<p>The extended workspace groups a selection replacement into one undo step. Stock Slint 1.19.1 keeps separate deletion and insertion steps. ${ref('text-fields-verification.md#selection-replacement-history','Replacement history')}</p>` : '';
  const interactionGuide = {
    ...editorLab && {
      Tabs: `<p>When file titles change at a fixed width, set <code>remeasure-on-content-change: true</code> to let the tab strip switch to a picker. ${ref('disclosure-contract.md#titles-that-change-at-a-fixed-width','Dynamic tab titles')}</p>`,
      TreeView: `<p>Use <code>decoration-for</code> to show file state by key. Keep the real hierarchy and bound visual indentation with <code>max-indent</code>. ${ref('two-files/README.md','Two-file editor')} · ${ref('splitter.md','Resize a pane')}</p>`,
      ListView: `<p>Enable <code>highlight-descriptions</code> and supply <code>format-description</code> to highlight search hits. Keep the plain description for accessibility. ${ref('collections.md#highlight-search-results','UTF-8 hit ranges')} · ${ref('scroll-indicator.md','Scroll position')}</p>`,
      TextField: `<p>Set <code>password: true</code> for masked entry. The application owns storage and clearing. ${ref('text-fields-contract.md#masked-entry','Password handling')}</p>`,
      ProgressBar: `<p>Update the bar continuously and publish labels only when the displayed number changes. ${ref('two-files/updates.md','Run the live updates exercise')}</p>`,
      SegmentedControl: `<p>Use segments to switch views and a radio group to choose one permission. ${ref('two-files/choices.md','Try both with the keyboard')}</p>`,
    },
    NumberField: `<p>On Windows, register the handoff immediately before a focused custom sibling clears its focus. Shift+Tab can then pass ${windows.focus}. ${ref('numberfield-stock-tab.md#when-the-host-explicitly-clears-a-sibling','Custom focus handoff')} · ${ref('numberfield-stock-tab.md#'+windows.regression,'Windows regression')}</p>`,
    TableView: `<p>Set <code>notify-on-fine-escape: false</code> to dismiss a fine-pointer edit without calling <code>edit-canceled</code>. The default preserves existing handlers. ${ref('tables-contract.md#model-and-input','Table editing rules')}</p><p>${windows.table} ${ref('tables-accessibility.md#adapter-limits','Table accessibility limits')}</p>`,
  }[name] ?? '';
  doc(linkTo(name), name, f.title,`<p>${descriptions[name] || purpose[f.id]}</p>
  ${webExample(name,f.id)}
  ${code('import { '+imported+' } from "@chrovelleaf";','slint','Slint import')}
  <p>New to Slint? <a href="~/site/guides/first-window/">Register the library in your application.</a></p>
  ${sample?`<h2>In context</h2><p>See the surrounding imports and bindings in the <a href="${sample.url}">native example source ${icon('out',14)}</a>.</p>
  ${code(sample.block,'slint','Slint example excerpt')}`:''}
  ${lesson?`<p><a href="~/site/${lesson}">Follow the step-by-step tutorial ${arrow}</a></p>`:''}
  <h2>API reference</h2>
  ${rows.length?`<p>Selected Slint declarations from ${releaseLabel}, including inherited members. See the family guide for defaults and usage.</p>
  <div class="table"><table class="slint-api"><thead><tr><th scope="col">Name</th><th scope="col">Type or signature</th><th scope="col">Kind</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`:''}
  <p>${ref(f.api,'Family guide')} · <a href="${source+file}">Slint source ${icon('out',14)}</a></p>
  ${hostGuide}${interactionGuide}${historyGuide}
  <h2>Run the example</h2>
  <p>From the root of the <a href="${repo}/tree/${revision}">${releaseLabel} source checkout</a>, run the family example with its lockfile.</p>
  ${code(f.command,'sh','Shell')}
  <p><a href="${usage || f.exampleURL}">Example source ${icon('out',14)}</a></p>
  <h2>Platform evidence</h2><p>These are the strongest recorded checks for this import. “Compared” covers specific cases against the pinned reference. See <a href="~/site/platforms/">platform support</a> for release status.</p>
  <div class="evidence">${Object.entries(targets).map(([id,title])=>`<div>${title}<b>${labels[verification[id].status]}</b></div>`).join('')}</div>
  <p>${ref(f.verification,'Test conditions')} · ${ref(f.differences,'Known differences')}</p>
  ${related.length?'<h2>Related imports</h2><div class="related">'+related.join('')+'</div>':''}`,f);
}
console.log('Built '+entries.length+' import pages in '+families.length+' families plus overview, guides, examples and platforms.');
