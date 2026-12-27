// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {compareFeatures, compareSlint} from './check-release-api.mjs';

test('Slint compatibility covers inherited functions, aliases, callbacks, globals and enum/struct shape', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'release-api-test-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const baseline = join(scratch, 'baseline');
  const candidate = join(scratch, 'candidate');
  const base = `export component Parent inherits Rectangle {
  public pure function amount(
    value: int,
  ) -> bool { return value > 0; }
  in-out property <string> label <=> root.text;
  callback selected(string) -> bool;
  Rectangle { public function nested() {} }
}`;
  const declarations = `import { Parent as Base } from "base.slint";
export component Control inherits Base {}
export global Settings { in property <bool> active; }
export enum Mode { automatic, manual }
export struct Input { labels: [string], mode: Mode }`;
  for (const dir of [baseline, candidate]) {
    mkdirSync(join(dir, 'ui'), {recursive: true});
    writeFileSync(join(dir, 'ui/chrovelleaf.slint'), 'export { Control as PublicControl, Settings, Mode, Input } from "control.slint";');
    writeFileSync(join(dir, 'ui/base.slint'), base);
    writeFileSync(join(dir, 'ui/control.slint'), declarations);
  }
  const check = () => compareSlint(baseline, candidate);
  const candidateBase = join(candidate, 'ui/base.slint');
  const candidateControls = join(candidate, 'ui/control.slint');
  assert.deepEqual(check(), {exports: 4, signatures: 8});
  writeFileSync(candidateBase, base.replace('return value > 0;', 'return value == 0;').replace('function nested', 'function renamed'));
  assert.deepEqual(check(), {exports: 4, signatures: 8});
  writeFileSync(candidateBase, base.replace('value: int', 'value: string'));
  assert.throws(check, /PublicControl\.amount/);
  writeFileSync(candidateBase, base.replace('selected(string)', 'selected(int)'));
  assert.throws(check, /PublicControl\.selected/);
  writeFileSync(candidateBase, base);
  for (const [from, to, diagnostic] of [
    ['<bool> active', '<string> active', /Settings\.active/],
    ['automatic, manual', 'manual, automatic', /enum variants for Mode/],
    ['mode: Mode', 'mode: Mode, id: int', /struct fields for Input/],
  ]) {
    writeFileSync(candidateControls, declarations.replace(from, to));
    assert.throws(check, diagnostic);
  }
});

test('Cargo feature names remain available and the default set cannot change', () => {
  const before = {default: ['menu-locale', 'native'], 'menu-locale': [], native: [], 'windows-host': []};
  const after = {...before, default: ['native', 'menu-locale'], opt_in: []};
  assert.equal(compareFeatures(before, after), 4);
  assert.throws(() => compareFeatures(before, {...after, default: ['menu-locale']}), /default features/);
  assert.throws(() => compareFeatures(before, {...after, default: [...after.default, 'opt_in']}), /default features/);
  delete after['windows-host'];
  assert.throws(() => compareFeatures(before, after), /Removed Cargo feature: windows-host/);
});
