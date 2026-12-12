// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

export const {numericCurrency: source} = JSON.parse(
  await readFile(new URL('../research/upstreams.json', import.meta.url), 'utf8')
);

export async function assertNumericLocaleContext(page) {
  const ambient = await page.evaluate(() => [navigator.language, new Intl.NumberFormat().resolvedOptions().locale]);
  assert.deepEqual(ambient, [source.chromiumLocale, source.chromiumLocale], 'pinned numeric Chromium locale');
}

const root = source.repository + '/+/' + source.commit + '/source/data/';
const lockedTree = 'dd9755ac02201ca86738d20e461707b2303cf4fd';
const metadataPath = 'misc/metadata.txt';
const read = async path => {
  const response = await fetch(root + path, {signal: AbortSignal.timeout(30000)});
  assert(response.ok, path + ' returned ' + response.status);
  return response.text();
};

export async function readLocaleInventory() {
  const [listing, aliasFile] = await Promise.all([read('locales/?format=JSON'),
    read(metadataPath + '?format=TEXT')]);
  const {id, entries} = JSON.parse(listing.slice(5));
  assert.equal(id, lockedTree, 'pinned ICU locale resource tree');
  const aliases = Buffer.from(aliasFile, 'base64');
  const blob = createHash('sha1').update('blob ' + aliases.length + '\0').update(aliases).digest('hex');
  const {entries: misc} = JSON.parse((await read('misc/?format=JSON')).slice(5));
  assert.equal(blob, misc.find(entry => entry.name === 'metadata.txt').id, 'pinned ICU alias blob');
  const sections = [...aliases.toString('utf8').matchAll(
    /^        (language|script|territory|variant)\{\s*([\s\S]*?)^        \}/gm)];
  assert.equal(sections.length, 4);
  return {
    candidates: entries.filter(entry => entry.name.endsWith('.txt'))
      .map(entry => entry.name.slice(0, -4).replaceAll('_', '-')),
    aliases: Object.fromEntries(sections.map(([, name, text]) => [name, [...text.matchAll(
      /^\s{12}([a-zA-Z0-9_]+)\{\s*reason\{"[^"]+"\}\s*replacement\{"([^"]+)"\}/gm
    )].map(([, before, after]) => [before.replaceAll('_', '-'), after.split(' ').map(tag => tag.replaceAll('_', '-'))])])),
  };
}

// Executed inside the pinned Chromium, whose ICU data can differ from the source tree.
export function resolveLocaleInventory({candidates, aliases}) {
  const requests = new Set();
  const add = tag => {
    try {
      if (Intl.NumberFormat.supportedLocalesOf(tag).length) requests.add(tag);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  };
  for (const tag of candidates) {
    try {
      const locale = new Intl.Locale(tag);
      for (const candidate of [tag, locale.baseName, locale.maximize().baseName, locale.minimize().baseName,
        locale.language, locale.script && locale.language + '-' + locale.script]) {
        if (candidate) add(candidate);
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }

  const installed = [...requests].map(tag => new Intl.Locale(tag));
  const subtags = ['language', 'script', 'region'];
  const aliasSection = {language: 'language', script: 'script', region: 'territory'};
  for (const subtag of subtags) {
    for (const [old, replacements] of aliases[aliasSection[subtag]]) {
      if (subtag === 'language') add(old);
      for (const locale of installed) {
        if (!locale[subtag] || !replacements.some(code => code.split('-')[0] === locale[subtag])) continue;
        const tags = subtags.map(part => part === subtag ? old : locale[part]).filter(Boolean);
        add(tags.join('-'));
      }
    }
  }
  for (const [old] of aliases.variant) {
    for (const locale of installed) add(locale.baseName + '-' + old);
  }

  const fallback = 'en-US';
  const names = [fallback, ...[...requests].filter(tag => tag !== fallback).sort()];
  const resolved = names.map(tag => [tag.toLowerCase(), new Intl.NumberFormat(tag).resolvedOptions().locale]);
  const locales = [...new Set(resolved.map(([, tag]) => tag))];
  return {locales, resolved};
}
