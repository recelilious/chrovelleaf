import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {near, pixels} from './accordion-parts-evidence.mjs';
import {checkpoints, controls, motionSteps, profiles, validateProfile} from './disclosure-interruption.mjs';

const [evidence, nativeDirectory, controlArg, profileArg] = process.argv.slice(2);
assert.ok(evidence && nativeDirectory,
  'usage: node reference/compare-disclosure-interruption.mjs <browser-root> <native-root> [control profile]');
const targeted = controlArg !== undefined || profileArg !== undefined;
if (targeted) validateProfile(controlArg, profileArg);

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await readJson(new URL('../research/upstreams.json', import.meta.url));
const boundsKeys = ['header', 'title', 'accessory', 'panel', 'body'];
const bool = value => {
  assert.ok(value === 'true' || value === 'false', 'invalid native boolean');
  return value === 'true';
};
async function readNative(directory, names) {
  const text = await readFile(join(directory, 'trace.tsv'), 'utf8');
  const rows = text.trimEnd().split(/\r?\n/).map(line => line.split('\t'));
  assert.deepEqual(rows.map(([name]) => name), names, 'required native checkpoints');
  return Object.fromEntries(rows.map(([name, expanded, active, titleFocus, accessory, body, scale, ...bounds]) => {
    assert.equal(bounds.length, boundsKeys.length, name + ' native geometry fields');
    const geometry = bounds.map(value => value.split(',').map(part => part === '' ? NaN : Number(part)));
    return [name, {
      expanded: bool(expanded), active, titleFocus: bool(titleFocus),
      counts: [Number(accessory || NaN), Number(body || NaN)], scale: Number(scale || NaN),
      ...Object.fromEntries(boundsKeys.map((key, index) => [key, geometry[index]]))
    }];
  }));
}

async function compare(control, profile) {
  const referenceDir = join(evidence, control, profile);
  const nativeDir = join(nativeDirectory, control, profile);
  const names = checkpoints(profile);
  const reduced = profile === 'reduced-motion';
  const coarse = profile === 'coarse';
  const dark = profile === 'dark-rtl';
  const accessoryDisabled = profile === 'disabled-accessory';
  const browser = await readJson(join(referenceDir, 'trace.json'));
  const native = await readNative(nativeDir, names);
  assert.deepEqual(Object.keys(browser), names, 'required browser checkpoints');

  const meta = await readJson(join(referenceDir, 'profile.json'));
  const profileFlags = {coarse, dark, rtl: dark, reduced, accessoryDisabled};
  assert.deepEqual([meta.control, meta.profile, meta.s2, meta.commit], [control, profile, s2.version, s2.commit]);
  for (const [key, value] of Object.entries(profileFlags)) assert.equal(meta[key], value, 'reference ' + key);
  assert.match(meta.font, /^Arial\b/);
  assert.match(meta.chromium, /^\d+\.\d+\.\d+\.\d+$/);
  assert.deepEqual(meta.pointerEvents, Array.from({length: accessoryDisabled ? 5 : 4},
    () => ({type: coarse ? 'touch' : 'mouse', trusted: true})), 'reference pointer modality');
  const flags = (await readFile(join(nativeDir, 'profile.tsv'), 'utf8')).trimEnd().split('\t');
  assert.deepEqual(flags, [control, profile, ...Object.values(profileFlags).map(String), coarse ? 'slint-touch' : 'slint-pointer'],
    'native profile and input source');

  const browserFocus = {
    closed: 'before', 'title-focus': 'title', open: 'title',
    'accessory-pointer': accessoryDisabled ? 'none' : 'accessory',
    'body-focus': 'body', 'closing-focused': 'body', 'exposed-pointer': 'body', 'clipped-pointer': 'none',
    'disabled-accessory-closing': 'none', 'closing-tab': 'body', reversing: 'body',
    reopened: reduced ? 'after' : 'body', 'late-collapse': 'body', 'closed-focus': 'none', 'closed-tab': 'after',
    'reduced-close': 'none', 'reduced-focus-settled': 'none', 'reduced-clipped-pointer': 'none', 'pointer-closed': 'title'
  };
  const stableOpen = new Set(['open', 'accessory-pointer', 'body-focus', 'reopened']);
  const intermediate = new Set([...motionSteps, 'disabled-accessory-closing']);
  const focusColor = dark ? 0x4069fd : 0x4b75ff;
  const measurements = {};
  for (const [index, name] of names.entries()) {
    const label = control + '/' + profile + '/' + name;
    const motion = intermediate.has(name);
    const expanded = stableOpen.has(name) || name === 'reversing';
    const accessoryCount = !accessoryDisabled && index >= names.indexOf('accessory-pointer') ? 1 : 0;
    const bodyCount = !reduced && index >= names.indexOf('exposed-pointer') ? 1 : 0;
    const actual = native[name];
    const expected = browser[name];

    assert.equal(expected.bodyHidden, !expanded, label + ' browser aria-hidden');
    assert.equal(expected.hidden, !expanded && !motion, label + ' browser hidden attribute');
    // Chromium may leave the old activeElement until the next focus fixup.
    const allowedFocus = name === 'reduced-close' ? ['body', 'none'] : [browserFocus[name]];
    assert.ok(allowedFocus.includes(expected.active), label + ' browser focus');
    // Blank and disabled-target clicks preserve Slint focus. Slint also evicts focus
    // at the reduced-motion host update before Chromium performs its focus fixup.
    const nativeFocus = {
      'clipped-pointer': 'body', 'disabled-accessory-closing': 'body',
      ...(accessoryDisabled ? {'accessory-pointer': 'title'} : {})
    };
    assert.equal(actual.active, nativeFocus[name] ?? browserFocus[name], label + ' native focus');
    for (const [trace, directory, subject] of [[expected, referenceDir, 'browser'], [actual, nativeDir, 'native']]) {
      const scope = label + ' ' + subject;
      assert.equal(trace.expanded, expanded, scope + ' expanded');
      assert.equal(trace.titleFocus, name === 'title-focus', scope + ' focus indicator');
      assert.deepEqual(trace.counts, [accessoryCount, bodyCount], scope + ' completed activations');
      assert.ok(Number.isFinite(trace.scale) && trace.scale > 0, scope + ' scale');
      for (const key of boundsKeys) {
        assert.ok(Array.isArray(trace[key]) && trace[key].length === 4 && trace[key].every(Number.isFinite),
          scope + ' ' + key + ' bounds');
      }
      near(trace.title, [dark ? 68 : 24, 33, 276, coarse ? 40 : 32], 0.05, scope + ' title bounds');
      near(trace.accessory, [dark ? 24 : 304, coarse ? 43 : 39, 40, 20], 0.05, scope + ' accessory bounds');
      near(trace.header, [24, 33, 320, coarse ? 40 : 32], 0.05, scope + ' header bounds');
      near(trace.panel.slice(0, 3), [24, coarse ? 73 : 65, 320], 0.05, scope + ' panel origin');
      const panelHeight = trace.panel[3];
      if (motion) {
        assert.ok(panelHeight > 0 && panelHeight < 64, scope + ' intermediate panel height');
      } else {
        assert.equal(panelHeight, expanded ? 64 : 0, scope + ' settled panel height');
      }
      if (expanded || motion) {
        near(trace.body, [dark ? 279 : 33, coarse ? 81 : 73, 56, 40], 0.05, scope + ' body bounds');
      }

      const paint = await pixels(directory, name, trace, focusColor);
      assert.equal(paint.canvas, dark ? 0x111111 : 0xffffff, scope + ' canvas paint');
      near(paint.accessory, trace.accessory, 1, scope + ' accessory paint');
      if (name === 'title-focus') {
        assert.ok(paint.focus > 100, scope + ' painted title focus');
      } else {
        assert.equal(paint.focus, 0, scope + ' absent title focus paint');
      }
      const visibleHeight = Math.min(40, Math.max(0, panelHeight - 8));
      if (visibleHeight > 0) {
        near(paint.body, [...trace.body.slice(0, 3), visibleHeight], 1.5, scope + ' clipped body paint');
      } else {
        assert.equal(paint.body, null, scope + ' no body paint');
      }
    }
    measurements[name] = [expected.panel[3], actual.panel[3]];
  }
  if (reduced) {
    for (const name of names) assert.equal(browser[name].duration, 0, name + ' reference motion disabled');
  } else {
    for (const [trace, subject] of [[browser, 'browser'], [native, 'native']]) {
      const height = name => trace[name].panel[3];
      assert.ok(height('closing-focused') > 13 && height('clipped-pointer') < 46,
        subject + ' input probes start within and beyond the current clip');
      assert.ok(height('reversing') > height('closing-tab'), subject + ' reversal increases the visible height');
      assert.ok(height('late-collapse') <= 8, subject + ' padding-only clip keeps focus until zero');
    }
    assert.equal(browser['closing-focused'].duration, 150);
    assert.ok(browser.reversing.duration > 33 && browser.reversing.duration < 150, 'shortened browser reversal');
  }
  return {
    control, profile, checkpoints: names.length, chromium: meta.chromium,
    scale: [browser.open.scale, native.open.scale], panelHeight: measurements,
    ...(reduced ? {} : {referenceReversalMs: browser.reversing.duration})
  };
}

const results = [];
for (const control of targeted ? [controlArg] : controls) {
  for (const profile of targeted ? [profileArg] : profiles) {
    results.push(await compare(control, profile));
  }
}
console.log(JSON.stringify(results, null, 2));
