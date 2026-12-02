import { spawnSync } from 'node:child_process';
import {
  constants, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { inspectArchive, sha256 } from './inventory.mjs';

const buttonModes = ['button', 'button-trace', 'button-matrix'];
const defaultArgs = {
  'chrovelleaf-indicators-example': () => ['--smoke'],
  'chrovelleaf-content-consumer': (scratch, protocol) => protocol
    ? (protocol === 'wayland' ? ['--frameless'] : [])
    : ['--capture', join(scratch, 'content-capture')],
};

export function parseConsumerOptions(args, platform = process.platform) {
  const separator = args.indexOf('--');
  const options = separator < 0 ? args : args.slice(0, separator);
  const fixtureArgs = separator < 0 ? undefined : args.slice(separator + 1);
  const { values } = parseArgs({ args: options, options: {
    fixture: {type: 'string'}, bin: {type: 'string'}, example: {type: 'string'},
    features: {type: 'string'}, 'no-default-features': {type: 'boolean'},
    run: {type: 'boolean'}, wslg: {type: 'boolean'}, audit: {type: 'boolean'},
    archive: {type: 'string'}, 'save-archive': {type: 'string'}, artwork: {type: 'boolean'},
    indicators: {type: 'boolean'}, content: {type: 'boolean'}, button: {type: 'boolean'},
    'button-trace': {type: 'boolean'}, 'button-matrix': {type: 'boolean'},
    'button-wslg-output': {type: 'string'},
  } });
  const selectedButtons = buttonModes.filter(mode => values[mode]);
  const buttonOutput = values['button-wslg-output'];
  if ([values.run, values.wslg, values.audit, ...selectedButtons].filter(Boolean).length > 1) {
    throw new Error('Select one verification mode.');
  }
  if (buttonOutput && !values.wslg) throw new Error('--button-wslg-output requires --wslg.');
  if (values.wslg && platform !== 'linux') throw new Error('Run --wslg in the provisioned Linux distribution.');
  const fixtures = [
    values.fixture, values.artwork && 'artwork', values.indicators && 'indicators',
    values.content && 'content-consumer', (selectedButtons.length || buttonOutput) && 'consumer',
  ].filter(Boolean);
  if (fixtures.length > 1) throw new Error('Select one example to verify.');
  if ((values.bin && values.example) || ((selectedButtons.length || buttonOutput) && (values.bin || values.example))) {
    throw new Error('Select one Cargo executable target.');
  }
  if ((values.audit && (fixtures.length || values.bin || values.example || values.features || values['no-default-features'])) ||
      (fixtureArgs !== undefined && (!values.run && !values.wslg || selectedButtons.length || buttonOutput))) {
    throw new Error('Fixture arguments and executable options require an applicable build or run mode.');
  }
  return {
    fixture: fixtures[0] ?? 'consumer',
    target: values.bin ? {kind: 'bin', name: values.bin}
      : values.example ? {kind: 'example', name: values.example} : undefined,
    features: values.features,
    noDefaultFeatures: values['no-default-features'],
    launch: Boolean(values.run || selectedButtons.length),
    wslg: values.wslg,
    audit: values.audit,
    fixtureArgs: selectedButtons.length ? ['--' + selectedButtons[0]] : fixtureArgs,
    buttonOutput,
    archive: values.archive,
    saveArchive: values['save-archive'],
  };
}

function command(program, args, cwd, { capture = false, env = process.env } = {}) {
  const result = spawnSync(program, args, {
    cwd, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (capture && result.stdout) {
      for (const line of result.stdout.trim().split(/\r?\n/)) {
        if (!line.startsWith('{')) {
          console.error(line);
          continue;
        }
        const message = JSON.parse(line);
        if (message.reason === 'compiler-message') process.stderr.write(message.message.rendered ?? '');
      }
    }
    throw new Error(`${program} ${args.join(' ')} exited with ${result.status ?? result.signal}`);
  }
  return result.stdout;
}

function packageMetadata(cwd) {
  const metadata = JSON.parse(command('cargo', ['metadata', '--no-deps', '--locked', '--format-version', '1'],
    cwd, {capture: true}));
  const manifest = realpathSync(join(cwd, 'Cargo.toml'));
  const pkg = metadata.packages.find(entry => realpathSync(entry.manifest_path) === manifest);
  if (!pkg) throw new Error(`Cargo metadata did not report the package at ${manifest}`);
  return pkg;
}

export function selectExecutable(pkg, requested) {
  const binaries = pkg.targets.filter(target => target.kind.includes('bin'));
  const selection = requested ?? {
    kind: 'bin',
    name: pkg.default_run ?? (binaries.length === 1 ? binaries[0].name : undefined),
  };
  if (!selection.name) {
    throw new Error(`${pkg.name} needs an explicit --bin or --example. Available binaries: ${binaries.map(t => t.name).join(', ')}`);
  }
  if (!pkg.targets.some(target => target.name === selection.name && target.kind.includes(selection.kind))) {
    throw new Error(`${pkg.name} has no ${selection.kind} target named ${selection.name}`);
  }
  return selection;
}

function stageFixture(root, name, scratch, archiveRoot) {
  if (!/^[a-zA-Z0-9][\w-]*$/.test(name)) throw new Error(`Expected a directory name under examples/: ${name}`);
  const fixture = join(root, 'examples', name);
  const consumer = join(scratch, 'fixture');
  cpSync(fixture, consumer, {
    recursive: true,
    filter: path => {
      if (relative(fixture, path).split(/[/\\]/).some(part => ['target', '.git', '.project-local'].includes(part))) {
        return false;
      }
      if (lstatSync(path).isSymbolicLink()) throw new Error(`A standalone fixture cannot stage the symlink ${path}`);
      return true;
    },
  });
  const manifest = join(consumer, 'Cargo.toml');
  const source = readFileSync(manifest, 'utf8');
  const checkoutDependency = /^([\t ]*chrovelleaf[\t ]*=[\t ]*\{[\t ]*path[\t ]*=[\t ]*")\.\.\/\.\.("[\t ]*\})/gm;
  if ([...source.matchAll(checkoutDependency)].length !== 1) {
    throw new Error('Declare chrovelleaf = { path = "../.." } once in the fixture build dependencies.');
  }
  writeFileSync(manifest, source.replace(checkoutDependency, `$1../${archiveRoot}$2`));
  const pkg = packageMetadata(consumer);
  const dependency = pkg.dependencies.find(dep => dep.name === 'chrovelleaf' && dep.kind === 'build');
  if (!dependency?.path || realpathSync(dependency.path) !== realpathSync(join(scratch, archiveRoot))) {
    throw new Error('The staged fixture does not use the extracted crate as its build dependency.');
  }
  return {consumer, pkg};
}

export function cargoExecutable(stdout, pkg, selection, targetDir) {
  let artifact;
  for (const line of stdout.trim().split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    const message = JSON.parse(line);
    if (message.reason === 'compiler-message') process.stderr.write(message.message.rendered ?? '');
    if (message.reason === 'compiler-artifact' && message.package_id === pkg.id &&
        message.target.name === selection.name && message.target.kind.includes(selection.kind) &&
        message.executable) {
      artifact = message.executable;
    }
  }
  const path = artifact && isAbsolute(artifact) && relative(targetDir, artifact);
  if (!path || isAbsolute(path) || /^\.\.(?:[/\\]|$)/.test(path)) {
    throw new Error(`Cargo did not report an isolated executable for ${selection.name}`);
  }
  return artifact;
}

function retainArchive(archive, name, directory) {
  const destination = resolve(directory);
  mkdirSync(destination, {recursive: true});
  const path = join(destination, name);
  try {
    copyFileSync(archive, path, constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== 'EEXIST' || !readFileSync(archive).equals(readFileSync(path))) throw error;
  }
  return path;
}

export function verifyConsumer(root, options) {
  const pkg = packageMetadata(root);
  const archiveRoot = `${pkg.name}-${pkg.version}`;
  const archiveName = archiveRoot + '.crate';
  const retained = options.retainUnder;
  const targetBase = process.env.CARGO_TARGET_DIR ?? process.env.CARGO_BUILD_TARGET_DIR;
  const stagingRoot = retained ?? (targetBase ? resolve(root, targetBase, 'distribution-runs') : tmpdir());
  mkdirSync(stagingRoot, {recursive: true});
  const scratch = mkdtempSync(join(stagingRoot, retained ? 'packed-' : 'chrovelleaf-consumer-'));
  try {
    const packageTarget = join(scratch, 'crate-target');
    const archive = options.archive ? join(scratch, archiveName) : join(packageTarget, 'package', archiveName);
    if (options.archive) {
      copyFileSync(resolve(options.archive), archive);
    } else {
      command('cargo', ['package', '--locked', '--target-dir', packageTarget,
        ...(options.saveArchive ? [] : ['--allow-dirty'])], root, {
        env: {...process.env, CARGO_BUILD_BUILD_DIR: packageTarget},
      });
    }

    const report = inspectArchive(archive, archiveRoot, root, scratch, command);
    const packaged = packageMetadata(join(scratch, archiveRoot));
    if (packaged.name !== pkg.name || packaged.version !== pkg.version || packaged.dependencies.length) {
      throw new Error('Expected the packaged Chrovelleaf build helper with no Cargo dependencies.');
    }
    if (options.audit) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      buildFixture(root, options, scratch, archiveRoot);
    }

    if (options.saveArchive) {
      const path = retainArchive(archive, archiveName, options.saveArchive);
      (options.audit ? console.error : console.log)(sha256(readFileSync(path)), path);
    }
    return retained ? archive : undefined;
  } finally {
    if (!retained) rmSync(scratch, {recursive: true, force: true});
  }
}

function buildFixture(root, options, scratch, archiveRoot) {
  const {consumer, pkg} = stageFixture(root, options.fixture, scratch, archiveRoot);
  const selection = selectExecutable(pkg, options.target);
  // Cargo can reuse the wrong local crate when unrelated staged projects share a build directory.
  const env = {...process.env, CARGO_BUILD_BUILD_DIR: join(scratch, 'client-build')};
  for (const protocol of options.wslg ? ['wayland', 'x11'] : [null]) {
    const target = join(scratch, 'client-target', protocol ?? 'default');
    const features = protocol || options.noDefaultFeatures ? ['--no-default-features'] : [];
    const enabled = [protocol, options.features].filter(Boolean);
    if (enabled.length) features.push('--features', enabled.join(','));
    console.error(`Building the standalone ${options.fixture} target ${selection.name} from ${archiveRoot}.crate`);
    const output = command('cargo', ['build', '--locked', '--target-dir', target,
      '--message-format=json-render-diagnostics', '--' + selection.kind, selection.name, ...features],
    consumer, {env, capture: true});
    const executable = cargoExecutable(output, pkg, selection, target);
    const smoke = selection.kind === 'bin' ? defaultArgs[selection.name] : undefined;
    const args = options.fixtureArgs ?? smoke?.(scratch, protocol) ?? [];
    if (options.buttonOutput) {
      command('python3', ['-B', join(root, 'tools/linux/capture-button.py'),
        protocol, resolve(options.buttonOutput), executable], consumer);
    } else if (protocol) {
      command('python3', [join(root, 'tools/linux/smoke.py'), protocol, '--', executable, ...args], consumer);
    } else if (options.launch) {
      command(executable, args, consumer, {env: {...process.env, SLINT_BACKEND: 'winit-software'}});
    }
  }
}
