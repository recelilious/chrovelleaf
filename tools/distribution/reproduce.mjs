import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {isMain} from '../is-main.mjs';
import {sha256} from './inventory.mjs';

export function verifyRebuild(revision, retained, rebuilt, retainedAudit, rebuiltAudit) {
  assert.equal(retainedAudit.sourceRevision, revision, 'The archive identifies another checkout revision');
  assert.match(retainedAudit.archive, /^chrovelleaf-[\w.+-]+\.crate$/, 'Unexpected archive name');
  assert(retained.equals(rebuilt), 'The retained archive differs from the freshly packaged bytes');
  assert.deepEqual(rebuiltAudit, retainedAudit, 'The complete source audit reports differ');
  assert.equal(retainedAudit.sha256, sha256(retained), 'The audit and retained archive digests differ');
  return {sourceRevision: revision, archive: retainedAudit.archive, bytes: retained.length,
    sha256: retainedAudit.sha256, members: retainedAudit.files.length};
}

export function verifyDryRun(retained, dryRun, output) {
  assert.match(output, /^warning: aborting upload due to dry run\s*$/m, 'Cargo dry-run completion was missing');
  const yanked = output.match(/^warning: package .+ is yanked in registry .+$/gm);
  if (yanked) throw Error('Cargo reported yanked dependencies:\n' + yanked.join('\n'));
  assert(dryRun.equals(retained), 'The registry dry-run archive differs from the retained bytes');
}

export function verifySourceEndings(files, listing) {
  // Cargo packages the tracked manifest as Cargo.toml.orig alongside its normalized manifest.
  const sources = new Set(files.map(({path}) => path === 'Cargo.toml.orig' ? 'Cargo.toml' : path));
  const stale = [];
  for (const record of listing.split('\0')) {
    const tab = record.indexOf('\t');
    const path = record.slice(tab + 1);
    if (sources.has(path) && /\bw\/(?:crlf|mixed)\s+attr\/.*\beol=lf\s*$/.test(record.slice(0, tab))) {
      stale.push(path);
    }
  }
  if (stale.length) throw Error('Use a fresh checkout. Expected LF in packaged sources:\n' + stale.join('\n'));
}

export function auditEnvironment(env) {
  // The candidate verifier creates its own unique scratch directory and Cargo targets.
  // Inheriting the dry-run target here adds a second staging tree to every linker path.
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !['CARGO_TARGET_DIR', 'CARGO_BUILD_TARGET_DIR', 'CARGO_BUILD_BUILD_DIR'].includes(key.toUpperCase())));
}

function reproduce(checkout, archive) {
  const run = (program, args, env = process.env) => execFileSync(program, args, {
    cwd: checkout, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  function cleanRevision() {
    assert.equal(run('git', ['status', '--porcelain']).trim(), '', 'Use a clean candidate checkout');
    return run('git', ['rev-parse', '--verify', 'HEAD']).trim();
  }
  const revision = cleanRevision();
  const scratch = mkdtempSync(join(tmpdir(), 'chrovelleaf-release-'));
  try {
    const input = join(scratch, 'retained.crate');
    copyFileSync(archive, input);
    const target = join(scratch, 'target');
    const env = {...process.env, CARGO_TARGET_DIR: target, CARGO_BUILD_BUILD_DIR: target};
    const verifierEnv = auditEnvironment(process.env);
    const audit = (...args) => JSON.parse(run(process.execPath, [
      'tools/check-consumer-package.mjs', '--audit', ...args,
    ], verifierEnv));
    const retainedAudit = audit('--archive', input);
    verifySourceEndings(retainedAudit.files, run('git', ['ls-files', '--eol', '-z']));
    const rebuildDir = join(scratch, 'rebuild');
    const rebuiltAudit = audit('--save-archive', rebuildDir);
    assert.equal(basename(rebuiltAudit.archive), rebuiltAudit.archive, 'Unexpected package path');
    const retained = readFileSync(input);
    const rebuilt = readFileSync(join(rebuildDir, rebuiltAudit.archive));
    const record = verifyRebuild(revision, retained, rebuilt, retainedAudit, rebuiltAudit);
    // Cargo writes its dry-run confirmation to stderr. Keep stdout for the portable JSON receipt.
    const args = ['publish', '--locked', '--dry-run', '--registry', 'crates-io', '--color', 'never'];
    const result = spawnSync('cargo', args, {cwd: checkout, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
    if (result.error) throw result.error;
    const output = [result.stdout, result.stderr].join('\n');
    if (result.status !== 0) throw Error('Cargo registry dry run failed\n' + output);
    const dryRun = readFileSync(join(target, 'package', 'tmp-crate', rebuiltAudit.archive));
    assert.equal(cleanRevision(), revision, 'The candidate checkout changed during verification');
    verifyDryRun(retained, dryRun, output);
    return {...record,
      cargo: run('cargo', ['-V']).trim(), platform: process.platform, architecture: process.arch,
      registry: 'crates-io', uploaded: false};
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
}

if (isMain(import.meta)) {
  const args = process.argv.slice(2);
  assert.equal(args.length, 2, 'Usage: node tools/distribution/reproduce.mjs CANDIDATE_CHECKOUT RETAINED_CRATE');
  console.log(JSON.stringify(reproduce(realpathSync(args[0]), realpathSync(args[1])), null, 2));
}
