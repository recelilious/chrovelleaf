// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Validate provider targets, event identities and socket traces separately with
// compare-listview-tab-entry.mjs. This report intentionally preserves reader differences.
export function readerSteps({pid, tabEntry, reader}) {
  const {frame, focus, times, speech} = reader;
  assert.equal(frame.pid, pid, 'reader frame must belong to this provider');
  assert.match(frame.bus, /^:\d+\.\d+$/);
  assert.match(frame.window, /^\/org\/a11y\/atspi\/accessible\//);
  assert.equal(tabEntry.steps.length, 4);
  assert(speech.some(s => s.code === 225 && s.ms >= times.start && s.ms < times[0]),
    'missing accepted startup speech');
  return tabEntry.steps.map(({key, after}, i) => {
    const start = times[i];
    const end = times[i + 1] ?? times.end;
    assert(Number.isSafeInteger(start) && Number.isSafeInteger(end) && end > start, 'invalid key interval');
    const samples = focus.filter(f => f.phase === String(i) && f.ms >= start && f.ms < end);
    const last = samples.at(-1);
    assert(last && last.scope === 'fixture', 'missing in-frame Orca locus at step ' + (i + 1));
    assert.deepEqual(last.frame, frame, 'wrong reader frame');
    const [target] = after.focus;
    const submissions = speech.filter(s => s.ms >= start && s.ms < end && s.code === 225);
    // An interval can include unrelated messages. Only attribute speech triggered
    // by a focus event on the exact object in the fixture's application.
    const phrases = submissions.filter(({trigger: t}) => t?.type === 'object:state-changed:focused'
      && t.sourceBus === frame.bus && t.sourcePath === target.path
      && t.receivedMs >= start && t.processedMs >= t.receivedMs && t.processedMs < end)
      .map(s => s.text.replace(/<[^>]*>/g, '').trim());
    return {key, target: target.name, locus: last.name,
      sameObject: last.path === target.path && last.role === target.role && last.name === target.name,
      phrases, otherSubmissions: submissions.length - phrases.length};
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, ...extra] = process.argv.slice(2);
  assert(directory && !extra.length, 'Pass the directory containing --orca receipts');
  const reports = [];
  for (const protocol of ['wayland', 'x11']) {
    for (const scenario of ['none', 'single', 'multiple']) {
      for (const client of ['browser', 'extended']) {
        const name = [client, protocol, scenario].join('-');
        const receipt = JSON.parse(readFileSync(join(directory, name + '.json'), 'utf8'));
        assert.equal(receipt.mode, client, name);
        assert.equal(receipt.protocol, protocol, name);
        assert.equal(receipt.tabEntry.scenario, scenario, name);
        reports.push({name, steps: readerSteps(receipt)});
      }
    }
  }
  console.log(JSON.stringify(reports, null, 2));
}
