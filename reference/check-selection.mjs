import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (program, args, env = process.env) =>
  execFileSync(program, args, {cwd: root, stdio: 'inherit', env});
const capture = (program, args) =>
  execFileSync(program, args, {cwd: root, encoding: 'utf8'}).trim();
const git = capture('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']);
const checkout = resolve(git, '..');
const evidence = join(checkout, '.project-local', 'selection');
mkdirSync(evidence, {recursive: true});
const work = mkdtempSync(join(evidence, 'ci-'));
const web = join(work, 'reference');
const native = join(work, 'native');
const manifest = ['--locked', '--manifest-path', 'examples/selection/Cargo.toml'];
const cargo = JSON.parse(capture('cargo', ['metadata', ...manifest, '--no-deps', '--format-version', '1']));
const fixture = join(cargo.target_directory, 'debug', 'chrovelleaf-selection-example.exe');
const gate = () => run(process.execPath, ['tools/quota/quota.mjs', 'gate', checkout]);

gate();
run('cargo', ['build', ...manifest]);
gate();
run(fixture, ['--verify']);
run(process.execPath, ['reference/selection.mjs', '--verify', '--output=' + web]);
gate();
run(fixture, ['--capture', native], {...process.env, SLINT_SCALE_FACTOR: '1'});
run(process.execPath, ['reference/selection-comparison.mjs', web, native, join(work, 'comparison.json'), '--self-test']);
