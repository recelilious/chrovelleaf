import { spawnSync } from 'node:child_process';
import {
  constants, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { inspectArchive, inventoryPaths, sha256, verifySourceEndings } from './inventory.mjs';
import { relocateManifest } from './manifest.mjs';

const preferencesFeature = 'native-preferences';
const buttonModes = ['button', 'button-trace', 'button-matrix'];
const defaultArgs = new Map([
  ['chrovelleaf-indicators-example', () => ['--smoke']],
  ['chrovelleaf-content-consumer', protocol => protocol === 'wayland' ? ['--frameless'] : []],
]);

export function parseConsumerOptions(args, platform = process.platform) {
  const separator = args.indexOf('--');
  const options = separator < 0 ? args : args.slice(0, separator);
  const fixtureArgs = separator < 0 ? undefined : args.slice(separator + 1);
  const { values } = parseArgs({ args: options, options: {
    fixture: {type: 'string'}, bin: {type: 'string'}, example: {type: 'string'},
    features: {type: 'string'}, 'no-default-features': {type: 'boolean'},
    run: {type: 'boolean'}, wslg: {type: 'boolean'}, 'require-exit': {type: 'boolean'}, audit: {type: 'boolean'},
    archive: {type: 'string'}, 'save-archive': {type: 'string'}, artwork: {type: 'boolean'},
    indicators: {type: 'boolean'}, content: {type: 'boolean'}, preferences: {type: 'boolean'}, button: {type: 'boolean'},
    'button-trace': {type: 'boolean'}, 'button-matrix': {type: 'boolean'},
    'button-wslg-output': {type: 'string'}, 'wslg-logs': {type: 'string'},
    'linux-servers': {type: 'string'}, 'divider-reference': {type: 'string'},
  } });
  const { preferences } = values;
  const selectedButtons = buttonModes.filter(mode => values[mode]);
  const buttonOutput = values['button-wslg-output'];
  const wslgLogs = values['wslg-logs'];
  const linuxServers = values['linux-servers'];
  if (linuxServers !== undefined && !linuxServers.trim()) {
    throw new Error('--linux-servers requires a new directory.');
  }
  const dividerReference = values['divider-reference'];
  if ([values.run, values.wslg, values.audit, linuxServers, preferences, ...selectedButtons].filter(Boolean).length > 1) {
    throw new Error('Select one verification mode.');
  }
  if (buttonOutput && !values.wslg) throw new Error('--button-wslg-output requires --wslg.');
  if (wslgLogs !== undefined && (!values.wslg || buttonOutput || !wslgLogs.trim())) {
    throw new Error('--wslg-logs requires the ordinary --wslg probe and a new directory.');
  }
  if (values['require-exit'] && (!values.wslg || buttonOutput)) {
    throw new Error('--require-exit requires the ordinary --wslg probe.');
  }
  if ((values.wslg || linuxServers) && platform !== 'linux') {
    throw new Error('Run --wslg and --linux-servers inside the provisioned Linux distribution.');
  }
  if (dividerReference && !linuxServers) throw new Error('--divider-reference requires --linux-servers.');
  if (linuxServers && !dividerReference && !values.bin && !values.example) {
    throw new Error('--linux-servers requires --divider-reference or an explicit --bin or --example target.');
  }
  const fixtures = [
    values.fixture, values.artwork && 'artwork', values.indicators && 'indicators',
    values.content && 'content-consumer', (selectedButtons.length || buttonOutput || preferences) && 'consumer',
  ].filter(Boolean);
  if (fixtures.length > 1) throw new Error('Select one example to verify.');
  if (dividerReference && ((fixtures.length && fixtures[0] !== 'consumer') || values.bin || values.example)) {
    throw new Error('--linux-servers exercises the Divider consumer and matrix.');
  }
  if ((values.bin && values.example) || ((selectedButtons.length || buttonOutput || preferences) && (values.bin || values.example))) {
    throw new Error('Select one Cargo executable target.');
  }
  if (values.example === 'public-api' && fixtureArgs?.includes('--offscreen') && (values.wslg || linuxServers)) {
    throw new Error('The offscreen public consumer cannot verify a display protocol.');
  }
  const acceptsFixtureArgs = values.run || values.wslg || (linuxServers && !dividerReference);
  if ((values.audit && (fixtures.length || values.bin || values.example || values.features || values['no-default-features'])) ||
      (fixtureArgs !== undefined && (!acceptsFixtureArgs || selectedButtons.length || buttonOutput))) {
    throw new Error('Fixture arguments and executable options require an applicable build or run mode.');
  }
  return {
    fixture: fixtures[0] ?? 'consumer',
    target: values.bin ? {kind: 'bin', name: values.bin}
      : preferences || values.example ? {kind: 'example', name: preferences ? preferencesFeature : values.example} : undefined,
    features: [values.features, preferences && preferencesFeature].filter(Boolean).join(','),
    noDefaultFeatures: values['no-default-features'],
    launch: Boolean(values.run || selectedButtons.length || preferences),
    wslg: values.wslg,
    wslgLogs,
    requireExit: values['require-exit'],
    audit: values.audit,
    fixtureArgs: preferences ? ['--smoke'] : selectedButtons.length ? ['--' + selectedButtons[0]] : fixtureArgs,
    buttonOutput,
    linuxServers,
    dividerReference,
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

export function stageFixture(root, name, scratch, archiveRoot) {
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
  const checkout = realpathSync(root);
  const pointsToCheckout = path => {
    const candidate = resolve(fixture, path);
    return existsSync(candidate) && relative(checkout, realpathSync(candidate)) === '';
  };
  const imports = packageMetadata(fixture).dependencies.filter(dep =>
    dep.name === 'chrovelleaf' && dep.path && pointsToCheckout(dep.path));
  if (!imports.some(dep => dep.kind === 'build')) {
    throw new Error('Declare Chrovelleaf as a path build dependency pointing to the checkout root.');
  }

  const names = new Set(imports.map(dep => dep.rename ?? dep.name));
  const source = readFileSync(manifest, 'utf8');
  writeFileSync(manifest, relocateManifest(source, names, pointsToCheckout, '../' + archiveRoot));

  const pkg = packageMetadata(consumer);
  const extracted = realpathSync(join(scratch, archiveRoot));
  for (const dependency of imports) {
    const relocated = pkg.dependencies.some(dep =>
      isDeepStrictEqual({...dep, path: dependency.path}, dependency) &&
      dep.path && existsSync(dep.path) && relative(extracted, realpathSync(dep.path)) === '');
    if (!relocated) {
      throw new Error(`The staged fixture does not use the extracted crate for ${dependency.rename ?? dependency.name} (${dependency.kind ?? 'runtime'}).`);
    }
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

export function hasReviewedDependencies(pkg, policy, defaults = [], groups = {}) {
  // A convenience feature may only combine independently audited features.
  for (const [feature, members] of Object.entries(groups)) {
    if (!Array.isArray(members) || !members.length || Object.hasOwn(policy, feature) ||
        members.some(name => !Object.hasOwn(policy, name)) ||
        !isDeepStrictEqual([...(pkg.features[feature] ?? [])].sort(), [...members].sort())) return false;
  }
  // Cargo declares a shared optional dependency once across features.
  const declarations = new Map();
  for (const {dependencyFeatures = [], ...member} of Object.values(policy).flat()) {
    if (!Array.isArray(dependencyFeatures) ||
        dependencyFeatures.some(feature => typeof feature !== 'string' || !/^[\w-]+$/.test(feature))) return false;
    const key = JSON.stringify([member.name, member.target]);
    const previous = declarations.get(key);
    if (previous && !isDeepStrictEqual(previous, member)) return false;
    declarations.set(key, member);
  }
  if (!Array.isArray(defaults) || !defaults.every(feature => Object.hasOwn(policy, feature)) ||
      !isDeepStrictEqual([...(pkg.features.default ?? [])].sort(), [...defaults].sort()) ||
      pkg.dependencies.length !== declarations.size) return false;
  for (const [feature, members] of Object.entries(policy)) {
    const enabled = members.flatMap(({name, dependencyFeatures = []}) => [
      'dep:' + name, ...dependencyFeatures.map(dependencyFeature => name + '/' + dependencyFeature),
    ]).sort();
    if (!isDeepStrictEqual([...(pkg.features[feature] ?? [])].sort(), enabled)) return false;
  }
  return [...declarations.values()].every(({name, minimumVersion, version, target}) => pkg.dependencies.some(dep =>
    dep.name === name && dep.req === (minimumVersion ? `>=${minimumVersion}, <=${version}` : '=' + version) &&
    dep.target === target &&
    dep.optional && !dep.kind && !dep.rename && !dep.path && !dep.registry &&
    dep.source === 'registry+https://github.com/rust-lang/crates.io-index'));
}

// Both temporary smoke runs and retained public examples inspect the same archive
// inventory and the Cargo manifest produced by packaging.
export function unpackConsumerArchive(root, archive, scratch, pkg = packageMetadata(root)) {
  const archiveRoot = `${pkg.name}-${pkg.version}`;
  const report = inspectArchive(archive, archiveRoot, root, scratch, command);
  const packaged = packageMetadata(join(scratch, archiveRoot));
  if (packaged.name !== pkg.name || packaged.version !== pkg.version || packaged.rust_version !== pkg.rust_version ||
      packaged.license !== report.origins.chrovelleaf.license ||
      !hasReviewedDependencies(packaged, report.runtimeFeatures, report.defaultRuntimeFeatures,
        report.runtimeFeatureGroups)) {
    throw new Error('The packaged build helper differs from the reviewed version, Rust requirement, license or runtime features.');
  }
  return {report, archiveRoot};
}

export function verifyConsumer(root, options) {
  // Cargo reads working-tree bytes even when Git considers a CRLF file clean.
  if (options.saveArchive && !options.archive && existsSync(join(root, '.git'))) {
    verifySourceEndings(inventoryPaths(root), command('git', ['ls-files', '--eol', '-z'], root, {capture: true}));
  }
  const pkg = packageMetadata(root);
  const archiveRoot = `${pkg.name}-${pkg.version}`;
  const archiveName = archiveRoot + '.crate';
  if (options.archive && basename(options.archive) !== archiveName) {
    throw new Error(`Expected the archive filename ${archiveName}. Use the matching checkout and download.`);
  }
  const targetBase = process.env.CARGO_TARGET_DIR ?? process.env.CARGO_BUILD_TARGET_DIR;
  const stagingRoot = targetBase ? resolve(root, targetBase, 'distribution-runs') : tmpdir();
  mkdirSync(stagingRoot, {recursive: true});
  const scratch = mkdtempSync(join(stagingRoot, 'chrovelleaf-consumer-'));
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

    const {report} = unpackConsumerArchive(root, archive, scratch, pkg);
    if (options.audit) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const logs = options.linuxServers || options.wslgLogs;
      if (logs) mkdirSync(logs, {mode: 0o700});
      buildFixture(root, options, scratch, archiveRoot);
      if (logs) {
        writeFileSync(join(logs, 'source-audit.json'), JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
      }
    }

    if (options.saveArchive) {
      const path = retainArchive(archive, archiveName, options.saveArchive);
      (options.audit ? console.error : console.log)(sha256(readFileSync(path)), path);
    }
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
}

function buildFixture(root, options, scratch, archiveRoot) {
  const {consumer, pkg} = stageFixture(root, options.fixture, scratch, archiveRoot);
  const requested = options.dividerReference ? [
    {kind: 'bin', name: 'chrovelleaf-consumer'},
    {kind: 'example', name: 'divider-matrix'},
  ] : [options.target];
  const selections = requested.map(target => selectExecutable(pkg, target));
  const targets = selections.flatMap(({kind, name}) => ['--' + kind, name]);

  // Cargo can reuse the wrong local crate when unrelated staged projects share a build directory.
  const env = {...process.env, CARGO_BUILD_BUILD_DIR: join(scratch, 'client-build')};
  for (const protocol of options.wslg || options.linuxServers ? ['wayland', 'x11'] : [null]) {
    const target = join(scratch, 'client-target', protocol ?? 'default');
    const features = protocol || options.noDefaultFeatures ? ['--no-default-features'] : [];
    const enabled = [protocol, options.features].filter(Boolean);
    if (enabled.length) features.push('--features', enabled.join(','));
    console.error('Building the standalone ' + options.fixture + ' targets ' +
      selections.map(selection => selection.name).join(', ') + ' from ' + archiveRoot + '.crate');
    const output = command('cargo', ['build', '--locked', '--target-dir', target,
      '--message-format=json-render-diagnostics', ...targets, ...features],
    consumer, {env, capture: true});
    const executables = selections.map(selection => cargoExecutable(output, pkg, selection, target));
    if (options.dividerReference) {
      runLinuxServerChecks(root, protocol, resolve(options.linuxServers, protocol), executables, options.dividerReference);
    } else {
      runFixture(root, consumer, options, protocol, selections[0], executables[0]);
    }
  }
}

export function runFixture(root, consumer, options, protocol, selection, executable) {
  const smoke = selection.kind === 'bin' ? defaultArgs.get(selection.name) : undefined;
  const args = options.fixtureArgs ?? smoke?.(protocol) ?? [];
  const publicApi = options.fixture === 'consumer' && selection.kind === 'example' && selection.name === 'public-api';
  // A full WSLg run also needs the client output when no retained logs were requested.
  const wslgLogs = options.wslgLogs ?? (publicApi && options.requireExit && join(consumer, 'public-api-logs'));
  let directLog;
  if (options.buttonOutput) {
    command('python3', ['-B', join(root, 'tools/linux/capture-button.py'),
      protocol, resolve(options.buttonOutput), executable], consumer);
  } else if (options.linuxServers) {
    runIsolatedFixture(root, protocol, resolve(options.linuxServers, protocol), executable, args, '1');
  } else if (protocol) {
    const completion = options.requireExit ? ['--require-exit'] : [];
    const logs = wslgLogs ? ['--logs', resolve(wslgLogs, protocol)] : [];
    command('python3', ['-B', join(root, 'tools/linux/smoke.py'), ...completion, ...logs, protocol, '--', executable, ...args], consumer);
  } else if (options.launch) {
    directLog = command(executable, args, consumer, {
      env: {...process.env, SLINT_BACKEND: 'winit-software'}, capture: publicApi,
    });
    if (publicApi) process.stdout.write(directLog);
  }
  // A first-frame probe can stop before the example visits the remaining pages.
  const logs = options.linuxServers || (options.requireExit && wslgLogs);
  if (publicApi && (logs || directLog != null)) {
    const {tasks} = JSON.parse(readFileSync(join(root, 'project/schedule.json'), 'utf8'));
    checkPublicPages(tasks, directLog ?? readFileSync(resolve(logs, protocol, protocol + '.log'), 'utf8'));
  }
}

export function checkPublicPages(tasks, log) {
  const pages = tasks.filter(task => task.controls?.length);
  let total = 0;
  const expected = pages.map(({id, controls}) => {
    const count = controls.filter(name => name !== 'Collection').length;
    total += count;
    return `fixture: ${id} page rendered with ${count} component instances`;
  });
  expected.push(`fixture: all ${total} component instances mounted and Collection data verified`);
  const observed = log.split(/\r?\n/).filter(line => line.startsWith('fixture: '));
  if (!pages.length || !isDeepStrictEqual(observed, expected)) {
    throw new Error('Expected one ordered public-api render per family and the final Collection assertion.');
  }
}

function runIsolatedFixture(root, protocol, output, executable, args, scale) {
  const isolated = join(root, 'tools/linux/isolated.py');
  command('python3', ['-B', isolated, '--logs', output, '--record-receipt', '--require-exit',
    protocol, '--', executable, ...args], root, {env: {...process.env, SLINT_SCALE_FACTOR: scale}});
}

function runLinuxServerChecks(root, protocol, output, [consumer, matrix], reference) {
  runIsolatedFixture(root, protocol, join(output, 'consumer'), consumer, [], '1');
  runIsolatedFixture(root, protocol, join(output, 'matrix'), matrix, ['--smoke', output], '2');
  command(process.execPath, [join(root, 'tools/compare-divider.mjs'), resolve(reference), output], root);
}
