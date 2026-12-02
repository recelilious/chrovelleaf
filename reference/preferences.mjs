import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const path = file => fileURLToPath(new URL(file, import.meta.url));
const load = async file => JSON.parse(await readFile(path(file), 'utf8'));
const [mode, archive, ...extra] = process.argv.slice(2);
assert.ok(!extra.length && Boolean(archive) === (mode === '--archive'),
  'Pass a native executable, --capture-only, --packaged or --archive FILE.');
const {s2} = await load('../research/upstreams.json');
const {chromium: version, roles} = await load('../research/preferences-system-colors.json');
const installed = await load('node_modules/@react-spectrum/s2/package.json');
const locked = (await load('package-lock.json')).packages['node_modules/@react-spectrum/s2'];
assert.equal(installed.version, s2.version);
assert.equal(installed.gitHead, s2.commit);
assert.equal(locked.integrity, s2.integrity);

const {outputFiles} = await build({
  absWorkingDir: path('.'),
  entryPoints: ['preferences-fixture.jsx'],
  outdir: 'artifacts',
  bundle: true,
  write: false,
  define: {'process.env.NODE_ENV': '"production"'},
  target: 'chrome141'
});
const getFile = name => outputFiles.find(file => file.path.endsWith(`preferences-fixture.${name}`)).text;
const browser = await chromium.launch({
  headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']
});

const fixtures = [];
try {
  assert.equal(browser.version(), version);
  for (const [colorScheme, reducedMotion, forcedColors] of [
    ['light', 'no-preference', 'none'],
    ['dark', 'reduce', 'none'],
    ['light', 'no-preference', 'active'],
    ['dark', 'reduce', 'active']
  ]) {
    const page = await browser.newPage({
      colorScheme, reducedMotion, forcedColors, deviceScaleFactor: 1, locale: 'en-US',
      viewport: {width: 360, height: 180}
    });
    try {
      await page.setContent('<div id="app"></div>');
      await page.addStyleTag({content: getFile('css')});
      await page.addScriptTag({content: getFile('js')});
      await page.locator('#vertical').waitFor({state: 'attached'});
      const result = await page.evaluate(({names, colorScheme, reducedMotion, forcedColors}) => {
        const dividers = Object.fromEntries(['regular', 'white', 'black', 'vertical'].map(id =>
          [id, getComputedStyle(document.getElementById(id)).backgroundColor]));
        const button = getComputedStyle(document.getElementById('contrast-button'));
        const palette = Object.fromEntries(names.map(name => {
          const probe = document.createElement('span');
          probe.style.color = name;
          document.body.append(probe);
          const color = getComputedStyle(probe).color;
          probe.remove();
          return [name, color];
        }));
        const media = [
          `(prefers-color-scheme: ${colorScheme})`,
          `(prefers-reduced-motion: ${reducedMotion})`,
          `(forced-colors: ${forcedColors})`
        ].map(condition => matchMedia(condition).matches);
        return {dividers, button: {border: button.borderTopColor, face: button.backgroundColor}, palette, media};
      }, {names: roles.map(role => role.role), colorScheme, reducedMotion, forcedColors});
      assert.deepEqual(result.media, [true, true, true]);
      const rgb = color => {
        const match = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        assert.ok(match, color);
        return match.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
      };
      if (forcedColors === 'active') {
        for (const color of Object.values(result.dividers)) assert.equal(color, result.palette.ButtonBorder);
        assert.equal(result.button.border, result.palette.ButtonBorder);
        assert.equal(result.button.face, result.palette.ButtonFace);
        for (const [role, alias] of [
          ['ButtonBorder', 'ButtonText'], ['Field', 'Canvas'], ['FieldText', 'CanvasText'],
          ['VisitedText', 'LinkText'], ['ActiveText', 'LinkText'],
        ]) assert.equal(result.palette[role], result.palette[alias]);
        assert.equal(rgb(result.palette.Mark), 'ffff00');
        assert.equal(rgb(result.palette.MarkText), '000000');
        fixtures.push(roles.map(({role}) => rgb(result.palette[role])).join(','));
      } else {
        fixtures.push(rgb(result.dividers.regular));
      }
      console.log(JSON.stringify({colorScheme, reducedMotion, forcedColors, ...result}));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

if (mode !== '--capture-only') {
  const runPackaged = mode === '--archive' || mode === '--packaged';
  const launcher = runPackaged ? process.execPath : mode || 'cargo';
  const cargo = [
    'run', '--locked', '--manifest-path', path('../examples/consumer/Cargo.toml'), '--features',
    'native-preferences', '--example', 'native-preferences', '--'
  ];
  const packaged = [
    path('../tools/check-consumer-package.mjs'), '--run', '--fixture', 'consumer',
    '--features', 'native-preferences', '--example', 'native-preferences',
    ...(archive ? ['--archive', archive] : []), '--'
  ];
  const args = [...(runPackaged ? packaged : mode ? [] : cargo), '--compare', ...fixtures];
  const result = spawnSync(launcher, args, {
    env: {...process.env, SLINT_BACKEND: 'winit-software', SLINT_SCALE_FACTOR: '1'},
    stdio: 'inherit'
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Native preference comparison exited with ' + (result.status ?? result.signal));
}
