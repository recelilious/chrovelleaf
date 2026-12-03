import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referenceFile, ...nativeFiles] = process.argv.slice(2);
assert(nativeFiles.length, 'Pass the pinned browser report followed by one or more native reports.');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const reference = read(referenceFile);
const {s2} = read(new URL('../research/upstreams.json', import.meta.url));
assert.equal(reference.upstream.commit, s2.commit);

for (const file of nativeFiles) {
  const native = read(file);
  assert.equal(native.backend, 'winit/software');
  assert.equal(native.input, 'Slint WindowEvent');
  assert.equal(native.inlineLayout, true);
  assert.equal(native.actionPointerDismissal, true);
  assert.deepEqual(native.cases, reference.cases, file);
  console.log(`Menu layout geometry and interactions match the locked reference for ${file}.`);
}
