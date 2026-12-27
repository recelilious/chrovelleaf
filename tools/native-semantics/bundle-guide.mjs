// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {headingId} from '../component-index.mjs';

// The guide comes from the tooling checkout. Its sibling files are absent
// when the guide becomes README.md at the root of an extracted bundle.
export function bundleGuide(toolRevision, version, readDocument) {
  assert.match(toolRevision, /^[0-9a-f]{40}$/);
  const source = readDocument('docs/extended-workspace.md').replaceAll('CHROVELLEAF_VERSION', version);
  return source.replace(/\]\(([^\s)]+)\)/g, (match, link) => {
    if (/^https?:\/\//.test(link)) return match;
    const [file, fragment] = link.split('#');
    assert.match(link, /^(?:[a-z0-9-]+\.md(?:#[a-z0-9_-]+)?|#[a-z0-9_-]+)$/, 'Unsupported guide link: ' + link);
    const text = file ? readDocument('docs/' + file) : source;
    if (fragment) {
      const headings = [...text.matchAll(/^#{1,6}[ \t]+(.+)$/gm)].map(m => headingId(m[1]));
      assert(headings.includes(fragment), 'Missing guide heading: ' + link);
    }
    if (!file) return match;
    return '](https://github.com/recelilious/chrovelleaf/blob/' + toolRevision + '/docs/' + link + ')';
  });
}
