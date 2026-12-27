// SPDX-License-Identifier: Apache-2.0
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
const require = createRequire(new URL('../reference/package.json', import.meta.url));
process.env.NODE_ENV = 'production';
const {style, color, baseColor, focusRing, space, lightDark} = require('@react-spectrum/s2/style');

// Use Adobe's compiler in the local build. Only the generated classes and
// stylesheet reach the page. The server and browser share one class map.
export function spectrumStyles() {
  // Adapted from Adobe's s2-docs Header, Link and SearchMenuTrigger (Apache-2.0).
  // Keep React Aria interaction states in the S2 macro, including keyboard focus.
  const surface = {
    ...focusRing(), display:'flex', alignItems:'center', borderRadius:'lg',
    transition:'default', textDecoration:'none', color:'neutral', font:'ui',
    backgroundColor:{...baseColor('gray-100'),default:'transparent'}
  };
  const rules = {
    searchOverlay:{backgroundColor:'transparent-black-500'},
    searchPanel:{backgroundColor:'layer-1',boxShadow:'elevated',borderRadius:'xl',
      outlineStyle:'solid',outlineWidth:1,outlineColor:lightDark('transparent-white-25','transparent-white-100')},
    transition:{transition:'default'},
    docPanel:{backgroundColor:'base',borderRadius:'xl',boxShadow:'emphasized'},
    docTitle:{font:{default:'heading-2xl',lg:'heading-3xl'},color:'heading'},
    tocTitle:{font:'title',color:'heading'},
    tocLink:{...focusRing(),minHeight:32,boxSizing:'border-box',paddingX:4,display:'flex',
      alignItems:'center',gap:space(6),font:'ui',color:'neutral',fontWeight:{default:'normal',isCurrent:'bold'},
      textDecoration:'none',borderRadius:'default',transition:'default'},
    tocMark:{width:2,height:'[1lh]',flexShrink:0,borderRadius:'full',transition:'default',
      backgroundColor:{default:'transparent',isHovered:'gray-400',isCurrent:'gray-800'}},
    navLink:{...surface,height:32,paddingX:'edge-to-text'},
    navIcon:{...surface,height:32,paddingX:space(6)},
    navHome:{...surface,minHeight:48,paddingX:12,columnGap:space(10)},
    themeButton:{...surface,size:32,borderWidth:0,justifyContent:'center'},
    searchButton:{
      ...focusRing(),height:40,boxSizing:'border-box',paddingStart:'pill',paddingEnd:8,
      borderRadius:'full',borderWidth:2,borderStyle:'solid',transition:'default',
      borderColor:{default:'gray-300',isHovered:'gray-400',isFocusVisible:'gray-900'},
      backgroundColor:'gray-25',font:'ui-lg',color:'neutral-subdued',cursor:'text',
      display:'flex',alignItems:'center',gap:'text-to-visual'
    },
    shortcut:{marginStart:'auto',font:'detail',color:'detail',backgroundColor:'layer-1',
      paddingY:2,paddingX:8,borderRadius:'xl',borderWidth:1,borderStyle:'solid',borderColor:'gray-200'},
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
  const classes = Object.entries(rules).map(([name,rule])=>{
    const value=style.call(compiler,rule);
    // The compiler returns a class resolver for rules with interactive states.
    return name+':'+(typeof value==='function' ? value.toString() : JSON.stringify(value.trim()));
  });
  const palette = {base:'gray-25',ink:'gray-900',sub:'gray-700',muted:'gray-600',
    accent:'accent-1000',well:'gray-50',paper:'gray-75',border:'gray-200',
    code:'indigo-1000',string:'green-1000',symbol:'red-1000',highlight:'blue-200',
    lilac:'indigo-100',sky:'blue-100',mint:'seafoam-100'};
  const variables = Object.entries(palette).map(([role,key])=>'--'+role+':'+color(key)+';').join('');
  writeFileSync('dist/web/spectrum.css',':root{'+variables+'}\n'+[...css].join('\n'));
  return {name:'spectrum-classes',setup(builder){
    builder.onResolve({filter:/^site-styles$/},()=>({path:'site-styles',namespace:'spectrum'}));
    builder.onLoad({filter:/.*/,namespace:'spectrum'},()=>({contents:'export const s={'+classes.join(',')+'}'}));
  }};
}
