import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';
import {measureRowText, verifyRowText} from './selection-row-lines.mjs';

const [reference, native, output, option] = process.argv.slice(2);
assert(reference && native && output && (option === undefined || option === '--verify'),
  'Usage: node reference/selection-rows-comparison.mjs REFERENCE NATIVE REPORT [--verify]');
const browser = JSON.parse(await readFile(join(reference,'rows.json'), 'utf8'));
const expected = new Set();
for (const scale of [1,2]) for (const density of ['fine','coarse']) {
  for (const theme of ['light','dark']) for (const dir of ['ltr','rtl']) for (const column of [144,208]) {
    for (const kind of ['checkbox','switch','radio','checkbox-group','radio-group']) {
      expected.add([scale,density,theme,dir,column,kind].join('-'));
    }
  }
}
assert.equal(browser.rows.length, expected.size, 'Expected all 160 reference rows');
const files = new Map();
for (const file of await readdir(native)) {
  const match = /^(.*)\.(\d+)x(\d+)\.rgba$/.exec(file);
  if (!match) continue;
  const [, key, width, height] = match;
  assert(expected.has(key) && !files.has(key), `Unexpected or duplicate native row ${key}`);
  files.set(key, {file, width:Number(width), height:Number(height)});
}
assert.equal(files.size, expected.size, 'Expected all 160 native rows');

function box(image) {
  const {data, width, height} = image;
  const background = data.subarray(0,3);
  let left=width, right=0, top=height, bottom=0, pixels=0;
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const offset=(y*width+x)*4;
    if (!background.some((value,i) => Math.abs(value-data[offset+i])>40)) continue;
    left=Math.min(left,x);
    right=Math.max(right,x+1);
    top=Math.min(top,y);
    bottom=Math.max(bottom,y+1);
    pixels++;
  }
  return {left,right,top,bottom,pixels};
}

function fullRowError(a, b) {
  let error=0;
  const length=Math.max(a.length,b.length);
  for (let i=0; i<length; i+=4) for (let c=0; c<3; c++) {
    // Use each row's own surface color beyond its lower edge.
    error+=Math.abs((a[i+c] ?? a[c])-(b[i+c] ?? b[c]));
  }
  return +(error/(length/4*3)).toFixed(3);
}

const merged=[];
for (const row of browser.rows) {
  const {key, scale, column, kind, dir, coarse, theme} = row;
  assert(expected.delete(key), `Missing or duplicate reference profile ${key}`);
  assert.equal(key,[scale,coarse ? 'coarse':'fine',theme,dir,column,kind].join('-'));
  for (const part of ['label', ...(kind.endsWith('group') ? ['caption','item-help','second','group-help'] : ['help'])]) {
    assert(row.parts[part]?.length > 0, `${key}: no visible Chromium ${part}`);
  }
  const png=PNG.sync.read(await readFile(join(reference,key+'.png')));
  const {width,height,file}=files.get(key);
  const data=await readFile(join(native,file));
  assert.equal(png.width,(column+16)*scale);
  assert.equal(width,png.width);
  assert.equal(data.length,width*height*4);
  assert.deepEqual(data.subarray(0, 3), png.data.subarray(0, 3), `${key}: unmatched host surface`);
  const expectedInk=box(png);
  const observedInk=box({data,width,height});
  const heightDelta=(height-png.height)/scale;
  const nativeParts=measureRowText({data,width,height},row);
  merged.push({key,scale,column,kind,referenceHeight:png.height/scale,nativeHeight:height/scale,
    heightDelta,expectedInk,observedInk,referenceParts:row.parts,nativeParts,fullRowError:fullRowError(png.data,data)});
}
await writeFile(output,JSON.stringify({chromium:browser.version, rows:merged},null,2)+'\n');
if (option==='--verify') for (const row of merged) {
  const {key, scale, kind, column, heightDelta, expectedInk, observedInk} = row;
  assert(Math.abs(heightDelta) <= 25, `${key}: full-row height differs by ${heightDelta} logical px`);
  verifyRowText(row.nativeParts, scale, key);
  assert(observedInk.pixels >= expectedInk.pixels * 0.65, `${key}: incomplete visible content`);
  assert(observedInk.bottom <= row.nativeHeight * scale - 4 * scale, `${key}: bottom help is clipped`);
  assert(observedInk.top >= 6 * scale, `${key}: caption or indicator is clipped`);
  const other=merged.find(sample => sample.key===key.replace('-144-','-208-'));
  if (column===144) {
    assert(other && row.nativeHeight >= other.nativeHeight, `${key}: narrower row shrank vertically`);
    if (kind.endsWith('group')) {
      assert(observedInk.bottom-observedInk.top > 100*scale,`${key}: group captions or help are missing`);
    }
  }
}
console.log(`Compared ${merged.length} complete selection rows.`);
