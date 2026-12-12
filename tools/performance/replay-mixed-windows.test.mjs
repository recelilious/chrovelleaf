import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { expectedRuns, matchActionImage, replay } from './replay-mixed-windows.mjs';

test('a trial cannot silently disappear or be replaced by a second run in the same arm', t => {
  const root = mkdtempSync(join(tmpdir(), 'chrovelleaf-mixed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(expectedRuns(3).length, 6);
  mkdirSync(join(root, '144-1'));
  assert.throws(() => replay(root, 1), /incomplete or unexpected trial set/);
  mkdirSync(join(root, '144-2'));
  assert.throws(() => replay(root, 1), /incomplete or unexpected trial set/);
});

test('a desktop image needs a state transition after the commit and before the next action', () => {
  const images = [
    { qpc: 7, number: 0, switch: 0 },
    { qpc: 9, number: 1, switch: 0 },
    { qpc: 11, number: 1, switch: 1 },
    { qpc: 12, number: 2, switch: 1 },
  ];
  assert.equal(matchActionImage(images, 'number', 1, 10, 13), undefined);
  assert.equal(matchActionImage(images, 'number', 2, 10, 12), undefined);
  assert.equal(matchActionImage(images, 'switch', 1, 10, 13), images[2]);
  assert.equal(matchActionImage(images, 'number', 2, 10, 13), images[3]);
  assert.equal(matchActionImage(images.slice(3), 'number', 2, 10, 13), undefined);
});
