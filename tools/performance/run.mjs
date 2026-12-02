import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const repeats = Number(args[1] ?? 3);
if (!args[0] || args.length > 2 || !Number.isInteger(repeats) || repeats < 1) {
  throw new Error('Usage: node tools/performance/run.mjs OUTPUT_DIRECTORY [REPETITIONS=3]');
}
const output = resolve(args[0]);
// Require a fresh directory so different revisions and runs never overwrite one another.
mkdirSync(output);
const root = fileURLToPath(new URL('../../', import.meta.url));
const manifest = join(root, 'tools/performance/Cargo.toml');

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status ?? result.signal}`);
  }
  return result.stdout;
}

const build = run('cargo', [
  'build', '--manifest-path', manifest, '--release', '--locked', '--message-format=json',
]);
const executable = build.trim().split('\n').map((line) => JSON.parse(line)).find(
  ({ reason, target, executable }) =>
    reason === 'compiler-artifact' && target.name === 'chrovelleaf-performance' && executable,
)?.executable;
if (!executable) throw new Error('Cargo did not report a benchmark executable');

const cases = [
  ['population', 128, 8],
  ['population', 1024, 8],
  ['population', 8192, 8],
  ['scroll', 10_000, 8],
  ['scroll', 1_000_000, 8],
  ['idle', 1024, 10],
];
for (let repetition = 1; repetition <= repeats; repetition += 1) {
  for (const [mode, count, seconds] of cases) {
    const label = `${mode}-${count}-${repetition}`;
    console.log(`Running ${label}`);
    const report = JSON.parse(run(executable, [mode, String(count), String(seconds), '6']));
    writeFileSync(join(output, `${label}.json`), JSON.stringify(report, null, 2) + '\n', {
      flag: 'wx',
    });
  }
}
