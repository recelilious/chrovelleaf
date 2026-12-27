// SPDX-License-Identifier: Apache-2.0
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
const require = createRequire(new URL('../reference/package.json', import.meta.url));
const {style, color} = require('@react-spectrum/s2/style');

// Use Adobe's compiler in the local build. Only the generated classes and
// stylesheet reach the page. The server and browser share one class map.
export function spectrumStyles() {
  const rules = {
    display:{font:{default:'heading-xl',touch:'heading-lg',sm:'heading-2xl',md:'heading-3xl'},color:'heading'},
    brand:{font:{default:'heading-xs',touch:'heading-2xs',sm:'heading-sm'},color:'heading'},
    h1:{font:{default:'heading-xl',sm:'heading-2xl'},color:'heading'},
    h2:{font:{default:'heading-lg',sm:'heading-xl'},color:'heading'},
    h3:{font:'heading-lg',color:'heading'},
    title:{font:'title-lg',color:'heading'},
    body:{font:{default:'body',sm:'body-lg'},color:'body'},
    lead:{font:{default:'body-lg',touch:'body',sm:'body-xl'},color:'body'},
    ui:{font:'ui'},
    small:{font:'body'},
    detail:{font:'detail',color:'neutral-subdued'},
    muted:{color:'neutral-subdued'},
    accent:{color:'accent-1000'},
    layer1:{backgroundColor:'layer-1'},
    layer2:{backgroundColor:'layer-2'},
    panel:{borderRadius:'xl',backgroundColor:'layer-2'},
    border:{borderColor:'gray-200',borderWidth:1,borderStyle:'solid'},
    file:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,
      paddingX:16,paddingY:8,backgroundColor:'layer-2',font:'ui'},
    note:{padding:16,borderRadius:'lg',backgroundColor:'layer-1'},
    grid:{display:'grid',gap:12},
    row:{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'},
    code:{font:'code'},
    scroll:{borderRadius:'lg',backgroundColor:'layer-1',padding:16}
  };
  const css = new Set();
  const compiler = {addAsset(asset){css.add(asset.content);}};
  const classes = Object.fromEntries(Object.entries(rules).map(([name,rule])=>[
    name,style.call(compiler,rule).trim()
  ]));
  const palette = {base:'gray-25',ink:'gray-900',sub:'gray-700',muted:'gray-600',
    accent:'accent-1000',well:'gray-50',paper:'gray-75',border:'gray-200',
    code:'indigo-1000',string:'green-1000',symbol:'red-1000',highlight:'blue-200',
    lilac:'indigo-100',sky:'blue-100',mint:'seafoam-100'};
  const variables = Object.entries(palette).map(([role,key])=>'--'+role+':'+color(key)+';').join('');
  writeFileSync('dist/web/spectrum.css',':root{'+variables+'}\n'+[...css].join('\n'));
  return {name:'spectrum-classes',setup(builder){
    builder.onResolve({filter:/^site-styles$/},()=>({path:'site-styles',namespace:'spectrum'}));
    builder.onLoad({filter:/.*/,namespace:'spectrum'},()=>({contents:'export const s='+JSON.stringify(classes)}));
  }};
}
