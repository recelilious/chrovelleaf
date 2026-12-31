// SPDX-License-Identifier: Apache-2.0
// Build a single, script-free reader from the audited package, without a checkout.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, posix} from 'node:path';
import {marked} from 'marked';
import {parseFragment, serialize} from 'parse5';
import {headingId} from '../tools/component-index.mjs';

const [folder, output, ...extra] = process.argv.slice(2);
assert(folder && output && !extra.length, 'Usage: node website/offline.mjs UNPACKED_PACKAGE NEW_FILE.html');
const bytes = file => readFileSync(join(folder, file));
const read = file => bytes(file).toString('utf8');
const inventory = JSON.parse(read('distribution-inventory.json')).files;
const id = file => file.replaceAll('/', '-').replaceAll('.', '-');
const esc = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const safe = file => {
  assert(Object.hasOwn(inventory,file) && /^[\w./-]+$/.test(file) && !file.startsWith('/') &&
    posix.normalize(file) === file && !file.startsWith('../'), 'Missing package file: ' + file);
  return file;
};
const documents = new Map();
const sources = new Set();
const ids = new Set();
const targets = [];
const prose = node => node.value ?? (node.childNodes ?? []).map(prose).join('');
const visit = (node, fn) => {fn(node); for (const child of node.childNodes ?? []) visit(child,fn);};
function anchor(name) {
  assert(!ids.has(name), 'Duplicate ID ' + name);
  ids.add(name);
  return name;
}

function render(file) {
  const root = parseFragment(marked.parse(read(safe(file))));
  const prefix = anchor(id(file));
  let title;
  visit(root, node => {
    const attr = name => node.attrs?.find(a=>a.name === name);
    if (/^h[1-6]$/.test(node.tagName)) {
      const label = prose(node);
      title ??= label;
      const base = prefix + '--' + headingId(label);
      let name = base;
      for (let i=1;ids.has(name);i++) name = base + '-' + i;
      node.attrs.push({name:'id',value:anchor(name)});
    }
    if (node.tagName === 'img') {
      const src = attr('src');
      if (src.value.startsWith('https://')) {
        const alt = attr('alt').value;
        Object.assign(node,parseFragment('<a href="' + esc(src.value) + '">' + esc(alt) + ' (online image)</a>').childNodes[0]);
      } else {
        const target = safe(posix.join(posix.dirname(file),src.value));
        assert(target.endsWith('.png'));
        src.value = 'data:image/png;base64,' + bytes(target).toString('base64');
      }
    }
    if (node.tagName !== 'a') return;
    const link = attr('href');
    if (!link || /^(https?:|mailto:)/.test(link.value)) return;
    const [path, hash] = link.value.split('#');
    const dest = path ? safe(posix.join(posix.dirname(file),decodeURIComponent(path))) : file;
    if (!dest.endsWith('.md')) sources.add(dest);
    const name = id(dest) + (hash ? '--' + decodeURIComponent(hash) : '');
    targets.push({file, link:link.value, name});
    link.value = '#' + name;
  });
  documents.set(file,{title:title || file,html:serialize(root)});
}

const exercises = ['docs/two-files/updates.md','docs/two-files/choices.md'];
const start = ['docs/two-files/README.md',...exercises.filter(file=>Object.hasOwn(inventory,file)),
  'docs/editor-integration.md','docs/splitter.md','docs/build.md','docs/components.md'];
for (const file of new Set([...start,...Object.keys(inventory).filter(f=>f.endsWith('.md')).sort()])) render(file);
for (const file of Object.keys(inventory)) {
  if (file.startsWith('docs/two-files/') && !/\.(md|png)$/.test(file)) sources.add(file);
}
for (const file of sources) {
  anchor(id(file));
  documents.set(file,{title:file,html:'<h2>'+esc(file)+'</h2><pre><code>'+esc(read(file))+'</code></pre>'});
}
const missing=targets.filter(t=>!ids.has(t.name));
assert(!missing.length, 'Missing internal links: ' + JSON.stringify(missing));
const revision=JSON.parse(read('.cargo_vcs_info.json')).git.sha1.slice(0,8);
const sections = Array.from(documents);
const toc = sections.map(([file,doc])=>'<a href="#'+id(file)+'">'+esc(doc.title)+'</a>').join('\n');
const body = sections.map(([file,doc])=>'<article id="'+id(file)+'"><a class="top" href="#contents">Contents ↑</a>'+
  '<small>'+esc(file)+'</small>'+doc.html+'</article>').join('\n');

const style = readFileSync(new URL('./offline.css',import.meta.url),'utf8');
writeFileSync(output, '<!doctype html><html lang="en"><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'">'+
  '<title>Chrovelleaf · Offline guide</title><style>'+style+'</style><body>'+
  '<a class="skip" href="#'+id(start[0])+'">Skip to tutorial</a>'+
  '<nav id="contents"><strong>Chrovelleaf</strong><small>Offline guide · '+esc(revision)+'</small>'+
  '<p>Use Find to search the whole guide. Links marked ↗ open online.</p>'+toc+'</nav><main>'+body+'</main></body></html>',
  {flag:'wx'});
console.log(documents.size+' sections, '+targets.length+' internal references, source '+revision);
