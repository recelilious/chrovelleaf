import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createReadStream, createWriteStream, existsSync} from 'node:fs';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {finished} from 'node:stream/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {switchScheduleTsv, validateSwitchSchedule} from './selection-live-schedule.mjs';

const [protocol, reference, destination, consumer, capture] = process.argv.slice(2);
assert(process.platform === 'win32' && ['wayland', 'x11'].includes(protocol) &&
  reference && destination && consumer && capture,
  'Usage on Windows: node reference/selection-live-wslg.mjs wayland|x11 REFERENCE OUTPUT CONSUMER DXGI_CAPTURE_EXE');
const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(destination);
const native = join(output, 'native');
const launched = join(output, 'launch');
await mkdir(output);
await mkdir(native);
for (const name of ['browser.json', 'browser-frames.json', 'press-oracle.tsv', 'schedule.json']) {
  await copyFile(join(reference, name), join(output, name));
}
const schedule = JSON.parse(await readFile(join(output, 'schedule.json'), 'utf8'));
validateSwitchSchedule(schedule);
await writeFile(join(native, 'schedule.tsv'), switchScheduleTsv(schedule.steps));

function mountPath(path) {
  const absolute = resolve(path).replaceAll('\\', '/');
  const matched = /^([a-z]):(\/.*)$/i.exec(absolute);
  assert(matched, 'Use a path on a mounted Windows drive');
  return '/mnt/' + matched[1].toLowerCase() + matched[2];
}

const quote = value => "'" + value.replaceAll("'", "'\"'\"'") + "'";
const guestCommand = [
  ': > ' + quote(mountPath(launched)),
  'SLINT_SCALE_FACTOR=1 python3 -B tools/linux/smoke.py --logs ' +
  quote(mountPath(join(output, 'smoke'))) + ' --require-exit --timeout 65 ' + protocol +
  ' -- ' + quote(mountPath(consumer)) + ' --live-switch ' + quote(mountPath(native)),
].join(' && ');

const guest = spawn('pwsh.exe', ['-NoProfile', '-File', join(root, 'tools/with-linux.ps1'),
  '-Worktree', root, '-Desktop', '-Command', guestCommand], {windowsHide: true});
const guestOut = createWriteStream(join(output, 'guest.stdout.log'));
const guestErr = createWriteStream(join(output, 'guest.stderr.log'));
guest.stdout.pipe(guestOut);
guest.stderr.pipe(guestErr);
const guestExit = once(guest, 'close').then(async ([code]) => {
  await Promise.all([finished(guestOut), finished(guestErr)]);
  return code;
});

// The launch marker is written in Fedora after both project locks are acquired.
// Do not start the observer's short HWND discovery timeout while queued.
while (!existsSync(launched)) {
  if (guest.exitCode !== null || guest.signalCode !== null) {
    const code = await guestExit;
    if (code === 75) process.exit(75);
    throw new Error(`Fedora queue exited before launch (status ${code})`);
  }
  await wait(100);
}
const observer = spawn(resolve(capture), ['switch-crops', native, '--wslg'], {windowsHide: true});
const crops = createWriteStream(join(native, 'native.json'));
const observerErr = createWriteStream(join(output, 'dxgi.stderr.log'));
observer.stdout.pipe(crops);
observer.stderr.pipe(observerErr);
const dxgiCode = once(observer, 'close').then(async ([code]) => {
  await Promise.all([finished(crops), finished(observerErr)]);
  return code;
});
const [guestCode, captureCode] = await Promise.all([guestExit, dxgiCode]);
if (guestCode === 75) process.exit(75);
assert(guestCode === 0 && captureCode === 0,
  `WSLg ${protocol} failed (guest ${guestCode}, host capture ${captureCode}). See the retained logs in ${output}.`);
const receipt = JSON.parse(await readFile(join(output, 'smoke', protocol + '.receipt.json'), 'utf8'));
assert.equal(receipt.completion.verified_exit_code, 0);
assert.equal(receipt.protocol, protocol);
const hash = createHash('sha256');
for await (const chunk of createReadStream(consumer)) hash.update(chunk);
assert.equal(receipt.executable.sha256, hash.digest('hex'));
console.log(`Captured WSLg ${protocol} and verified the loaded executable. Compare ${output}`);
