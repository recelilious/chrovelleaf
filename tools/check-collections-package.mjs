import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [output] = process.argv.slice(2);
assert(output, 'Usage: node tools/check-collections-package.mjs <artifacts-dir>');
const root = fileURLToPath(new URL('../', import.meta.url));
const outputDir = resolve(output);
mkdirSync(outputDir, {recursive: true});
const scratch = mkdtempSync(join(outputDir, 'collections-package-'));
const stage = join(scratch, 'stage');
const consumer = join(scratch, 'collections-example');
const env = {...process.env, CARGO_TARGET_DIR: resolve(root, process.env.CARGO_TARGET_DIR ?? 'target')};
const run = (command, args, capture = false) => execFileSync(command, args, {
  cwd: root, env, encoding: 'utf8', stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit'
});
const pkg = JSON.parse(run('cargo',
  ['metadata', '--locked', '--no-deps', '--format-version', '1'], true)).packages[0];
const packageName = pkg.name + '-' + pkg.version;
const archive = join(stage, 'package', packageName + '.crate');
run('cargo', ['package', '--locked', '--target-dir', stage]);
const members = run('tar', ['-tf', archive], true).trim().split(/\r?\n/)
  .map(path => path.slice(packageName.length + 1));
for (const file of ['src/collection.rs', 'ui/controls/list-view.slint', 'ui/generated/collections-tokens.slint']) {
  assert(members.includes(file), 'Missing from archive: ' + file);
}
assert(!members.some(file => /^(reference|examples|tools)\//.test(file)));
run('tar', ['-xf', archive, '-C', scratch]);
cpSync(join(root, 'examples', 'collections'), consumer, {
  recursive: true, filter: path => path !== join(root, 'examples', 'collections', 'target')
});
const manifest = join(consumer, 'Cargo.toml');
const content = readFileSync(manifest, 'utf8');
assert.equal((content.match(/path = "\.\.\/\.\."/g) ?? []).length, 2);
writeFileSync(manifest, content.replaceAll('path = "../.."', 'path = "../' + packageName + '"'));
run('cargo', ['build', '--locked', '--manifest-path', manifest]);
console.log(archive);
