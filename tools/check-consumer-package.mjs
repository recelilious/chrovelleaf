import { spawnSync } from 'node:child_process';
import {
  constants, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';

const { values } = parseArgs({options: {
  artwork: {type: 'boolean'}, run: {type: 'boolean'}, wslg: {type: 'boolean'}, 'save-archive': {type: 'string'},
  'linux-servers': {type: 'string'}, 'divider-reference': {type: 'string'},
}});
const { run: launch, wslg, 'linux-servers': linuxServers, 'divider-reference': dividerReference } = values;
const fixtureName = values.artwork ? 'artwork' : 'consumer';
if ([launch, wslg, linuxServers].filter(Boolean).length > 1) {
  throw new Error('Select one window verification mode.');
}
if ((wslg || linuxServers) && process.platform !== 'linux') {
  throw new Error('Run --wslg and --linux-servers inside the provisioned Linux distribution.');
}
if (Boolean(linuxServers) !== Boolean(dividerReference)) {
  throw new Error('--linux-servers ARTIFACTS requires --divider-reference REFERENCE.');
}
if (linuxServers && values.artwork) {
  throw new Error('--linux-servers exercises the Divider consumer and matrix.');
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

function inspectArchive(archive) {
  const members = run('tar', ['-tf', archive], root, { capture: true }).trim().split(/\r?\n/);
  const files = members.map((member) => member.replace(`${archiveRoot}/`, ''));
  const required = [
    'Cargo.toml', 'src/lib.rs', 'ui/chrovelleaf.slint', 'README.md', 'LICENSE', 'docs/build.md',
    'docs/divider.md', 'ui/generated/tokens.slint',
    'ui/generated/licenses/react-spectrum-s2.LICENSE',
    'ui/generated/artwork.slint',
    'ui/internal/glyph.slint',
    'ui/generated/licenses/spectrum-artwork.NOTICE',
    'ui/generated/licenses/spectrum-workflow-icons.LICENSE',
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
}

const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-consumer-'));
try {
  // Separate archives across worktrees that share the compiled dependency cache.
  const stage = join(scratch, 'stage');
  const saving = values['save-archive'];
  run('cargo', ['package', '--locked', '--target-dir', stage, ...(saving ? [] : ['--allow-dirty'])], root);
  const archive = join(stage, 'package', archiveRoot + '.crate');
  inspectArchive(archive);
  run('tar', ['-xf', archive, '-C', scratch], root);
  const consumer = join(scratch, 'consumer');
  mkdirSync(consumer);
  const fixture = join(root, 'examples', fixtureName);
  const fixtureFiles = ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src', 'ui'];
  if (linuxServers) fixtureFiles.push('examples');
  for (const file of fixtureFiles) {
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

  console.log(`Building the standalone ${fixtureName} example from ${archiveRoot}.crate`);
  if (wslg || linuxServers) {
    const artifacts = linuxServers && resolve(linuxServers);
    if (artifacts) mkdirSync(artifacts);
    for (const protocol of ['wayland', 'x11']) {
      const example = artifacts ? ['--example', 'divider-matrix'] : [];
      run('cargo', ['build', '--locked', '--no-default-features', '--features', protocol, '--bins',
        ...example], consumer);
      const executable = join(target, 'debug', `chrovelleaf-${fixtureName}`);
      if (artifacts) {
        const output = join(artifacts, protocol);
        const isolated = join(root, 'tools/linux/isolated.py');
        run('python3', ['-B', isolated, '--logs', join(output, 'consumer'), '--require-exit',
          protocol, '--', executable], root, { extraEnv: { SLINT_SCALE_FACTOR: '1' } });
        run('python3', ['-B', isolated, '--logs', join(output, 'matrix'), '--require-exit',
          protocol, '--', join(target, 'debug/examples/divider-matrix'), '--smoke', output],
        root, { extraEnv: { SLINT_SCALE_FACTOR: '2' } });
        run(process.execPath, [join(root, 'tools/compare-divider.mjs'), resolve(dividerReference),
          output], root);
      } else {
        run('python3', [join(root, 'tools/linux/smoke.py'), protocol, '--', executable], consumer);
      }
    }
  } else {
    run('cargo', [launch ? 'run' : 'build', '--locked'], consumer, {
      extraEnv: launch ? { SLINT_BACKEND: 'winit-software' } : {},
    });
  }
  if (saving) {
    const destination = resolve(saving);
    mkdirSync(destination, {recursive: true});
    const path = join(destination, archiveRoot + '.crate');
    try {
      copyFileSync(archive, path, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST' || !readFileSync(archive).equals(readFileSync(path))) throw error;
    }
    console.log(createHash('sha256').update(readFileSync(path)).digest('hex'), path);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
