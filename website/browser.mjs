// SPDX-License-Identifier: Apache-2.0
import {build} from '../reference/node_modules/esbuild/lib/main.js';
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const modules = resolve('../reference/node_modules');
const json = file=>JSON.parse(readFileSync(file,'utf8'));
const {s2} = json('../research/upstreams.json');
const lock = json('../reference/package-lock.json').packages;
function checkPackage(name) {
  const pkg = json(join(modules,name,'package.json'));
  assert.equal(pkg.version,lock['node_modules/'+name].version,name);
  return pkg;
}

// Keep redistribution notices for dependencies that contribute bytes to the
// actual JS/CSS output, including transitive dependencies and shared chunks.
function notices(meta) {
  const names = new Set();
  for (const output of Object.values(meta.outputs)) {
    for (const [input,{bytesInOutput}] of Object.entries(output.inputs)) {
      if (!bytesInOutput || !input.includes('node_modules/')) continue;
      const name = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input)[1];
      names.add(name);
    }
  }
  const sections = new Map();
  const inventory = [...names].sort().map(name=>{
    const pkg = checkPackage(name);
    const path = join(modules,name);
    const files = readdirSync(path).filter(f=>/^(?:LICEN[SC]E|NOTICE|COPYRIGHT)(?:\.(?:md|txt))?$/i.test(f));
    assert(files.length,name+' needs a license text');
    for (const file of files) {
      const text = readFileSync(join(path,file),'utf8').trim().replaceAll('\r\n','\n');
      if (!sections.has(text)) sections.set(text,[]);
      sections.get(text).push(name);
    }
    return name+' '+pkg.version+' · '+pkg.license;
  });
  assert(names.has(s2.name) && names.has('react') && names.has('react-dom'));
  return [
    'Chrovelleaf documentation · Browser example notices',
    'These examples use Adobe React Spectrum 2, copyright Adobe and contributors.\n'+
    s2.repository+'/tree/'+s2.commit+'/packages/%40react-spectrum/s2\n'+
    'The local build bundles and minifies the modules. It omits the remote font loader and uses Inter.\n'+
    'This distribution is independent of Adobe. These browser packages are separate from the native library.',
    inventory.join('\n'),
    ...Array.from(sections,([license,names])=>names.join(', ')+'\n\n'+license)
  ].join('\n\n---------------------------------------------------------\n\n')+'\n';
}

export async function buildBrowser(entries) {
  assert.equal(checkPackage(s2.name).gitHead,s2.commit);
  assert.equal(checkPackage(s2.name).version,s2.version);
  assert.equal(lock['node_modules/'+s2.name].integrity,s2.integrity);
  const groups = {};
  const entryPoints = {frame:'demos/frame.jsx'};
  for (const filename of readdirSync('demos').filter(f=>f.endsWith('.jsx') && f!=='frame.jsx')) {
    const group = filename.slice(0,-4);
    entryPoints[group] = 'demos/'+filename;
    const source = readFileSync(entryPoints[group],'utf8');
    const map = /export default \{([^{}]+)\};?\s*$/.exec(source);
    assert(map,'Expected a static demo map for '+group);
    for (const item of map[1].split(',').map(s=>s.trim()).filter(Boolean)) {
      const name = item.split(':')[0].trim();
      assert(entries.some(entry=>entry.name===name) && !groups[name],'Unknown or duplicate demo '+name);
      groups[name] = group;
    }
  }
  const {metafile} = await build({
    entryPoints, outdir:'dist/web', bundle:true, splitting:true, format:'esm', minify:true,
    chunkNames:'chunks/[name]-[hash]', metafile:true, legalComments:'eof',
    nodePaths:[modules], target:'es2022', external:['../assets/inter.woff2'],
    define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'local-fonts',setup(builder){
      builder.onLoad({filter:/[\\/]s2[\\/]dist[\\/]private[\\/]Fonts\.mjs$/},()=>
        ({contents:'export const Fonts = () => null;',loader:'js'}));
    }}]
  });
  for (const file of Object.keys(metafile.outputs)) {
    assert(!/typekit\.net|fonts\.adobe\.com/.test(readFileSync(file,'utf8')),file+' loads external fonts');
  }
  writeFileSync('dist/web/notices.txt',notices(metafile));
  writeFileSync('dist/web/groups.js','window.demoGroups = '+JSON.stringify(groups)+';\n');
  writeFileSync('dist/web/demo.html',`<!doctype html>
<html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'">
<title>Adobe Spectrum 2 · Web reference only</title><link rel="stylesheet" href="frame.css">
<script src="groups.js"></script><script src="frame.js" type="module"></script>
</head><body><div id="app"></div></body></html>`);
  console.log('Embedded '+Object.keys(groups).length+' web reference entries from '+s2.name+' '+s2.version+'.');
  return groups;
}
