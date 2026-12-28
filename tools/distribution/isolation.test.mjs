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
      'data', 'docs', 'research', 'src', 'tests', 'ui']) {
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

[features]
default = ["runtime"]
runtime = ["dep:chrovelleaf"]

[dependencies]
chrovelleaf = { optional = true, default-features = false, path = "./../.." }
local-helper = { path = "support/../support" }

[build-dependencies.chrovelleaf]
features = []
path = '../../.'

[target.'cfg(unix)'.dev-dependencies.chrovelleaf]
path = "../.."
`);
    const auxiliary = join(fixture, 'support');
    await mkdir(join(auxiliary, 'src'), {recursive: true});
    await writeFile(join(auxiliary, 'Cargo.toml'), `[package]
name = "local-helper"
version = "0.1.0"
edition = "2021"
`);
    await writeFile(join(auxiliary, 'src', 'lib.rs'), 'pub const PRESENT: bool = true;');
    await writeFile(join(fixture, 'build.rs'), `
fn main() {
    let path = &chrovelleaf::library_paths()["chrovelleaf"];
    assert!(path.is_file());
    println!("cargo:rustc-env=BUILD_SLINT_ENTRY={}", path.display());
    let manifest = std::fs::read_to_string("Cargo.toml").unwrap();
    assert!(manifest.contains(r#"local-helper = { path = "support/../support" }"#));
}
`);
    await writeFile(join(fixture, 'src', 'main.rs'), `
fn main() {
    assert!(local_helper::PRESENT);
    let path = &chrovelleaf::library_paths()["chrovelleaf"];
    assert_eq!(path, std::path::Path::new(env!("BUILD_SLINT_ENTRY")));
    assert!(path.is_file());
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
