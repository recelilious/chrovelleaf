// SPDX-License-Identifier: Apache-2.0
import {build} from '../reference/node_modules/esbuild/lib/main.js';
import {existsSync,mkdirSync,readFileSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spectrumStyles} from './styles.mjs';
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
  const icons = new Set();
  for (const output of Object.values(meta.outputs)) {
    for (const [input,{bytesInOutput}] of Object.entries(output.inputs)) {
      if (!bytesInOutput || !input.includes('node_modules/')) continue;
      const name = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input)[1];
      names.add(name);
      if (input.includes('/@react-spectrum/s2/icons/')) icons.add(input.split('/').at(-1));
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
    'Chrovelleaf documentation · Site and browser example notices',
    'The site and examples use Adobe React Spectrum 2, copyright Adobe and contributors.\n'+
    s2.repository+'/tree/'+s2.commit+'/packages/%40react-spectrum/s2\n'+
    'Header, navigation, search, section links, Markdown tools and example layouts adapted from Adobe s2-docs (Apache-2.0).\n'+
    s2.repository+'/tree/'+s2.commit+'/packages/dev/s2-docs/src\n'+
    'Spectrum UI and workflow icon components, Copyright 2024 Adobe. All rights reserved.\n'+
    'Compiled package modules under @react-spectrum/s2/icons/ (Apache-2.0)\n'+
    [...icons].sort().join(', ')+'\n'+
    'The local build bundles and minifies the modules. It omits the remote font loader and uses Inter.\n'+
    'This distribution is independent of Adobe. These browser packages are separate from the native library.',
    inventory.join('\n'),
    ...Array.from(sections,([license,names])=>names.join(', ')+'\n\n'+license)
  ].join('\n\n---------------------------------------------------------\n\n')+'\n';
}

export async function buildBrowser(entries, output, preview) {
  assert.equal(checkPackage(s2.name).gitHead,s2.commit);
  assert.equal(checkPackage(s2.name).version,s2.version);
  assert.equal(lock['node_modules/'+s2.name].integrity,s2.integrity);
  const groups = {};
  const entryPoints = {frame:'demos/frame.jsx',site:'site.jsx'};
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
  const web = join(output, 'web');
  mkdirSync(web,{recursive:true});
  // Keep old cached demo frames from accepting a new control protocol.
  const digest=createHash('sha256');
  for (const path of ['browser.mjs','playground.mjs','../reference/package-lock.json',
      ...readdirSync('demos').sort().map(name=>'demos/'+name)]) {
    digest.update(path).update(readFileSync(path));
  }
  const version=digest.digest('hex').slice(0,16);
  const common = {
    nodePaths:[modules],bundle:true,target:'es2022',external:['../assets/inter.woff2'],
    define:{'process.env.NODE_ENV':'"production"',DEMO_VERSION:JSON.stringify(version)},
    plugins:[spectrumStyles(join(web,'spectrum.css')),{name:'local-fonts',setup(builder){
      builder.onLoad({filter:/[\\/]s2[\\/]dist[\\/]private[\\/]Fonts\.mjs$/},()=>
        ({contents:'export const Fonts = () => null;',loader:'js'}));
    }}]
  };
  const {metafile} = await build({
    ...common,entryPoints,outdir:web,splitting:true,format:'esm',minify:true,
    chunkNames:'chunks/[name]-[hash]',metafile:true,legalComments:'eof'
  });
  // Render exactly the same component tree into the initial HTML. Keep the
  // Node renderer in the disposable local cache, outside the Pages output.
  const renderer = preview ? join(output, '.render.cjs') : resolve('node_modules/.cache/chrovelleaf-render.cjs');
  let render;
  try {
    await build({...common,platform:'node',conditions:['module'],mainFields:['module','main'],
      stdin:{contents:`import React from 'react';
      import {renderToString} from 'react-dom/server';
      import {Site} from './site.jsx';
      export const render = props=>renderToString(React.createElement(Site,props));`,resolveDir:process.cwd()},
      loader:{'.css':'empty'},format:'cjs',outfile:renderer});
    ({render} = createRequire(import.meta.url)(renderer));
  } finally {
    if (preview && existsSync(renderer)) unlinkSync(renderer);
  }
  for (const file of Object.keys(metafile.outputs)) {
    assert(!/typekit\.net|fonts\.adobe\.com/.test(readFileSync(file,'utf8')),file+' loads external fonts');
  }
  writeFileSync(join(web,'notices.txt'),notices(metafile));
  writeFileSync(join(web,'groups.js'),
    "try{document.documentElement.dataset.colorScheme=parent.document.documentElement.dataset.colorScheme||'light'}catch{}\n"+
    'window.demoGroups = '+JSON.stringify(groups)+';\n');
  writeFileSync(join(web,'demo.html'),`<!doctype html>
<html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'">
<style>html,body{background:transparent}html[data-color-scheme=dark]{color-scheme:dark}</style>
<title>Adobe Spectrum 2 · Web reference only</title><script src="groups.js?v=${version}"></script>
<link rel="stylesheet" href="frame.css?v=${version}"><script src="frame.js?v=${version}" type="module"></script>
</head><body><div id="app"></div></body></html>`);
  console.log('Embedded '+Object.keys(groups).length+' web reference entries from '+s2.name+' '+s2.version+'.');
  return {groups,render};
}
