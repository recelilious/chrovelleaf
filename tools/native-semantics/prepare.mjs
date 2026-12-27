// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {relocateManifest} from '../distribution/manifest.mjs';
import {cachedRegistryArchives, prepareSources} from './sources.mjs';

const {values: {menus, tables, overlays, actions, collections, selection, numbers, dates, performance, 'text-fields': textFields, 'disclosure-focus': disclosureFocus,
  'divider-placement': dividerPlacement, 'windows-unicode-packets': windowsUnicodePackets, 'fast-rendering': fastRendering,
  'incremental-text': incrementalText},
  positionals: [mode, input, output, checkout, ...extra]} = parseArgs({
  allowPositionals: true,
  options: {menus: {type: 'boolean'}, tables: {type: 'boolean'}, overlays: {type: 'boolean'}, actions: {type: 'boolean'}, collections: {type: 'boolean'},
    selection: {type: 'boolean'}, numbers: {type: 'boolean'}, dates: {type: 'boolean'}, performance: {type: 'boolean'},
    'text-fields': {type: 'boolean'}, 'disclosure-focus': {type: 'boolean'},
    'divider-placement': {type: 'boolean'}, 'windows-unicode-packets': {type: 'boolean'}, 'fast-rendering': {type: 'boolean'},
    'incremental-text': {type: 'boolean'}},
});
assert(['stock', 'extended'].includes(mode) && input && output && extra.length === 0
  && [menus, tables, overlays, actions, collections, selection, numbers, dates, performance, textFields, disclosureFocus].filter(Boolean).length <= 1
  && (!(dividerPlacement || windowsUnicodePackets || fastRendering || incrementalText) || mode === 'extended'),
  'Usage: node tools/native-semantics/prepare.mjs <stock|extended> <chrovelleaf-VERSION.crate> <new directory> [candidate checkout] [--menus | --tables | --overlays | --actions | --collections | --selection | --numbers | --dates | --performance | --text-fields | --disclosure-focus] [--divider-placement] [--windows-unicode-packets] [--fast-rendering] [--incremental-text]');
const source = resolve(input);
const destination = resolve(output);
const project = resolve(checkout ?? fileURLToPath(new URL('../../', import.meta.url)));
const example = menus ? 'menus-consumer' : tables ? 'tables' : overlays ? 'consumer'
  : actions ? 'actions' : collections ? 'collections' : selection ? 'selection' : numbers ? 'numbers' : dates ? 'dates-consumer'
    : textFields ? 'text-fields' : disclosureFocus ? 'disclosure' : null;
const fixture = performance ? join(project, 'tools', 'performance') : example ? join(project, 'examples', example)
  : join(project, 'tools', 'native-semantics', 'consumer');
const lockfile = join(project, 'examples', 'consumer', 'Cargo.lock');

const archives = mode === 'extended' ? cachedRegistryArchives(lockfile, dividerPlacement || fastRendering, windowsUnicodePackets, incrementalText) : undefined;
mkdirSync(destination);
const {directory: packageDirectory} = prepareSources({archive: source, destination, registry: archives,
  requireActionBar: actions, dividerPlacement, windowsUnicodePackets, fastRendering, incrementalText});
const consumer = join(destination, 'consumer');
const standard = !example && !performance;
if (standard) {
  cpSync(fixture, consumer, {recursive: true});
} else {
  mkdirSync(consumer);
  const ui = disclosureFocus ? ['main.slint', 'accordion-parts.slint', 'tabs-overflow.slint'] : ['ui'];
  // The numbers fixture compiles its comparison inputs with include_str!.
  const cases = numbers ? ['currency-cases.tsv', 'locale-cases.tsv', 'range-track-cases.tsv'] : [];
  for (const entry of ['Cargo.toml', 'build.rs', 'src', ...ui, ...cases]) {
    cpSync(join(fixture, entry), join(consumer, entry), {recursive: true});
  }
  const examples = join(fixture, 'examples');
  if (existsSync(examples)) cpSync(examples, join(consumer, 'examples'), {recursive: true});
}
const manifest = join(consumer, 'Cargo.toml');
const sourceManifest = readFileSync(manifest, 'utf8');
const relocated = relocateManifest(sourceManifest, new Set(['chrovelleaf']),
  path => standard || resolve(fixture, path) === project, '../' + packageDirectory);
assert(relocated.includes(`path = "../${packageDirectory}"`), 'Expected a Chrovelleaf path dependency in ' + fixture);
writeFileSync(manifest, relocated);
cpSync(example || performance ? join(fixture, 'Cargo.lock') : lockfile, join(consumer, 'Cargo.lock'));
if (archives) {
  const overrides = archives.map(({name, stem}) => name + ' = { path = "../vendor/' + stem + '" }');
  appendFileSync(join(consumer, 'Cargo.toml'), '\n[patch.crates-io]\n' + overrides.join('\n') + '\n');
}
writeFileSync(join(destination, 'mode.txt'), mode + '\n');
console.log('Prepared ' + mode + ' consumer at ' + consumer);
