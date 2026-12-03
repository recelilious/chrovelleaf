import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compiledPackages } from './graph.mjs';
import { sha256 } from '../distribution/inventory.mjs';
import { accessKitLicenses, upstream as overlayPins } from '../native-semantics/patches.mjs';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const forwardPath = path => path.split(sep).join('/');
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const accessKitRepository = 'https://github.com/AccessKit/accesskit';
const noticeSources = readJson(new URL('notices/sources.json', import.meta.url));

function pinnedNotices(repository, revision) {
  const origin = noticeSources.find(item => item.repository === repository && item.revisions.includes(revision));
  if (!origin) return [];
  return Object.entries(origin.files).map(([file, digest]) => {
    const bytes = readFileSync(new URL('notices/' + origin.project + '/' + file, import.meta.url));
    assert.equal(sha256(bytes), digest, 'Pinned upstream notice changed for ' + origin.project + '/' + file);
    return {file, bytes, upstream: repository + '/blob/' + revision + '/' + file};
  });
}

function registryLock(lock) {
  const pins = new Map();
  for (const block of lock.split(/^\[\[package\]\]\r?$/m).slice(1)) {
    const fields = Object.fromEntries([...block.matchAll(/^(name|version|source|checksum) = "([^"]+)"\r?$/gm)]
      .map(([, key, value]) => [key, value]));
    if (fields.source) pins.set(fields.name + '@' + fields.version + ':' + fields.source, fields.checksum);
  }
  return pins;
}

export function isNotice(path) {
  const parts = path.split('/');
  return /\.license$/i.test(parts.at(-1)) || parts.some(part =>
    /^(?:licen[cs]es?|notices?|copying|copyrights?|unlicense|ofl|third[._-]party[._-]notices?)(?:$|[._-])/i.test(part));
}

function safeRelative(path) {
  return path && !isAbsolute(path) && !path.includes('\\') && !path.split('/').includes('..');
}

function noticesOnDisk(root, directory = root) {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const file = join(directory, entry.name);
    const path = forwardPath(relative(root, file));
    if (entry.isDirectory() && entry.name !== 'target' && entry.name !== '.git') return noticesOnDisk(root, file);
    return entry.isFile() && isNotice(path) ? [path] : [];
  });
}

function extractRegistryNotices(pkg, pkgDir, declaredFile, destination, pins) {
  const sourceKey = pkg.name + '@' + pkg.version + ':' + pkg.source;
  const expected = pins.get(sourceKey);
  const registry = dirname(dirname(dirname(pkgDir)));
  const archive = join(registry, 'cache', basename(dirname(pkgDir)), pkg.name + '-' + pkg.version + '.crate');
  assert(expected && sha256(readFileSync(archive)) === expected, 'Registry archive checksum mismatch for ' + sourceKey);
  const prefix = pkg.name + '-' + pkg.version + '/';
  const listing = execFileSync('tar', ['-tf', archive], {encoding: 'utf8'}).trim().split(/\r?\n/);
  const members = listing.filter(member => member.startsWith(prefix) && !member.endsWith('/') &&
    safeRelative(member.slice(prefix.length)) &&
    (isNotice(member.slice(prefix.length)) || member === prefix + declaredFile ||
     member === prefix + '.cargo_vcs_info.json'));
  if (members.length) {
    execFileSync('tar', ['-xf', archive, '-C', destination, '--strip-components=1', ...members],
      {stdio: 'inherit'});
  }
  const vcs = join(destination, '.cargo_vcs_info.json');
  return {
    revision: existsSync(vcs) ? readJson(vcs).git?.sha1 ?? null : null,
    archiveSha256: expected,
    files: members.map(member => member.slice(prefix.length)).filter(path => path !== '.cargo_vcs_info.json'),
  };
}

export function copyLocalNotices(pkg, pkgDir, declaredFile, destination, context) {
  const vcs = join(pkgDir, '.cargo_vcs_info.json');
  const included = noticesOnDisk(pkgDir);
  if (safeRelative(declaredFile) && existsSync(join(pkgDir, declaredFile))) included.push(declaredFile);
  const patched = existsSync(join(pkgDir, 'CHROVELLEAF-PATCH.md'));
  if (patched) included.push('CHROVELLEAF-PATCH.md');
  const files = [...new Set(included)];
  for (const file of files) {
    const to = join(destination, file);
    mkdirSync(dirname(to), {recursive: true});
    copyFileSync(join(pkgDir, file), to);
  }
  if (pkg.id === context.root && !files.length) {
    copyFileSync(join(context.archivedRoot, 'LICENSE'), join(destination, 'LICENSE'));
    files.push('LICENSE');
  }
  const archived = relative(pkgDir, context.archivedRoot) === '';
  const pin = patched && !archived ? overlayPins[pkg.name] : null;
  const revision = existsSync(vcs) ? readJson(vcs).git?.sha1 ?? null : context.evidence.archive.sourceRevision;
  if (patched && archived) {
    assert(pkg.name === 'chrovelleaf' && basename(pkgDir) === pkg.name + '-' + pkg.version
      && existsSync(vcs) && revision && revision === context.evidence.archive.sourceRevision,
      'Modified package differs from its audited source archive');
  } else if (patched) {
    assert(pin && revision === pin.commit && pkg.version === pin.version, 'Overlay provenance differs for ' + pkg.name);
  }
  return {revision, files, archiveSha256: archived ? context.evidence.archive.sha256 : pin?.sha256 ?? null};
}

function systemConventions(evidence) {
  if (process.platform === 'win32') {
    assert(evidence.target.includes('-windows-'), 'Collect Windows evidence on its Windows build host.');
    const system = join(process.env.SystemRoot ?? 'C:/Windows', 'System32');
    const names = new Map(evidence.dynamicImports.names.map(name => [name.toLowerCase(), name]));
    return [...names.values()].map(name => ({
      name,
      provider: /^(?:vcruntime|msvcp)/i.test(name) ? 'MSVC runtime (redistribution review)'
        : /^api-ms-win-/i.test(name) ? 'Windows API-set contract'
        : existsSync(join(system, name)) ? 'Installed Windows System32 component' : null,
    }));
  }
  assert(process.platform === 'linux' && evidence.target.includes('-linux-'), 'Collect Fedora evidence on its Fedora build host.');
  const lookup = execFileSync('/usr/sbin/ldconfig', ['-p'], {encoding: 'utf8'});
  return evidence.dynamicImports.names.map(name => {
    const matches = lookup.split('\n').filter(row => row.trim().split(/\s+/)[0] === name);
    const line = evidence.target.startsWith('x86_64-') ? matches.find(row => row.includes('x86-64')) : matches[0];
    const path = line?.split(' => ').at(-1) ?? join('/lib64', name);
    let packageName = null;
    let declaredLicense = null;
    if (existsSync(path)) {
      try {
        [packageName, declaredLicense] = execFileSync('rpm', ['-qf', '--qf', '%{NAME}-%{VERSION}-%{RELEASE}\n%{LICENSE}', realpathSync(path)],
          {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim().split('\n');
      } catch {
        // A host library without an RPM owner requires a manual distribution check.
      }
    }
    return {name, provider: packageName, declaredLicense};
  });
}

function toolchainNotices(out, builds) {
  const compiler = execFileSync('rustc', ['-vV'], {encoding: 'utf8'}).trim();
  const match = builds.every(build => build.compiler === compiler);
  const commit = builds[0].compiler.match(/^commit-hash: (\w+)$/m)?.[1];
  const upstream = commit ? 'https://github.com/rust-lang/rust/tree/' + commit + '/library' : null;
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], {encoding: 'utf8'}).trim();
  const docs = join(sysroot, 'share', 'doc', 'rust');
  const library = 'COPYRIGHT-library.html';
  const files = [];
  if (match && existsSync(join(docs, library))) {
    const licenses = join(docs, 'licenses');
    const sources = [library];
    if (existsSync(licenses)) sources.push(...readdirSync(licenses, {withFileTypes: true})
      .filter(file => file.isFile()).map(file => 'licenses/' + file.name).sort(order));
    for (const sourcePath of sources) {
      const evidencePath = 'notices/rust/' + sourcePath;
      const bytes = readFileSync(join(docs, sourcePath));
      mkdirSync(dirname(join(out, evidencePath)), {recursive: true});
      writeFileSync(join(out, evidencePath), bytes);
      files.push({sourcePath, evidencePath, sha256: sha256(bytes)});
    }
  }
  return {target: builds[0].target, compiler: builds[0].compiler, upstream, files,
    review: files.length ? null : 'Collect the standard library copyright and licenses from the matching Rust distribution.'};
}

export function collect(out, dirs) {
  mkdirSync(out);
  const notices = join(out, 'notices');
  mkdirSync(notices);
  const catalog = new Map();
  const builds = [];
  const accessKit = accessKitLicenses();
  for (const dir of dirs) {
    const evidence = readJson(join(dir, 'build-evidence.json'));
    assert(!builds.length || builds[0].archive.sha256 === evidence.archive.sha256,
      'Group evidence from one source candidate per report.');
    const preview = join(dir, evidence.application.binary);
    assert.equal(sha256(readFileSync(preview)), evidence.application.sha256, 'Preview binary digest changed');
    assert.equal(sha256(readFileSync(join(dir, 'candidate.crate'))), evidence.archive.sha256, 'Candidate archive digest changed');
    const sourceAudit = readJson(join(dir, 'source-audit.json'));
    assert.equal(sourceAudit.sha256, evidence.archive.sha256, 'Source audit refers to a different archive');
    const stage = join(dir, 'sources');
    const lock = readFileSync(join(stage, evidence.profile === 'overlay' ? 'consumer' : 'fixture', 'Cargo.lock'));
    assert.equal(sha256(lock), evidence.lock.effective, 'Effective Cargo.lock changed');
    const pins = registryLock(lock.toString('utf8'));
    const archivedRoot = join(stage, sourceAudit.archive.replace(/\.crate$/, ''));
    const metadata = readJson(join(dir, 'metadata.json'));
    const messages = readFileSync(join(dir, 'build.jsonl'), 'utf8').split(/\r?\n/)
      .filter(line => line.startsWith('{')).map(line => JSON.parse(line));
    const context = {root: metadata.resolve.root, archivedRoot, evidence};
    const roots = join(dir, 'cargo-output-roots.json');
    const used = compiledPackages(metadata, messages, evidence.application.targetKind, evidence.target,
      existsSync(roots) ? readJson(roots) : undefined).map(({pkg, roles, targetKinds}) => {
      const pkgDir = dirname(pkg.manifest_path);
      const overlay = evidence.profile === 'overlay';
      let source = pkg.source;
      if (pkg.id === context.root) source = overlay ? 'overlay-fixture' : 'project-fixture';
      else if (relative(pkgDir, archivedRoot) === '') source = overlay ? 'overlay-chrovelleaf' : 'chrovelleaf-archive';
      source ??= 'overlay-dependency';
      const key = pkg.name + '@' + pkg.version + ':' + source;
      const registry = source.startsWith('registry+');
      if (registry && catalog.has(key)) assert.equal(catalog.get(key).archiveSha256, pins.get(key), 'Inconsistent registry lock for ' + key);
      if (!catalog.has(key)) {
        const directory = pkg.name + '-' + pkg.version + '-' + sha256(source).slice(0, 10);
        const destination = join(notices, directory);
        mkdirSync(destination);
        const declaredFile = pkg.license_file ? forwardPath(relative(pkgDir, resolve(pkgDir, pkg.license_file))) : null;
        const material = registry ? extractRegistryNotices(pkg, pkgDir, declaredFile, destination, pins)
          : copyLocalNotices(pkg, pkgDir, declaredFile, destination, context);
        const supplemental = new Map();
        const sourceTree = material.revision && pkg.repository?.startsWith('https://github.com/')
          ? pkg.repository.replace(/(?:\.git|\/)$/, '') + '/tree/' + material.revision : pkg.repository;
        const pinned = pkg.repository === accessKitRepository && material.revision === overlayPins.accesskit_windows.commit
          ? accessKit : pinnedNotices(pkg.repository, material.revision);
        for (const {file, bytes, upstream} of pinned) {
          const present = material.files.includes(file);
          if (registry && present) continue;
          writeFileSync(join(destination, file), bytes);
          supplemental.set(file, upstream);
          if (!present) material.files.push(file);
        }
        const files = material.files.sort(order).map(path => ({
          sourcePath: path, evidencePath: 'notices/' + directory + '/' + path,
          sha256: sha256(readFileSync(join(destination, path))),
          ...(supplemental.has(path) ? {upstream: supplemental.get(path)} : {}),
        }));
        const declared = pkg.license ?? (pkg.id === context.root ? 'Apache-2.0' : null);
        const missingDeclaration = declaredFile && !material.files.includes(declaredFile);
        const reasons = [
          !declared && 'Review the reported license text for its terms.',
          declared?.includes('/') && 'The manifest uses legacy slash-separated license notation.',
          missingDeclaration && 'The manifest license file is missing from its source package.',
          !files.length && 'No standalone license or attribution file found in the package.',
        ].filter(Boolean);
        catalog.set(key, {
          key, name: pkg.name, version: pkg.version, source, repository: pkg.repository,
          revision: material.revision, archiveSha256: material.archiveSha256,
          declaredLicense: declared, manifestLicenseFile: declaredFile,
          files,
          review: reasons.length ? {
            reasons,
            upstream: sourceTree ?? (pkg.source ? 'https://docs.rs/crate/' + pkg.name + '/' + pkg.version : null),
          } : null,
        });
      }
      return {key, roles, targetKinds};
    }).sort((a, b) => order(a.key, b.key));
    builds.push({...evidence, systemLibraries: systemConventions(evidence), packages: used});
  }
  assert(builds.length, 'Pass one or more build evidence directories.');
  copyFileSync(join(dirs[0], 'source-audit.json'), join(out, 'source-audit.json'));
  const packages = [...catalog.values()].sort((a, b) => order(a.key, b.key));
  const report = {builds, packages, toolchain: toolchainNotices(out, builds)};
  writeFileSync(join(out, 'inventory.json'), JSON.stringify(report, null, 2) + '\n');
  for (const build of builds) {
    const count = role => build.packages.filter(pkg => pkg.roles.includes(role)).length;
    console.log(build.profile + '/' + build.backend + ' ' + build.target + ' - ' + build.packages.length +
      ' compiled packages, ' + count('runtime') + ' runtime, ' + count('build') + ' build, ' +
      count('example-dev') + ' example-dev, ' + count('unclassified') + ' unclassified.');
  }
  console.log(packages.length + ' source records. ' + packages.filter(pkg => pkg.review).length + ' need manual review.');
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {output: {type: 'string'}}});
  assert(values.output && positionals.length, 'Usage: node tools/release-licenses/inventory.mjs --output NEW_DIRECTORY BUILD_EVIDENCE...');
  collect(resolve(values.output), positionals.map(path => resolve(path)));
}
