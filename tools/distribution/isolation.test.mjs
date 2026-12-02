import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const runner = new URL('./consumer.mjs', import.meta.url).href;

test('two checkouts with the same executable name run their own sources', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'chrovelleaf-isolation-'));
  const env = {...process.env, CARGO_TARGET_DIR: join(scratch, 'shared-cache')};
  const cli = `import { parseConsumerOptions, verifyConsumer } from ${JSON.stringify(runner)};
    verifyConsumer(process.argv[1], parseConsumerOptions(process.argv.slice(2)));`;

  async function buildAndRun(label, args) {
    const checkout = join(scratch, label);
    await mkdir(checkout);
    for (const name of ['Cargo.toml', 'Cargo.lock', 'LICENSE', 'README.md', 'distribution-inventory.json',
      'docs', 'research', 'src', 'ui']) {
      await cp(join(root, name), join(checkout, name), {recursive: true});
    }
    const fixture = join(checkout, 'examples', 'named');
    await mkdir(join(fixture, 'src'), {recursive: true});
    await writeFile(join(fixture, 'Cargo.toml'), `[package]
name = "distribution-probe"
version = "0.1.0"
edition = "2021"
default-run = "shared-name"

[[bin]]
name = "shared-name"
path = "src/main.rs"

[build-dependencies]
chrovelleaf = { path = "../.." }
`);
    await writeFile(join(fixture, 'src', 'main.rs'), `
fn main() {
    println!("{}", ${JSON.stringify(label)});
    println!("{}", std::env::args().nth(1).unwrap());
    println!("{}", env!("CARGO_MANIFEST_DIR"));
    println!("{}", std::env::current_exe().unwrap().display());
}
`);
    await run('cargo', ['generate-lockfile', '--offline'], {cwd: fixture, env});
    const {stdout} = await run(process.execPath, ['--input-type=module', '--eval', cli, checkout,
      '--fixture', 'named', '--run', '--', args], {cwd: checkout, env});
    return stdout.trim().split(/\r?\n/);
  }

  try {
    const builds = await Promise.allSettled([
      buildAndRun('first-checkout', 'argument A'),
      buildAndRun('other-checkout', 'argument B'),
    ]);
    const [first, second] = builds.map(build => {
      if (build.status === 'rejected') throw build.reason;
      return build.value;
    });
    assert.deepEqual(first.slice(0, 2), ['first-checkout', 'argument A']);
    assert.deepEqual(second.slice(0, 2), ['other-checkout', 'argument B']);
    assert.notEqual(first[2], second[2], 'build scripts see distinct staged manifests');
    assert.notEqual(first[3], second[3], 'the launched executables are distinct');
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
});
