// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url));

test('table preparation composes the pinned Disclosure, table, and tree overlays', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-overlay-test-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const cargoTarget = join(scratch, 'target');
  execFileSync('cargo', ['package', '--offline', '--locked', '--no-verify', '--target-dir', cargoTarget],
    {cwd: project});
  const archive = join(cargoTarget, 'package', 'chrovelleaf-0.1.0.crate');
  const stage = join(scratch, 'prepared');
  execFileSync(process.execPath, ['tools/table-accessibility/prepare.mjs', 'extended', archive, stage],
    {cwd: project});

  const staged = path => readFileSync(join(stage, path), 'utf8');
  const core = staged('vendor/i-slint-core-1.19.1/accessibility.rs');
  assert.match(core, /^    DisclosurePart,$/m);
  assert.match(core, /^    TableRole,$/m);
  assert.match(core, /^    TreeLevel,$/m);
  const bridge = staged('vendor/i-slint-backend-winit-1.19.1/accesskit.rs');
  assert.match(bridge, /node\.set_labelled_by\(vec!\[title_id\]\)/);
  assert.match(bridge, /node\.set_column_count\(count\)/);
  assert.match(bridge, /node\.set_level\(level\)/);
  assert.match(staged('chrovelleaf-0.1.0/ui/controls/disclosure.slint'), /accessible-disclosure-part: "title"/);
  assert.match(staged('chrovelleaf-0.1.0/ui/controls/table-view.slint'), /accessible-column-count: column-count/);
  assert.match(staged('chrovelleaf-0.1.0/ui/controls/tree-view.slint'), /accessible-tree-level: max\(1, item\.level\)/);
});
