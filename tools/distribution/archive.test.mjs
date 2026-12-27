import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { normalizedTextSha256 } from './inventory.mjs';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'tools/check-consumer-package.mjs');
const artwork = 'ui/generated/artwork.slint';
const designTokens = 'ui/generated/tokens.slint';

test('audit rejects broken packaged links and altered generated content in real crate archives', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'chrovelleaf-archive-audit-'));
  try {
    const stage = join(scratch, 'cargo');
    const env = {...process.env, CARGO_BUILD_BUILD_DIR: stage, CARGO_TARGET_DIR: stage};
    await run('cargo', ['package', '--locked', '--allow-dirty', '--target-dir', stage], {cwd: root, env});
    const pkgDir = join(stage, 'package');
    const crate = (await readdir(pkgDir)).find(name => name.endsWith('.crate'));
    assert.ok(crate);
    const original = join(pkgDir, crate);
    const unpacked = join(scratch, 'unpacked');
    await mkdir(unpacked);
    const {stdout} = await run('tar', ['-tf', original]);
    const members = stdout.trim().split(/\r?\n/);
    await run('tar', ['-xf', original, '-C', unpacked]);
    const packageDir = join(unpacked, crate.slice(0, -'.crate'.length));
    const rebuiltDirectory = join(scratch, 'rebuilt');
    await mkdir(rebuiltDirectory);
    const rebuilt = join(rebuiltDirectory, crate);
    const repack = (files = members) => run('tar', ['-czf', rebuilt, '-C', unpacked, ...files]);
    const audit = path => run(process.execPath, [cli, '--audit', '--archive', path], {cwd: root, env});

    const originalReport = JSON.parse((await audit(original)).stdout);
    const staleFilename = join(scratch, 'chrovelleaf-0.1.0-rc.2.crate');
    await writeFile(staleFilename, await readFile(original));
    await assert.rejects(audit(staleFilename), /Expected the archive filename/);
    const lock = join(packageDir, 'Cargo.lock');
    const lockText = await readFile(lock, 'utf8');
    await writeFile(lock, lockText.replace(/(name = "chrovelleaf"\r?\nversion = ")[^"]+/,
      (_, prefix) => prefix + '0.1.0-rc.2'));
    await repack();
    await assert.rejects(audit(rebuilt), /archive and lockfile Cargo versions differ/);
    await writeFile(lock, lockText);
    if (process.platform === 'win32' || process.platform === 'linux') {
      const check = join(root, 'tools/native-semantics/check-public-api.mjs');
      const backend = process.platform === 'linux' ? ['wayland'] : [];
      // Cargo can omit Git metadata in an exported or cross-mounted worktree.
      // Construct both archive variants regardless of which one the host produced.
      const vcs = crate.slice(0, -'.crate'.length) + '/.cargo_vcs_info.json';
      const without = members.filter(name => name !== vcs);
      const rejectStock = async (name, reason) => {
        const destination = join(scratch, name);
        await assert.rejects(run(process.execPath, [check, '--stock', rebuilt, destination, ...backend], {cwd: root, env}), reason);
        assert.ok(!(await readdir(destination)).includes('fixture'), 'Reject the archive before staging an application');
      };
      await repack(without);
      await rejectStock('missing revision', /Expected a recorded Git revision/);
      const previous = members.includes(vcs) ? await readFile(join(unpacked, vcs)) : undefined;
      await writeFile(join(unpacked, vcs), JSON.stringify({git: {sha1: 'a'.repeat(40), dirty: true}, path_in_vcs: ''}));
      await repack([...without, vcs]);
      await rejectStock('dirty revision', /Expected an archive from a clean revision/);
      if (previous) await writeFile(join(unpacked, vcs), previous);
    }
    const transferGuide = join(packageDir, 'docs/transfer.md');
    const guideText = await readFile(transferGuide, 'utf8');
    await writeFile(transferGuide, guideText + '\n[Unpackaged example](../examples/transfer)\n');
    await repack();
    await assert.rejects(audit(rebuilt), /Missing packaged link from docs\/transfer\.md: \.\.\/examples\/transfer/);
    await writeFile(transferGuide, guideText);

    const notice = join(packageDir, 'ui/generated/licenses/numeric-currency.LICENSE');
    const unicodeNotice = await readFile(notice);
    await writeFile(notice, await readFile(join(packageDir, 'LICENSE')));
    await repack();
    await assert.rejects(audit(rebuilt), /Reviewed content digest mismatch: ui\/generated\/licenses\/numeric-currency\.LICENSE/);
    await writeFile(notice, unicodeNotice);

    const artworkFile = join(packageDir, artwork);
    const svgText = await readFile(artworkFile, 'utf8');
    const lf = svgText.replaceAll('\r\n', '\n');
    const alternate = svgText === lf ? lf.replaceAll('\n', '\r\n') : lf;
    await writeFile(artworkFile, alternate);
    await repack();
    const alternateReport = JSON.parse((await audit(rebuilt)).stdout);
    const artworkHash = report => report.files.find(entry => entry.path === artwork).sha256;
    assert.notEqual(artworkHash(originalReport), artworkHash(alternateReport));

    const changedArtwork = svgText.replace('viewbox-width: 20', 'viewbox-width: 19');
    assert.notEqual(changedArtwork, svgText);
    await writeFile(artworkFile, changedArtwork);
    await repack();
    await assert.rejects(audit(rebuilt), /Reviewed content digest mismatch: ui\/generated\/artwork\.slint/);

    const policyFile = join(packageDir, 'distribution-inventory.json');
    const policyText = await readFile(policyFile, 'utf8');
    const forgedPolicy = JSON.parse(policyText);
    forgedPolicy.files[artwork].textSha256 = normalizedTextSha256(Buffer.from(changedArtwork));
    await writeFile(policyFile, JSON.stringify(forgedPolicy));
    await repack();
    await assert.rejects(audit(rebuilt), /Archive and checkout distribution inventories differ/);

    const tokenFile = join(packageDir, designTokens);
    const tokenText = await readFile(tokenFile, 'utf8');
    const changedToken = tokenText.replace('#e1e1e1', '#e1e1e0');
    assert.notEqual(changedToken, tokenText);
    await writeFile(artworkFile, svgText);
    await writeFile(policyFile, policyText);
    await writeFile(tokenFile, changedToken);
    await repack();
    await assert.rejects(audit(rebuilt), /Reviewed content digest mismatch: ui\/generated\/tokens\.slint/);
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
});
