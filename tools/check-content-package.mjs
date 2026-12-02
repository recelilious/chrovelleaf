import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const directory = process.argv[2];
assert(directory, 'Usage: node tools/check-content-package.mjs <artifact-directory>');
const output = resolve(directory);
mkdirSync(output, {recursive: true});
const scratch = mkdtempSync(join(output, 'packed-'));
const env = {...process.env, CARGO_TARGET_DIR: resolve(process.env.CARGO_TARGET_DIR ?? join(scratch, 'target'))};

function run(program, args, options = {}) {
  return execFileSync(program, args, {cwd: root, env, stdio: 'inherit', ...options});
}

const capture = {stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8'};
const metadata = JSON.parse(run('cargo', ['metadata', '--locked', '--format-version', '1', '--no-deps'], capture));
const library = metadata.packages.find(pkg => pkg.name === 'chrovelleaf');
assert(library, 'Workspace package chrovelleaf');
const version = library.name + '-' + library.version;
const packageTarget = join(scratch, 'crate-target');
run('cargo', ['package', '--locked', '--allow-dirty', '--target-dir', packageTarget]);
const archive = join(packageTarget, 'package', version + '.crate');
const contents = run('tar', ['-tf', archive], capture).trim().split(/\r?\n/);
for (const path of ['composition', 'settings', 'typography', 'labeled-value']) {
  assert(contents.includes(version + '/ui/content/' + path + '.slint'), 'missing packaged ' + path);
}
assert(contents.includes(version + '/ui/generated/content-tokens.slint'));
assert(!contents.some(path => /^.+\/(reference|examples|tools)\//.test(path)));
run('tar', ['-xf', archive, '-C', scratch]);

const application = join(scratch, 'fixture');
cpSync(join(root, 'examples/content-consumer'), application, {
  recursive: true,
  filter: path => path.split(/[\\/]/).at(-1) !== 'target',
});
const manifest = join(application, 'Cargo.toml');
const source = readFileSync(manifest, 'utf8');
assert(source.includes('chrovelleaf = { path = "../.." }'));
writeFileSync(manifest, source.replace('path = "../.."', 'path = "../' + version + '"'));
run('cargo', ['build', '--locked', '--manifest-path', manifest]);
console.log('The external content application compiled using ' + archive);
