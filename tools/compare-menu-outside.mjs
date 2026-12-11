// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const {s2} = json(new URL('../research/upstreams.json', import.meta.url));
const {modes, paths, extra} = json(new URL('../examples/menus-consumer/src/menu-outside-cases.json', import.meta.url));
const exact = (object, names, label) => assert.deepEqual(Object.keys(object ?? {}).sort(), [...names].sort(), label);

function focus(mode, path, mark, browser, open) {
  if (mark === 'ready') {
    if (path === 'nested') return 'Child first';
    return !browser && path === 'host-focused' ? 'after' : 'Bravo';
  }
  if (path === 'leave-row') return 'Alpha';
  if (path === 'disabled') return 'Bravo';
  if (path === 'exit-host' && !['down', 'up'].includes(mark)) return 'after';
  if (!browser && (path === 'host-focused' || (path === 'callback' && !open))) return 'after';
  // Chromium can drop focus to the document body. Slint keeps a live menu
  // item through exit and restores the surviving opener on cascade dismissal.
  if (path === 'nested') {
    if (browser) return 'body';
    return open ? 'Child first' : mark === 'settled' ? 'trigger' : 'Branch';
  }
  if (mark === 'settled' && !open) return 'trigger';
  if (!browser) return 'Bravo';
  if (mark !== 'down' && path.startsWith('enter-')) return 'Bravo';
  if (path === 'secondary' && mode !== 'context' && ['during', 'settled'].includes(mark)) return 'Bravo';
  return 'body';
}

export function checkTrace(states, mode, path, browser = false) {
  const label = [browser ? 'Chromium' : 'Slint', mode, path].join(' ');
  const marks = ['ready', 'down', 'up', ...(path === 'exit-host' ? ['second'] : []), 'during', 'settled'];
  exact(states, marks, label);
  const stays = path === 'leave-row' || path === 'disabled' || (path === 'secondary' && mode !== 'context');
  let previous = 0;
  for (const mark of marks) {
    const x = states[mark];
    const at = label + ' ' + mark;
    const open = stays || mark === 'ready' || (mark === 'down' && path !== 'secondary');
    const exiting = !open && mark !== 'settled';
    const events = [['open', true]];
    if (!open && path === 'enter-row') events.push(['action', 'alpha']);
    if (!open) events.push(['open', false]);
    const second = path === 'exit-host' && ['second', 'during', 'settled'].includes(mark);
    assert.ok(Number.isFinite(x.ms) && x.ms >= previous, at + ' time');
    previous = x.ms;
    assert.deepEqual(x.events, events, at + ' callbacks');
    assert.deepEqual(x.host ?? [], second ? ['after'] : [], at + ' host presses');
    assert.equal(x.open, open, at + ' logical state');
    assert.equal(x.child, path === 'nested' && open, at + ' child');
    assert.equal(x.painted, open || exiting, at + ' paint');
    assert.equal(x.exiting, exiting, at + ' exit');
    if (exiting) {
      assert.ok(Number.isFinite(x.opacity) && x.opacity > 0 && x.opacity <= 1, at + ' visible');
      if (mark === 'during' || mark === 'second') assert.ok(x.opacity < 1, at + ' partial exit');
    } else assert.equal(x.opacity, open ? 1 : 0, at + ' opacity');
    assert.equal(x.focus, focus(mode, path, mark, browser, open), at + ' focus');
    const callback = path === 'callback' && !open;
    if (!browser) assert.equal(x.callbackBefore, callback ? 'Bravo' : null, at + ' focus before callback');
    assert.equal(x.callbackFocus, callback ? (browser ? 'body' : 'after') : null, at + ' callback focus');
  }
}

export function checkMatrix(report, browser) {
  if (browser) {
    assert.deepEqual(report.upstream, s2, 'locked Spectrum release');
    assert.equal(report.browser, '141.0.7390.37', 'locked Chromium');
  } else {
    assert.ok(['windows', 'linux'].includes(report.platform));
    assert.equal(report.backend, 'winit/software');
  }
  exact(report.outside, modes, 'trigger modes');
  let count = 0;
  for (const mode of modes) {
    const expected = [...paths, ...(extra[mode] ?? [])];
    exact(report.outside[mode], expected, mode + ' boundary cases');
    for (const path of expected) {
      checkTrace(report.outside[mode][path], mode, path, browser);
      count++;
    }
  }
  return count;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [reference, ...clients] = process.argv.slice(2);
  assert.ok(reference && clients.length, 'Supply the Chromium directory followed by native directories');
  const read = directory => json(join(directory, 'observed.json'));
  const count = checkMatrix(read(reference), true);
  for (const client of clients) {
    assert.equal(checkMatrix(read(client), false), count);
    console.log(client + ' passed ' + count + ' menu boundary paths against ' + reference);
  }
}
