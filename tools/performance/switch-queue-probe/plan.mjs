import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [archiveArg, binaryArg, outputArg, countArg = '4', profile = 'stress', ...extra] = process.argv.slice(2);
const repeats = Number(countArg);
assert.ok(archiveArg && binaryArg && outputArg && !extra.length && ['stress', 'local'].includes(profile)
  && Number.isInteger(repeats) && repeats >= 1 && repeats <= 12,
'usage: plan.mjs ARCHIVED_339_ROOT QUEUE_BINARY NEW_PLAN_JSON [REPEATS=4] [stress|local]');
const archive = resolve(archiveArg);
const binary = resolve(binaryArg);
const path = join(archive, 'bench/plans', profile + '.json');
const plan = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const baseline = plan.cases.find(run => run.label === 'chrovelleaf-overlay');
const rune = plan.cases.find(run => run.label === 'spectrum-rune');
assert.equal(sha(baseline.exe), '0f79d677ca9b803e4c19b627a8e7714c8be282a352550fa7ecbed5c6074fbf25');
assert.equal(sha(rune.exe), '349ffe3a60dec3d962fed0480bdd00b09cfa6cf50eb8a4ef46d9683683891651');
assert.equal(sha(plan.observer.exe), 'be843bc72f3704483cd42e4dca0fedb0022a36e27d75be7d9ce27f14d39b2821');
assert.equal(plan.cases.length, 2);
plan.repeats = repeats;
plan.sample_ms = 100;
const digest = sha(binary);
for (const [label, env] of [
  ['chrovelleaf-queue-off', {}],
  ['chrovelleaf-queue-trace', { CHROVELLEAF_SWITCH_QUEUE_TRACE: '1' }],
]) {
  plan.cases.push({
    ...baseline, exe: binary, label, env, source_revision: '01b8fe41541a-windows-overlay-v2-queue',
    framework_revision: 'Slint 1.19.1, archived Windows overlay with queue diagnostic hooks',
  });
  plan.binary_sha256[label] = digest;
}
plan.preparation = { archived_plan_sha256: sha(path), queue_binary_sha256: digest };
writeFileSync(resolve(outputArg), JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' });
