import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const capture = (file, args) => execFileSync(file, args, {cwd: root, encoding: 'utf8'}).trim();
const common = capture('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']);
const checkout = resolve(common, '..');
const artifacts = join(checkout, '.project-local', 'collections');
const manifest = ['--locked', '--manifest-path', 'examples/collections/Cargo.toml'];
const metadata = JSON.parse(capture('cargo', ['metadata', ...manifest, '--no-deps', '--format-version', '1']));
mkdirSync(artifacts, {recursive: true});
const directory = mkdtempSync(join(artifacts, 'ci-'));
const browser = join(directory, 'browser');
const native = join(directory, 'windows');
const env = {
  ...process.env,
  COLLECTIONS_FIXTURE: join(metadata.target_directory, 'debug', 'chrovelleaf-collections-example.exe'),
  COLLECTIONS_NATIVE: native,
  COLLECTIONS_BROWSER: browser,
  SLINT_SCALE_FACTOR: '1'
};
const run = (file, args) => execFileSync(file, args, {cwd: root, env, stdio: 'inherit'});
const node = process.execPath;
const gate = () => run(node, ['tools/quota/quota.mjs', 'gate', checkout]);
gate();
run(node, ['tools/generate-collections-tokens.mjs', join(checkout, '.project-local'), '--check']);
run('cargo', ['build', ...manifest]);
gate();
run(node, ['reference/collections-capture.mjs', browser]);
gate();
run(node, ['reference/collections-capture.mjs', browser, '--row-heights']);
gate();
run(node, ['reference/collections-capture.mjs', browser, '--loading']);
gate();
run(node, ['reference/collections-capture.mjs', browser, '--grid-semantics']);
gate();
for (const scenario of ['--tab-entry', '--checkbox-entry']) {
  run(node, ['reference/collections-capture.mjs', browser, scenario]);
  gate();
  run('pwsh', ['-NoProfile', '-Command',
    `& ./tools/with-desktop.ps1 -Program $env:COLLECTIONS_FIXTURE -ArgumentList @("${scenario}", $env:COLLECTIONS_BROWSER)`]);
  gate();
}
run('pwsh', ['-NoProfile', '-Command',
  '& ./tools/with-desktop.ps1 -Program $env:COLLECTIONS_FIXTURE -ArgumentList @("--trace", $env:COLLECTIONS_NATIVE)']);
run(node, ['reference/collections-compare.mjs', browser, native]);
gate();
run('pwsh', ['-NoProfile', '-Command',
  '& ./tools/with-desktop.ps1 -Program $env:COLLECTIONS_FIXTURE -ArgumentList @("--row-heights", $env:COLLECTIONS_NATIVE)']);
run(node, ['reference/collections-row-heights-compare.mjs', browser, native]);
gate();
run('pwsh', ['-NoProfile', '-Command',
  '& ./tools/with-desktop.ps1 -Program $env:COLLECTIONS_FIXTURE -ArgumentList @("--loading", $env:COLLECTIONS_NATIVE)']);
run(node, ['reference/collections-loading-compare.mjs', browser, native]);
gate();
run('pwsh', ['-NoProfile', '-Command',
  '& ./tools/with-desktop.ps1 -Program $env:COLLECTIONS_FIXTURE -ArgumentList @("--presentation", $env:COLLECTIONS_NATIVE)']);
for (const state of ['initial', 'append', 'append-custom']) {
  gate();
  run('pwsh', ['-NoProfile', '-Command',
    '& ./tools/with-desktop.ps1 -Program pwsh -ArgumentList @("-NoProfile", "-File", "tools/check-collections-uia.ps1",'
      + ' "-Fixture", $env:COLLECTIONS_FIXTURE, "-LoadingState", "' + state + '")']);
}
