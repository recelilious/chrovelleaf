import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const locks = JSON.parse(await readFile('research/upstreams.json', 'utf8'));
for (const key of ['s2', 'tokens']) {
  const pin = locks[key];
  const dir = resolve('.project-local', key);
  await mkdir(dir, {recursive: true});
  const archive = resolve(dir, pin.tarball.split('/').pop());
  let bytes;
  try { bytes = await readFile(archive); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  if (!bytes) {
    const response = await fetch(pin.tarball);
    if (!response.ok) throw new Error(pin.name + ' HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  const actual = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  if (actual !== pin.integrity) throw new Error('Archive digest mismatch for ' + pin.name);
  await writeFile(archive, bytes, {flag: 'wx'}).catch(err => {
    if (err.code !== 'EEXIST') throw err;
  });
  if (!process.argv.includes('--archives-only')) {
    execFileSync('tar', ['-xf', archive, '-C', dir]);
  }
  console.log(pin.name, pin.version, 'verified');
}
