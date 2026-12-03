// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [dual, single] = process.argv.slice(2);
assert(dual && single, 'Pass the dual and single TabPanel trace files');
const trace = file => readFileSync(file, 'utf8').trim().split(/\r?\n/);
assert.deepEqual(trace(dual), ['wide\tabc|2|3|true', 'narrow\t|0|0|false', 'restored\tabc|2|3|false']);
assert.deepEqual(trace(single), ['wide\tabc|2|3|true', 'narrow\tabc|2|3|true', 'restored\tabc|2|3|true']);
console.log('The single panel retained draft text, caret, local edits and focus across both layout changes.');
