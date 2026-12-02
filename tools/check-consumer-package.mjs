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
  artwork: {type: 'boolean'}, content: {type: 'boolean'}, indicators: {type: 'boolean'},
  identity: {type: 'boolean'}, run: {type: 'boolean'},
  wslg: {type: 'boolean'}, preferences: {type: 'boolean'}, 'save-archive': {type: 'string'},
  button: {type: 'boolean'}, 'button-trace': {type: 'boolean'}, 'button-matrix': {type: 'boolean'},
  'button-wslg-output': {type: 'string'},
  'linux-servers': {type: 'string'}, 'divider-reference': {type: 'string'},
}});
const {
  run: launch, wslg, identity, preferences,
  'linux-servers': linuxServers, 'divider-reference': dividerReference,
} = values;
const fixtureOptions = ['artwork', 'content', 'indicators'].filter(mode => values[mode]);
const fixtureName = values.content ? 'content-consumer' : fixtureOptions[0] ?? 'consumer';
const binary = values.indicators ? 'chrovelleaf-indicators-example' : `chrovelleaf-${fixtureName}`;
const buttonMode = ['button', 'button-trace', 'button-matrix'].filter(mode => values[mode]);
const buttonWslgOutput = values['button-wslg-output'];
if ([launch, wslg, preferences, linuxServers, ...buttonMode].filter(Boolean).length > 1) {
  throw new Error('Select one window verification mode.');
}
if (buttonWslgOutput && !wslg) throw new Error('--button-wslg-output requires --wslg.');
if (fixtureOptions.length > 1 || (fixtureOptions.length && (preferences || buttonMode.length || buttonWslgOutput))) {
  throw new Error('Select one example to verify.');
}
if (identity && (fixtureOptions.length || launch || preferences || linuxServers || buttonMode.length || buttonWslgOutput)) {
  throw new Error('Select one example to verify.');
}
if ((wslg || linuxServers) && process.platform !== 'linux') {
  throw new Error('Run --wslg and --linux-servers inside the provisioned Linux distribution.');
}
if (Boolean(linuxServers) !== Boolean(dividerReference)) {
  throw new Error('--linux-servers ARTIFACTS requires --divider-reference REFERENCE.');
}
if (linuxServers && fixtureName !== 'consumer') {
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
  const userGuides = ['README.md', 'docs/build.md', 'docs/divider.md', 'docs/content-contract.md',
    'docs/button.md', 'docs/button-contract.md', 'docs/indicators-contract.md',
    'docs/indicators-verification.md', 'docs/preferences.md'];
  const required = [
    'Cargo.toml', 'src/lib.rs', 'ui/chrovelleaf.slint', 'LICENSE', ...userGuides,
    'ui/generated/tokens.slint',
    'ui/button.slint',
    'ui/generated/button-styles.slint',
    'ui/content/composition.slint',
    'ui/content/settings.slint',
    'ui/content/labeled-value.slint',
    'ui/content/typography.slint',
    'ui/generated/content-tokens.slint',
    'src/preferences/mod.rs', 'src/preferences/mundy_settings.rs', 'src/preferences/system_colors.rs',
    'src/preferences/windows.rs', 'ui/generated/preference-colors.slint', 'ui/preferences.slint',
    'ui/indicators.slint',
    'ui/generated/indicator-tokens.slint',
    'ui/generated/identity-tokens.slint',
    'ui/controls/identity-display.slint',
    'ui/controls/identity-loading.slint',
    'ui/controls/identity-notification.slint',
    'ui/internal/skeleton-surface.slint',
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
  const fixtureFiles = ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src', 'ui'];
  if (fixtureName === 'consumer') fixtureFiles.push('examples');
  for (const file of fixtureFiles) {
    cpSync(join(fixture, file), join(consumer, file), { recursive: true });
  }

  const manifestFile = join(consumer, 'Cargo.toml');
  const manifest = readFileSync(manifestFile, 'utf8');
  const checkoutDependency = 'chrovelleaf = { path = "../.."';
  if (!manifest.includes(checkoutDependency)) {
    throw new Error('The consumer fixture no longer uses the expected checkout path');
  }
  writeFileSync(manifestFile, manifest.replaceAll(checkoutDependency,
    `chrovelleaf = { path = "../${archiveRoot}"`));

  console.log(`Building the standalone ${identity ? 'identity-matrix' : fixtureName} example from ${archiveRoot}.crate`);
  const exampleArgs = identity ? ['--example', 'identity-matrix'] : [];
  if (linuxServers) {
    const artifacts = resolve(linuxServers);
    const isolated = join(root, 'tools/linux/isolated.py');
    mkdirSync(artifacts);
    for (const protocol of ['wayland', 'x11']) {
      run('cargo', ['build', '--locked', '--no-default-features', '--features', protocol,
        '--bins', '--example', 'divider-matrix'], consumer);
      const output = join(artifacts, protocol);
      run('python3', ['-B', isolated, '--logs', join(output, 'consumer'), '--require-exit',
        protocol, '--', join(target, 'debug/chrovelleaf-consumer')],
      root, { extraEnv: { SLINT_SCALE_FACTOR: '1' } });
      run('python3', ['-B', isolated, '--logs', join(output, 'matrix'), '--require-exit',
        protocol, '--', join(target, 'debug/examples/divider-matrix'), '--smoke', output],
      root, { extraEnv: { SLINT_SCALE_FACTOR: '2' } });
      run(process.execPath, [join(root, 'tools/compare-divider.mjs'), resolve(dividerReference),
        output], root);
    }
  } else if (wslg) {
    for (const protocol of ['wayland', 'x11']) {
      run('cargo', ['build', '--locked', '--no-default-features', '--features', protocol, ...exampleArgs], consumer);
      const executable = identity ? join(target, 'debug', 'examples', 'identity-matrix') : join(target, 'debug', binary);
      if (buttonWslgOutput) {
        run('python3', ['-B', join(root, 'tools/linux/capture-button.py'), protocol, resolve(buttonWslgOutput), executable], consumer);
      } else {
        const args = identity ? ['--probe'] : values.indicators ? ['--smoke']
          : values.content && protocol === 'wayland' ? ['--frameless'] : [];
        run('python3', [join(root, 'tools/linux/smoke.py'), protocol, '--', executable, ...args], consumer);
      }
    }
  } else if (identity) {
    run('cargo', ['run', '--locked', ...exampleArgs, '--', '--verify'], consumer);
  } else if (preferences) {
    run('cargo', ['run', '--locked', '--features', 'native-preferences', '--example',
      'native-preferences', '--', '--smoke'], consumer, {
      extraEnv: { SLINT_BACKEND: 'winit-software' },
    });
  } else {
    const launchApp = launch || buttonMode.length > 0;
    const cargoArgs = [launchApp ? 'run' : 'build', '--locked'];
    if (buttonMode.length) cargoArgs.push('--', '--' + buttonMode[0]);
    if (launch && values.indicators) cargoArgs.push('--', '--smoke');
    run('cargo', cargoArgs, consumer, {
      extraEnv: launchApp ? { SLINT_BACKEND: 'winit-software' } : {},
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
