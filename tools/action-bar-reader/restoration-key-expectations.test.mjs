// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compareTarget} from './restoration-key-expectations.mjs';

test('losing focus at the second Tab does not pass as a native wrap', () => {
  for (const [key, target] of [['Tab', 'Before'], ['Shift+Tab', 'After']]) {
    assert.equal(compareTarget('second', key, 'Document boundary', target), 'native window wrap');
    assert.equal(compareTarget('second', key, 'Document boundary', 'No focused child'), 'different');
  }
});

test('window-only focus at dismissal and while holding the neutral ArrowDown position is valid', () => {
  assert.equal(compareTarget('closed', 'Tab', 'Document boundary', 'No focused child'), 'boundary');
  assert.equal(compareTarget('second', 'ArrowDown', 'Document boundary', 'No focused child'), 'boundary');
  assert.equal(compareTarget('second', 'ArrowDown', 'Document boundary', 'Item 2'), 'different');
});
