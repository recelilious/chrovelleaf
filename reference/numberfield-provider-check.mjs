// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

// A successful provider call and a real change of focus are separate observations.
export function checkProviderRoute({provider, differences, rows, requireDirectFocus = false}) {
  const uia = provider === 'UI Automation';
  for (const {key, attempt} of rows) {
    const [slot, , phase] = key.split('/');
    const changes = differences.filter(d => d.key === key);
    if (phase === 'focus-request' && changes.length && !requireDirectFocus) {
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

export function checkProviderModal({profile, provider, modal}) {
  assert(modal, 'Missing modal isolation checkpoints');
  for (const phase of ['opened', 'afterFocus', 'afterAction', 'closed']) {
    const closed = phase === 'closed';
    const owner = closed ? 'After provider amount' : 'Close provider modal';
    const backgroundEnabled = closed ? true : (profile === 'stock' ? false : null);
    assert.deepEqual(modal[phase], {
      internal: {owner, value: 7, changes: 0, disabled: false, editorFocused: false},
      focusedOwners: [owner], closeExposed: !closed, backgroundEnabled
    }, 'modal/' + phase);
  }
  for (const action of ['focusAttempt', 'actionAttempt']) {
    const outcome = modal[action];
    assert(provider === 'UI Automation' ? outcome === 'returned' || typeof outcome?.exception === 'string'
      : typeof outcome === 'boolean' || typeof outcome?.error === 'string', 'modal/' + action);
  }
  assert.equal(modal.closeAttempt, provider === 'UI Automation' ? 'returned' : true, 'modal/closeAttempt');
}
