// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

// A successful provider call and a real change of focus are separate observations.
export function checkProviderRoute({provider, differences, rows}) {
  const uia = provider === 'UI Automation';
  for (const {key, attempt} of rows) {
    const [slot, , phase] = key.split('/');
    const changes = differences.filter(d => d.key === key);
    if (phase === 'focus-request' && changes.length) {
      // Slint 1.19.1 can leave the sibling focused. Accept a complete fix too.
      assert.deepEqual(changes.map(d => [d.layer, d.property, d.expected, d.observed]), [
        ['fixture focus and value vs Chromium DOM', 'owner', slot, 'after-amount'],
        ['native provider vs Chromium AX and DOM', 'focused', true, false],
        ['native provider vs Chromium AX and DOM', 'reportedOwners', [slot], ['after-amount']]
      ], key);
    } else {
      assert.deepEqual(changes, [], key);
    }
    if (phase === 'disabled-action') {
      for (const kind of ['held', 'fresh']) {
        const outcome = attempt?.[kind];
        if (uia) assert.equal(outcome?.exception, 'ElementNotEnabledException', key + '/' + kind);
        else assert.equal(outcome, true, key + '/' + kind);
      }
    } else if (['enabled', 'focus-request', 'focused-by-action', 'departed', 'activated'].includes(phase)) {
      assert.equal(attempt, uia ? 'returned' : true, key);
    }
  }
}
