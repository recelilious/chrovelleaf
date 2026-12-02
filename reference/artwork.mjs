import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {arch, release} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadArtwork} from '../tools/generate-artwork.mjs';
import {captureMatrix, compareMatrix, makeSamples} from './artwork-comparison.mjs';
import {browserOptions, themes} from './profiles.mjs';

const fixtureDir = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(fixtureDir, '..');
const dependencies = resolve(process.env.ARTWORK_REFERENCE_DIR ?? fixtureDir);
const output = resolve(process.env.ARTWORK_OUTPUT_DIR ?? join(fixtureDir, 'artifacts', 'artwork'));
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 1 && args[0] === '--verify'), 'Usage: node reference/artwork.mjs [--verify]');
const verify = args.length === 1;
const captures = process.env.ARTWORK_NATIVE_CAPTURE_DIR;
const require = createRequire(join(dependencies, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const {PNG} = require('pngjs');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await readJson(join(fixtureDir, '..', 'research', 'upstreams.json'));
const locked = (await readJson(join(dependencies, 'package-lock.json'))).packages[`node_modules/${s2.name}`];
assert.deepEqual([locked.version, locked.resolved, locked.integrity], [s2.version, s2.tarball, s2.integrity]);
const upstream = join(dependencies, 'node_modules', s2.name);
const installed = await readJson(join(upstream, 'package.json'));
assert.deepEqual([installed.version, installed.gitHead], [s2.version, s2.commit]);
const artwork = await loadArtwork();

let executable;
if (verify && !captures) {
  if (process.env.ARTWORK_NATIVE_EXE) {
    executable = resolve(process.env.ARTWORK_NATIVE_EXE);
  } else {
    const manifest = join(root, 'examples', 'artwork', 'Cargo.toml');
    execFileSync('cargo', ['build', '--locked', '--manifest-path', manifest], {cwd: root, stdio: 'inherit'});
    const metadata = execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1', '--locked',
      '--manifest-path', manifest], {cwd: root, encoding: 'utf8'});
    executable = join(JSON.parse(metadata).target_directory, 'debug',
      `chrovelleaf-artwork${process.platform === 'win32' ? '.exe' : ''}`);
  }
}

const {outputFiles} = await build({
  absWorkingDir: fixtureDir,
  stdin: {contents: await readFile(join(fixtureDir, 'artwork-fixture.jsx'), 'utf8'),
    sourcefile: 'artwork-fixture.jsx', loader: 'jsx', resolveDir: dependencies},
  outfile: join(output, 'artwork-fixture.js'),
  bundle: true,
  write: false,
  format: 'esm',
  alias: {'artwork-s2': join(upstream, 'dist', 'private')},
  define: {'process.env.NODE_ENV': '"production"'},
  target: 'chrome141'
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://artwork.test';
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Spectrum 2 artwork</title>
  <link rel="stylesheet" href="/artwork-fixture.css"><link rel="icon" href="data:,">
  <style>:root { --s2-font-family-sans: Arial; font-family: Arial, sans-serif } body { margin: 12px }</style>
  <div id="app"></div><script type="module" src="/artwork-fixture.js"></script></html>`;
await mkdir(output, {recursive: true});

const browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
try {
  const observations = {};
  const comparison = {reference: {version: s2.version, commit: s2.commit, browser: browser.version(),
    platform: process.platform, arch: arch(), release: release(), dpr: browserOptions.deviceScaleFactor}, themes: {}};
  for (const theme of themes) {
    const context = await browser.newContext({...browserOptions, colorScheme: theme});
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === '/') {
        return route.fulfill({contentType: 'text/html', body: html});
      }
      if (url.origin === origin && files.has(url.pathname)) {
        const contentType = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
        return route.fulfill({contentType, body: files.get(url.pathname)});
      }
      errors.push(`Unexpected request ${url}`);
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.locator('[data-artwork="exact-dash-XL"] svg').waitFor({state: 'attached', timeout: 5000})
      .catch(error => { throw new AggregateError([error, ...errors.map(reason => new Error(reason))], 'Artwork fixture failed to render'); });
    const profile = await page.evaluate(() => ({
      locale: navigator.language,
      dpr: devicePixelRatio,
      fine: matchMedia('(pointer: fine) and (hover: hover)').matches,
      scale: getComputedStyle(document.documentElement).getPropertyValue('--s2-scale').trim()
    }));
    assert.deepEqual(profile, {locale: 'en-US', dpr: browserOptions.deviceScaleFactor, fine: true, scale: '1'});
    const cases = await page.locator('[data-artwork]').evaluateAll(elements => {
      const context = document.createElement('canvas').getContext('2d');
      const asHex = color => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data]
          .map(value => value.toString(16).padStart(2, '0')).join('');
      };
      return Object.fromEntries(elements.map(element => [element.dataset.artwork, [...element.querySelectorAll('svg')]
        .map(svg => {
          const {width, height} = svg.getBoundingClientRect();
          const paths = [...svg.querySelectorAll('path')];
          if (!paths.length) throw new Error(`No paths in ${element.dataset.artwork}`);
          const fills = [...new Set(paths.map(path => {
            const {fill, color} = getComputedStyle(path);
            return asHex(fill.toLowerCase() === 'currentcolor' ? color : fill);
          }))];
          if (fills.length !== 1) throw new Error(`Expected one fill in ${element.dataset.artwork}: ${fills}`);
          return {width, height, viewBox: svg.getAttribute('viewBox'), fill: fills[0],
            paths: paths.map(path => path.getAttribute('d'))};
        })]));
    });
    observations[theme] = cases;
    const matrix = makeSamples(cases, artwork, theme);
    const {input, browser: browserBytes, source: sourceBytes} = await captureMatrix(page, matrix, output, theme);
    if (verify) {
      const nativeFile = join(captures ? resolve(captures) : output, `${theme}.rgba`);
      if (executable) execFileSync(executable, ['--capture', input, nativeFile], {stdio: 'inherit'});
      const stats = await compareMatrix(PNG, browserBytes, sourceBytes, nativeFile, matrix, output, theme,
        browserOptions.deviceScaleFactor);
      const values = Object.values(stats).map(entry => entry.rendered);
      comparison.themes[theme] = {controlsAndTiers: matrix.controlsAndTiers, samples: values.length,
        minCoverageOverlap: Math.min(...values.map(value => value.coverageOverlap)),
        minSourceCoverageOverlap: Math.min(...Object.values(stats).map(({original}) => original.coverageOverlap)),
        maxBoundsDifference: Math.max(...values.map(value => value.boundsDifference)),
        maxCoreError: Math.max(...values.map(value => value.coreError)), stats};
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  await writeFile(join(output, 'browser.json'), JSON.stringify(observations, null, 2) + '\n');
  if (verify) {
    await writeFile(join(output, 'comparison.json'), JSON.stringify(comparison, null, 2) + '\n');
    for (const [theme, report] of Object.entries(comparison.themes)) {
      const {samples, minCoverageOverlap, maxBoundsDifference, maxCoreError} = report;
      console.log(`${theme}: ${samples} samples, minimum overlap ${minCoverageOverlap}, ` +
        `maximum painted bounds delta ${maxBoundsDifference} px, maximum solid channel delta ${maxCoreError}.`);
    }
  }
  console.log(`Recorded Spectrum 2 glyphs in Chromium ${browser.version()} at ${browserOptions.deviceScaleFactor} DPR.`);
} finally {
  await browser.close();
}
