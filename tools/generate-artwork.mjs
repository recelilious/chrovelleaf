import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = resolve(process.env.ARTWORK_SOURCE_DIR ?? join(root, '.project-local', 'artwork-source'));
const readJson = async path => JSON.parse(await readFile(join(root, path), 'utf8'));
const {s2, tokens} = await readJson('research/upstreams.json');
const lock = await readJson('research/artwork-sources.json');
const s2Path = 'packages/@react-spectrum/s2';
const githubPath = pin => new URL(pin.repository).pathname.slice(1);
const kinds = {Search: 'search', AlertTriangle: 'alert-triangle', Checkmark: 'checkmark',
  Dash: 'dash', Cross: 'cross', Asterisk: 'asterisk'};
const tiers = ['xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', 'xxxxl'];
const controlSizes = ['s', 'm', 'l', 'xl'];

// src/Checkbox.tsx smallerSize, src/Field.tsx FieldLabel and src/ClearButton.tsx.
export const controlTiers = {
  checkmark: ['xs', 's', 'm', 'l'],
  dash: ['xs', 's', 'm', 'l'],
  cross: controlSizes,
  asterisk: ['m', 'm', 'l', 'xl']
};

async function blob(repository, commit, path, expected) {
  const cached = join(cache, commit, path);
  let bytes = await readFile(cached).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!bytes) {
    const response = await fetch(`https://raw.githubusercontent.com/${repository}/${commit}/${path}`,
      {signal: AbortSignal.timeout(20000)});
    assert(response.ok, `${response.status} for ${repository}/${commit}/${path}`);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  const hash = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  assert.equal(hash, expected, `Git blob for ${repository}/${commit}/${path}`);
  await mkdir(dirname(cached), {recursive: true});
  await writeFile(cached, bytes, {flag: 'wx'}).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  return bytes.toString('utf8');
}

function attributes(tag) {
  const entries = [...tag.matchAll(/(?:^|\s)([\w:-]+)="([^"]*)"/g)];
  assert.equal(tag.replace(/(?:^|\s)[\w:-]+="[^"]*"/g, '').trim(), '', 'SVG attribute syntax');
  return Object.fromEntries(entries.map(([, name, value]) => [name, value]));
}

function svgGeometry(source, file) {
  const svg = source.match(/^(?:<\?xml[^?]*\?>\s*)?<svg\s+([^>]+)>([\s\S]*)<\/svg>\s*$/);
  assert(svg, `Expected one plain SVG in ${file}`);
  const {viewBox, ...svgAttributes} = attributes(svg[1]);
  assert(Object.keys(svgAttributes).every(name => ['id', 'xmlns', 'width', 'height'].includes(name)), file);
  const view = viewBox.split(/\s+/).map(Number);
  assert(view.length === 4 && view[0] === 0 && view[1] === 0 && view[2] === view[3] && view[2] > 0, file);
  const pathTag = /<path\s+([^>]+?)\s*\/>/g;
  const paths = [...svg[2].matchAll(pathTag)].map(([, tag]) => {
    const {d, fill, 'stroke-width': strokeWidth, ...other} = attributes(tag);
    assert(d && (fill === undefined || fill === 'var(--iconPrimary, #222)') &&
      (strokeWidth === undefined || strokeWidth === '0') &&
      Object.keys(other).every(name => ['id', 'data-name'].includes(name)), `Unsupported SVG path in ${file}`);
    return d;
  });
  assert(paths.length > 0 && !svg[2].replace(pathTag, '').trim(), `Unsupported SVG content in ${file}`);
  return {viewBox: view.join(' '), viewExtent: view[2], paths};
}

function parseSizes(wrapper, property) {
  const block = wrapper.match(new RegExp(`\\b${property}:\\s*\\{\\s*size:\\s*\\{([^}]+)\\}`));
  assert(block, `Missing glyph ${property} table`);
  return Object.fromEntries([...block[1].matchAll(/(X*[SML]):\s*(\d+)/g)]
    .map(([, tier, value]) => [tier.toLowerCase(), Number(value)]));
}

export async function loadArtwork() {
  const reactBlob = (path, hash) => blob(githubPath(s2), s2.commit, path, hash);
  const workflowBlob = (path, hash) => blob(lock.workflow.repository, lock.workflow.commit, path, hash);
  const [workflowLicense, uiLicense, typography, workflowAssets, ...uiGroups] = await Promise.all([
    workflowBlob('LICENSE', lock.workflow.license),
    reactBlob('LICENSE', lock.ui.license),
    blob(githubPath(tokens), tokens.commit, lock.typography.file, lock.typography.blob),
    Promise.all(Object.entries(lock.workflow.files).map(async ([name, hash]) => {
      const file = `S2_Icon_${name}_20_N.svg`;
      const [reference, licensed] = await Promise.all([
        reactBlob(`${s2Path}/s2wf-icons/${file}`, hash),
        workflowBlob(`icons/assets/svg/${file}`, hash)
      ]);
      assert.equal(reference, licensed, file);
      return {kind: kinds[name], tier: 'control', file, ...svgGeometry(licensed, file)};
    })),
    ...Object.entries(lock.ui.wrappers).map(async ([name, hash]) => {
      const wrapper = await reactBlob(`${s2Path}/ui-icons/${name}.tsx`, hash);
      assert.match(wrapper, /Copyright 2024 Adobe[\s\S]+Apache License, Version 2\.0/);
      const widths = parseSizes(wrapper, 'width');
      assert.deepEqual(widths, parseSizes(wrapper, 'height'));
      const imports = Object.fromEntries([...wrapper.matchAll(/import \w+_(X*[SML]) from '\.\/(S2_\w+\.svg)'/g)]
        .map(([, tier, file]) => [tier.toLowerCase(), file]));
      assert.deepEqual(Object.keys(imports).sort(), Object.keys(widths).sort());
      return Promise.all(tiers.filter(tier => tier in imports).map(async tier => {
        const file = imports[tier];
        assert(Object.hasOwn(lock.ui.files, file), `Missing pin for ${file}`);
        const source = await reactBlob(`${s2Path}/ui-icons/${file}`, lock.ui.files[file]);
        return {kind: kinds[name], tier, file, extent: widths[tier], ...svgGeometry(source, file)};
      }));
    })
  ]);
  const uiAssets = uiGroups.flat();
  assert.deepEqual(uiAssets.map(({file}) => file).sort(), Object.keys(lock.ui.files).sort());
  const typographyTokens = JSON.parse(typography);
  const fieldExtents = [75, 100, 200, 300].map(size => {
    const value = typographyTokens[`line-height-font-size-${size}`].sets.desktop.value;
    assert.match(value, /^\d+px$/);
    return Number.parseInt(value, 10);
  });
  return {workflowLicense, uiLicense, fieldExtents, assets: [...workflowAssets, ...uiAssets]};
}

function returnsBySize(values) {
  return controlSizes.slice(0, -1).map((size, index) => `size == ControlSize.${size} ? ${values[index]} :`)
    .concat(values.at(-1)).join(' ');
}

function generatedSlint(assets, fieldExtents) {
  const tierSelectors = Object.entries(controlTiers).map(([kind, values]) =>
    `        if (kind == SpectrumGlyphKind.${kind}) {\n` +
    `            return ${returnsBySize(values.map(tier => `SpectrumGlyphSize.${tier}`))};\n        }`).join('\n');
  const extents = Object.keys(controlTiers).map(kind => {
    const cases = assets.filter(asset => asset.kind === kind).map(({tier, extent}) =>
      `tier == SpectrumGlyphSize.${tier} ? ${extent}px :`);
    return `        if (kind == SpectrumGlyphKind.${kind}) {\n            return ${cases.join('\n                ')} 0px;\n        }`;
  }).join('\n');
  const drawings = assets.map(({kind, tier, paths, viewExtent, file}) => {
    const when = `if root.kind == SpectrumGlyphKind.${kind}` +
      (tier === 'control' ? '' : ` && root.tier == SpectrumGlyphSize.${tier}`);
    const path = (commands, indent) => [
      'width: 100%;', 'height: 100%;', 'fill: root.foreground;', 'fill-rule: nonzero;',
      `viewbox-width: ${viewExtent};`, `viewbox-height: ${viewExtent};`, `commands: ${JSON.stringify(commands)};`
    ].map(line => `${indent}${line}`).join('\n');
    const drawing = paths.length === 1 ? `    ${when}: Path {\n${path(paths[0], '        ')}\n    }` :
      `    ${when}: Rectangle {\n        width: 100%;\n        height: 100%;\n` +
      paths.map(commands => `        Path {\n${path(commands, '            ')}\n        }`).join('\n') + '\n    }';
    return `    // ${file}\n${drawing}`;
  }).join('\n');
  return `// Generated by tools/generate-artwork.mjs. Source pins are in research/artwork-sources.json.
// Copyright 2024 Adobe. All rights reserved. Licensed under Apache-2.0.
// Modified for Chrovelleaf: ported SVG paths and viewBoxes to Slint and bound the fill to foreground.
// See licenses/spectrum-artwork.NOTICE for sources and accompanying licenses.
import { ControlSize } from "../types.slint";

export enum SpectrumGlyphKind { ${Object.values(kinds).join(', ')} }
export enum SpectrumGlyphSize { control, ${tiers.join(', ')} }

export global SpectrumGlyphMetrics {
    public pure function field-line-height(size: ControlSize) -> length {
        return ${returnsBySize(fieldExtents.map(extent => `${extent}px`))};
    }

    public pure function control-tier(kind: SpectrumGlyphKind, size: ControlSize) -> SpectrumGlyphSize {
${tierSelectors}
        return SpectrumGlyphSize.control;
    }

    public pure function source-extent(kind: SpectrumGlyphKind, tier: SpectrumGlyphSize) -> length {
${extents}
        return 0px;
    }
}

export component SpectrumGlyphArtwork inherits Rectangle {
    in property <SpectrumGlyphKind> kind;
    in property <SpectrumGlyphSize> tier;
    in property <color> foreground;

${drawings}
}
`;
}

async function writeOrCheck(relativePath, output, check) {
  const file = join(root, relativePath);
  if (check) {
    assert.equal((await readFile(file, 'utf8')).replace(/\r\n/g, '\n'), output, `${relativePath} is out of date`);
  } else {
    await writeFile(file, output);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  assert(args.length === 0 || (args.length === 1 && args[0] === '--check'),
    'Usage: node tools/generate-artwork.mjs [--check]');
  const check = args.length === 1;
  const {assets, fieldExtents, workflowLicense, uiLicense} = await loadArtwork();
  const normalize = value => value.replace(/\r\n/g, '\n');
  const existingUiLicense = await readFile(join(root, 'ui/generated/licenses/react-spectrum-s2.LICENSE'), 'utf8');
  assert.equal(normalize(existingUiLicense), normalize(uiLicense), 'React Spectrum license changed');
  await Promise.all([
    writeOrCheck('ui/generated/artwork.slint', generatedSlint(assets, fieldExtents), check),
    writeOrCheck('ui/generated/licenses/spectrum-workflow-icons.LICENSE', normalize(workflowLicense), check)
  ]);
  console.log(`${check ? 'Verified' : 'Generated'} ${assets.length} Adobe Spectrum glyphs and the workflow icon license.`);
}
