// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [beforeDirectory, afterDirectory] = process.argv.slice(2);
if (!beforeDirectory || !afterDirectory || process.argv.length !== 4) {
  throw new Error('Usage: node tools/compare-menu-model-work.mjs BASELINE CANDIDATE');
}

const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const before = read(beforeDirectory);
const after = read(afterDirectory);
assert.equal(before.profile, 'release');
assert.equal(after.profile, 'release');
assert.equal(before.backend, 'winit/software');
assert.equal(after.backend, before.backend);
assert.equal(after.platform, before.platform);

const caseName = ({control, matcher, options}) => [control, matcher, options].join('/');
assert.equal(before.cases.length, 8);
assert.deepEqual(after.cases.map(caseName), before.cases.map(caseName));
assert.equal(new Set(after.cases.map(caseName)).size, 8);
const phases = ['publish', 'open', 'navigate', 'filter', 'disable', 'edit', 'replace',
  'old-model-notification', 'select', 'selected-label', 'locale', 'custom-dependency'];

const report = after.cases.map((result, index) => {
  const old = before.cases[index];
  assert.equal(result.committedKey, 'replacement');
  assert.equal(result.committedKey, old.committedKey);
  const logical = result.options * 65 / 64;
  for (const phase of ['publish', 'filter', 'disable', 'replace']) {
    assert.ok(old.phases[phase].sourceReads >= 2 * logical, `expected old extra reads in ${phase}`);
    assert.equal(result.phases[phase].sourceReads, logical,
      `${caseName(result)} must visit each source row once during ${phase}`);
  }
  for (const phase of ['open', 'navigate', 'old-model-notification']) {
    assert.equal(result.phases[phase].sourceReads, 0);
    assert.equal(result.phases[phase].hostMatcherCalls, 0);
  }
  assert.ok(result.phases.open.realized > 0 && result.phases.open.realized < 64);
  if (result.control === 'autocomplete') {
    assert.ok(old.phases.select.sourceReads >= logical);
    assert.equal(result.phases.select.sourceReads, 0);
  }
  if (result.matcher === 'host') {
    assert.equal(old.phases.publish.hostMatcherCalls, 3);
    assert.equal(result.phases.publish.hostMatcherCalls, 1);
    assert.equal(result.phases.filter.hostMatcherCalls, 1);
    assert.equal(result.phases['custom-dependency'].hostMatcherCalls, 1);
  } else {
    assert.equal(result.phases.locale.sourceReads, logical);
  }
  const phaseResults = Object.fromEntries(phases.filter(phase => result.phases[phase]).map(phase => {
    const first = old.phases[phase];
    const next = result.phases[phase];
    return [phase, {
      sourceReads: [first.sourceReads, next.sourceReads],
      rowCountCalls: [first.rowCountCalls, next.rowCountCalls],
      hostMatcherCalls: [first.hostMatcherCalls, next.hostMatcherCalls],
      snapshotMs: [first.sampleMs, next.sampleMs],
      ...(phase === 'select' ? {actionMs: [first.actionMs, next.actionMs]} : {})
    }];
  }));
  return {control: result.control, matcher: result.matcher, options: result.options, phases: phaseResults};
});

console.log(JSON.stringify({platform: after.platform, backend: after.backend, cases: report}, null, 2));
