import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const [browser, trace, images] = process.argv.slice(2);
assert(browser && trace && images, 'Usage: node reference/test-disclosure-comparison-inputs.mjs BROWSER_DIR NATIVE_TSV NATIVE_PNG_DIR');
const compare = fileURLToPath(new URL('./compare-disclosure.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [compare, ...args], {encoding: 'utf8', timeout: 10000, windowsHide: true});
const baseline = run(browser, trace, images);
assert.equal(baseline.status, 0, baseline.stderr);
assert.equal(JSON.parse(baseline.stdout).rgbSamples, 42);

const temporary = mkdtempSync(join(tmpdir(), 'chrovelleaf-disclosure-inputs-'));
const alteredBrowser = join(temporary, 'browser');
const alteredTrace = join(temporary, 'trace.tsv');
const alteredImages = join(temporary, 'images');
const lines = readFileSync(trace, 'utf8').trimEnd().split(/\r?\n/).map(line => line.split('\t'));
const readBrowser = () => JSON.parse(readFileSync(join(browser, 'browser.json'), 'utf8'));
const writeBrowser = value => writeFileSync(join(alteredBrowser, 'browser.json'), JSON.stringify(value));
const writeTrace = rows => writeFileSync(alteredTrace, rows.map(row => row.join('\t')).join('\n') + '\n');

let rejected = 0;
function reject(message, ...args) {
  const result = run(...args);
  assert.notEqual(result.status, 0, `Unexpected success for ${message}`);
  assert.ok(result.stderr.includes(message), result.stderr);
  rejected++;
}

try {
  mkdirSync(alteredBrowser);
  for (const name of readdirSync(browser).filter(name => name.endsWith('.png'))) {
    copyFileSync(join(browser, name), join(alteredBrowser, name));
  }

  const noParts = readBrowser();
  for (const step of Object.values(noParts.light.trace)) delete step.parts;
  writeBrowser(noParts);
  writeTrace(lines.filter(([type]) => type !== 'parts'));
  reject('light native part checkpoint set', alteredBrowser, alteredTrace, images);
  reject('light initial missing part observations', alteredBrowser, trace, images);
  const legacy = run('--legacy-only', alteredBrowser, alteredTrace, images);
  assert.equal(legacy.status, 0, legacy.stderr);
  const legacyReport = JSON.parse(legacy.stdout);
  assert.equal(legacyReport.mode, '--legacy-only');
  assert.deepEqual(legacyReport.parts.light, {});

  const missingCheckpoint = readBrowser();
  delete missingCheckpoint.light.trace['accordion-disabled-pointer'];
  writeBrowser(missingCheckpoint);
  writeTrace(lines.filter(([type, theme, step]) => !(theme === 'light' && step === 'accordion-disabled-pointer' &&
    ['state', 'parts'].includes(type))));
  reject('light browser checkpoint set', alteredBrowser, alteredTrace, images);

  const missingBounds = new Set(['idle', 'hover', 'pressed', 'expanded', 'focus', 'grown']);
  writeTrace(lines.filter(([type, theme, step]) => !(type === 'bounds' && ['light', 'dark'].includes(theme) &&
    missingBounds.has(step))));
  reject('light native bounds checkpoint set', browser, alteredTrace, images);

  const missingStyles = readBrowser();
  delete missingStyles.dark.styles.focus;
  writeBrowser(missingStyles);
  reject('dark browser styles checkpoint set', alteredBrowser, trace, images);

  mkdirSync(alteredImages);
  for (const name of readdirSync(images).filter(name => name.endsWith('.png') && name !== 'dark-focus.png')) {
    copyFileSync(join(images, name), join(alteredImages, name));
  }
  reject('Missing required snapshot', browser, trace, alteredImages);
  reject('Usage:', browser, trace);

  writeTrace(lines.map(row => row[0] === 'state' && row[1] === 'light' && row[2] === 'accordion-disabled-pointer'
    ? row.map((value, i) => i === 6 ? '' : value) : row));
  reject('native keeps Row C focus after the disabled click', browser, alteredTrace, images);

  console.log(`Rejected ${rejected} incomplete or invalid inputs. The historical mode reports no scoped evidence.`);
} finally {
  rmSync(temporary, {recursive: true, force: true});
}
