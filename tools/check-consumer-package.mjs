import { spawnSync } from 'node:child_process';
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const launch = args.length === 1 && args[0] === '--run';
const wslg = args.length === 1 && args[0] === '--wslg';
const buttonExample = ['--button', '--button-trace', '--button-matrix'].includes(args[0]) && args.length === 1;
if (args.length > 0 && !launch && !wslg && !buttonExample) {
  throw new Error('Usage: node tools/check-consumer-package.mjs [--run | --wslg | --button | --button-trace | --button-matrix]');
}
if (wslg && process.platform !== 'linux') {
  throw new Error('Run --wslg inside the provisioned Linux distribution.');
}

const root = fileURLToPath(new URL('../', import.meta.url));
const target = resolve(root, process.env.CARGO_TARGET_DIR || 'target');
const env = { ...process.env, CARGO_TARGET_DIR: target };

function run(command, args, cwd, { capture = false, extraEnv = {} } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...env, ...extraEnv },
    encoding: 'utf8',
    stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status ?? result.signal}`);
  }
  return result.stdout;
}

const metadata = JSON.parse(run('cargo', ['metadata', '--no-deps', '--format-version', '1', '--locked'], root, {
  capture: true,
}));
const pkg = metadata.packages.find(({ name }) => name === 'chrovelleaf');
const archiveRoot = `${pkg.name}-${pkg.version}`;

run('cargo', ['package', '--locked', '--allow-dirty'], root);
const archive = join(target, 'package', `${archiveRoot}.crate`);
const members = run('tar', ['-tf', archive], root, { capture: true }).trim().split(/\r?\n/);
const files = members.map((member) => member.replace(`${archiveRoot}/`, ''));
const required = [
  'Cargo.toml', 'src/lib.rs', 'ui/chrovelleaf.slint', 'README.md', 'LICENSE', 'docs/build.md',
  'ui/generated/tokens.slint',
  'ui/generated/button-styles.slint',
  'ui/button.slint',
  'ui/generated/licenses/react-spectrum-s2.LICENSE',
  'ui/generated/licenses/spectrum-tokens.LICENSE',
  'ui/generated/licenses/spectrum-tokens.COPYRIGHT',
];
const allowed = new Set([...required, '.cargo_vcs_info.json', 'Cargo.lock', 'Cargo.toml.orig']);
for (const file of required) {
  if (!files.includes(file)) throw new Error(`Missing from crate archive: ${file}`);
}
for (const file of files) {
  if (!allowed.has(file) && !/^ui\/.+\.slint$/.test(file)) {
    throw new Error(`Unexpected file in crate archive: ${file}`);
  }
}

const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-consumer-'));
try {
  run('tar', ['-xf', archive, '-C', scratch], root);
  const consumer = join(scratch, 'consumer');
  mkdirSync(consumer);
  const fixture = join(root, 'examples', 'consumer');
  for (const file of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src', 'ui']) {
    cpSync(join(fixture, file), join(consumer, file), { recursive: true });
  }

  const manifestFile = join(consumer, 'Cargo.toml');
  const manifest = readFileSync(manifestFile, 'utf8');
  const checkoutDependency = 'chrovelleaf = { path = "../.." }';
  if (!manifest.includes(checkoutDependency)) {
    throw new Error('The consumer fixture no longer uses the expected checkout path');
  }
  writeFileSync(manifestFile, manifest.replace(checkoutDependency,
    `chrovelleaf = { path = "../${archiveRoot}" }`));

  console.log(`Building a standalone consumer from ${archiveRoot}.crate`);
  if (wslg) {
    for (const protocol of ['wayland', 'x11']) {
      run('cargo', ['build', '--locked', '--no-default-features', '--features', protocol], consumer);
      run('python3', [join(root, 'tools/linux/smoke.py'), protocol, '--',
        join(target, 'debug', 'chrovelleaf-consumer')], consumer);
    }
  } else {
    const launchApp = launch || buttonExample;
    const cargoArgs = [launchApp ? 'run' : 'build', '--locked'];
    if (buttonExample) cargoArgs.push('--', args[0]);
    run('cargo', cargoArgs, consumer, {
      extraEnv: launchApp ? { SLINT_BACKEND: 'winit-software' } : {},
    });
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
