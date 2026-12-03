import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargoExecutable } from '../distribution/consumer.mjs';
import { inspectArchive } from '../distribution/inventory.mjs';
import { relocateManifest } from '../distribution/manifest.mjs';

const [archiveArg, directoryArg, protocol, ...extra] = process.argv.slice(2);
if (!archiveArg || !directoryArg || extra.length ||
    (protocol && (process.platform !== 'linux' || !['wayland', 'x11'].includes(protocol)))) {
  throw new Error('Usage: node tools/performance/build-packaged.mjs ARCHIVE NEW_BUILD_DIRECTORY [wayland|x11]');
}
const archive = resolve(archiveArg);
const archiveRoot = basename(archive, '.crate');
if (!/^chrovelleaf-[0-9]+[.][0-9]+[.][0-9]+$/.test(archiveRoot) || !archive.endsWith('.crate')) {
  throw new Error('Pass a Chrovelleaf .crate archive from the matching checkout.');
}
const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = fileURLToPath(new URL('./', import.meta.url));
const directory = resolve(directoryArg);
mkdirSync(directory);

function command(program, args, cwd, { capture = false } = {}) {
  const result = spawnSync(program, args, {
    cwd, encoding: 'utf8', stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (capture && result.stdout) process.stderr.write(result.stdout);
    throw new Error(`${program} ${args.join(' ')} exited with ${result.status ?? result.signal}`);
  }
  return result.stdout;
}

const provenance = inspectArchive(archive, archiveRoot, root, directory, command);
const consumer = join(directory, 'fixture');
mkdirSync(consumer);
for (const member of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'src', 'ui']) {
  cpSync(join(fixture, member), join(consumer, member), { recursive: true });
}
const manifest = join(consumer, 'Cargo.toml');
const checkout = realpathSync(root);
writeFileSync(manifest, relocateManifest(readFileSync(manifest, 'utf8'), new Set(['chrovelleaf']),
  path => resolve(fixture, path) === checkout, '../' + archiveRoot));
const metadata = JSON.parse(command('cargo', ['metadata', '--no-deps', '--locked', '--format-version', '1'],
  consumer, { capture: true }));
const name = 'chrovelleaf-performance';
const pkg = metadata.packages.find(pkg => pkg.name === name);
const extracted = realpathSync(join(directory, archiveRoot));
for (const kind of [null, 'build']) {
  if (!pkg?.dependencies.some(dep => dep.name === 'chrovelleaf' && dep.kind === kind
    && dep.path && realpathSync(dep.path) === extracted)) {
    throw new Error(`Missing archived Chrovelleaf ${kind ?? 'runtime'} dependency.`);
  }
}
const features = protocol ? ['--no-default-features', '--features', protocol] : [];
const build = command('cargo', ['build', '--locked', '--release', '--message-format=json', ...features],
  consumer, { capture: true });
const executable = cargoExecutable(build, pkg, { kind: 'bin', name }, metadata.target_directory);
const installed = join(directory, basename(executable));
cpSync(executable, installed);
const report = {
  archive: provenance.archive, source_revision: provenance.sourceRevision,
  archive_sha256: provenance.sha256, executable: basename(installed),
  ...(protocol ? { protocol } : {}),
};
writeFileSync(join(directory, 'build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
