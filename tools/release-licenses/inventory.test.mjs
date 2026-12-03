import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { test } from 'node:test';
import { copyLocalNotices, isNotice } from './inventory.mjs';

test('discovers source asset license sidecars and existing notice paths', () => {
  assert.equal(isNotice('sharedfontique/Inter-VariableFont.ttf.license'), true);
  assert.equal(isNotice('assets/logo.svg.LICENSE'), true);
  assert.equal(isNotice('sharedfontique/Inter-VariableFont.ttf'), false);
  assert.equal(isNotice('assets/example.license/data.svg'), false);
  assert.equal(isNotice('licenses/OFL-1.1-RFN.txt'), true);
  assert.equal(isNotice('LICENSE-MIT'), true);
});

test('a modified Chrovelleaf archive retains its notice and audited origin', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-modified-notice-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const pkg = {name: 'chrovelleaf', version: '0.1.0'};
  const source = join(scratch, 'chrovelleaf-0.1.0');
  const dest = join(scratch, 'notices');
  mkdirSync(source);
  mkdirSync(dest);
  writeFileSync(join(source, 'CHROVELLEAF-PATCH.md'), 'Modified files: ui/overlays/popovers.slint');
  writeFileSync(join(source, '.cargo_vcs_info.json'), JSON.stringify({git: {sha1: 'revision'}}));
  const context = {archivedRoot: source, evidence: {archive: {sourceRevision: 'revision', sha256: 'archive'}}};
  assert.deepEqual(copyLocalNotices(pkg, source, null, dest, context), {
    revision: 'revision', archiveSha256: 'archive', files: ['CHROVELLEAF-PATCH.md'],
  });
  assert.throws(() => copyLocalNotices(pkg, source, null, dest, {...context, archivedRoot: scratch}), /Overlay provenance/);
  writeFileSync(join(source, '.cargo_vcs_info.json'), JSON.stringify({git: {sha1: 'different'}}));
  assert.throws(() => copyLocalNotices(pkg, source, null, dest, context), /audited source archive/);
});
