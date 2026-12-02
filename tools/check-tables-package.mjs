import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const stage = mkdtempSync(join(tmpdir(), 'chrovelleaf-tables-'));
assert.equal(dirname(resolve(stage)), resolve(tmpdir()));
const target = resolve(process.env.CARGO_TARGET_DIR ?? join(root, 'target'));
const env = {...process.env, CARGO_TARGET_DIR: target};
const run = (program, args, cwd = root, capture = false) => execFileSync(program, args, {
  cwd, env, windowsHide: true, encoding: 'utf8', stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
});

try {
  const cargoMetadata = JSON.parse(run('cargo', ['metadata', '--no-deps', '--format-version', '1', '--locked'], root, true));
  const pkg = cargoMetadata.packages.find(pkg => pkg.name === 'chrovelleaf');
  assert(pkg);
  const archived = pkg.name + '-' + pkg.version;
  const packageTarget = join(stage, 'package-target');
  run('cargo', ['package', '--locked', '--allow-dirty', '--target-dir', packageTarget]);
  const archive = join(packageTarget, 'package', archived + '.crate');
  const files = run('tar', ['-tf', archive], root, true).trim().split(/\r?\n/);
  for (const match of ['ui/chrovelleaf.slint', 'ui/controls/table-parts.slint', 'ui/controls/table-view.slint',
    'ui/controls/tree-view.slint', 'ui/controls/tables-interaction.slint', 'ui/generated/tables-tokens.slint',
    'ui/generated/licenses/react-spectrum-s2.LICENSE']) assert(files.includes(archived + '/' + match), match);
  assert(!files.some(file => /^((reference|tools|examples)\/)/.test(file.slice(archived.length + 1))));
  run('tar', ['-xf', archive, '-C', stage]);
  const consumer = join(stage, 'consumer');
  mkdirSync(consumer);
  for (const path of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src', 'ui']) {
    cpSync(join(root, 'examples', 'tables', path), join(consumer, path), {recursive: true});
  }
  const manifest = join(consumer, 'Cargo.toml');
  const before = readFileSync(manifest, 'utf8');
  const dependency = 'chrovelleaf = { path = "../.." }';
  assert.equal(before.split(dependency).length, 3, 'example imports the archive for runtime and compilation');
  writeFileSync(manifest, before.replaceAll(dependency, 'chrovelleaf = { path = "../' + archived + '" }'));
  run('cargo', ['build', '--locked'], consumer);
  console.log('The archived table and tree library compiled in the isolated external consumer.');
} finally {
  rmSync(stage, {recursive: true, force: true});
}
