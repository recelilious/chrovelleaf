import { spawnSync } from 'node:child_process';
import {
  constants, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';

const { values } = parseArgs({options: {
  artwork: {type: 'boolean'}, content: {type: 'boolean'}, run: {type: 'boolean'},
  wslg: {type: 'boolean'}, 'save-archive': {type: 'string'},
}});
const { run: launch, wslg } = values;
if (values.artwork && values.content) throw new Error('Select one standalone fixture.');
const fixtureName = values.artwork ? 'artwork' : values.content ? 'content-consumer' : 'consumer';
if (launch && wslg) throw new Error('Select one window verification mode.');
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

function inspectArchive(archive) {
  const members = run('tar', ['-tf', archive], root, { capture: true }).trim().split(/\r?\n/);
  const files = members.map((member) => member.replace(`${archiveRoot}/`, ''));
  const userGuides = ['README.md', 'docs/build.md', 'docs/divider.md', 'docs/content-contract.md'];
  const required = [
    'Cargo.toml', 'src/lib.rs', 'ui/chrovelleaf.slint', 'LICENSE', ...userGuides,
    'ui/generated/tokens.slint',
    'ui/content/composition.slint',
    'ui/content/settings.slint',
    'ui/content/labeled-value.slint',
    'ui/content/typography.slint',
    'ui/generated/content-tokens.slint',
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

  for (const file of userGuides) {
    const markdown = run('tar', ['-xOf', archive, archiveRoot + '/' + file], root, {capture: true});
    for (const [, link] of markdown.matchAll(/\]\(([^\s)]+)\)/g)) {
      if (/^(?:[\w+.-]+:|#|\/\/)/.test(link)) continue;
      const path = posix.join(posix.dirname(file), decodeURIComponent(link.split('#')[0]));
      if (!files.includes(path) && !files.some(entry => entry.startsWith(path.replace(/\/$/, '') + '/'))) {
        throw new Error(`Unresolved package documentation link in ${file}: ${link}`);
      }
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

  console.log(`Building the standalone ${fixtureName} example from ${archiveRoot}.crate`);
  if (wslg) {
    for (const protocol of ['wayland', 'x11']) {
      run('cargo', ['build', '--locked', '--no-default-features', '--features', protocol], consumer);
      run('python3', [join(root, 'tools/linux/smoke.py'), protocol, '--',
        join(target, 'debug', `chrovelleaf-${fixtureName}`),
        ...(values.content && protocol === 'wayland' ? ['--frameless'] : [])], consumer);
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
