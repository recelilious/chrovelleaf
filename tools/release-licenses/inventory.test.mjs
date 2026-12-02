import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNotice } from './inventory.mjs';

test('discovers source asset license sidecars and existing notice paths', () => {
  assert.equal(isNotice('sharedfontique/Inter-VariableFont.ttf.license'), true);
  assert.equal(isNotice('assets/logo.svg.LICENSE'), true);
  assert.equal(isNotice('sharedfontique/Inter-VariableFont.ttf'), false);
  assert.equal(isNotice('assets/example.license/data.svg'), false);
  assert.equal(isNotice('licenses/OFL-1.1-RFN.txt'), true);
  assert.equal(isNotice('LICENSE-MIT'), true);
});
