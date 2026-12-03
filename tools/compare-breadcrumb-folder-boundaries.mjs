import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referencePath, ...nativePaths] = process.argv.slice(2);
assert(referencePath && nativePaths.length, 'Provide folder-boundaries.json and at least one native report');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const reference = read(referencePath);
assert.deepEqual(reference.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);

const variants = ['L-ltr', 'L-rtl', 'M-ltr', 'M-rtl'];
const option = (focus, activated) => ({open: true, focus, activated});
const closed = (focus, activated) => ({open: false, focus, activated});
const shared = {
  down: ['k1', 'k4', 'k1'].map(key => option(key)),
  up: ['k4', 'k1', 'k4'].map(key => option(key)),
  heldDown: ['k4', 'k1', 'k2', 'k3'].map(key => option(key)),
  heldUp: ['k1', 'k4', 'k3', 'k2'].map(key => option(key)),
  endpoints: [...['k2', 'k3', 'k2', 'k3'].map(key => option(key)), closed(undefined, 'k3')],
  backTab: [option('k1'), option('k1'), closed(undefined, 'k1')],
  forwardTab: [option('k4'), option('k4'), closed(undefined, 'k4')],
  escaped: [option('k1'), option('k4'), closed('folder'), option('k4')],
  removed: [option('k1'), closed('body'), closed('body')],
};
const onlyEnabled = [option('k2'), option('k2'), option('k2')];
const afterRelease = [closed('folder', 'k2'), option('k2', 'k2')];

function verify(profiles, source) {
  const browser = source === 'browser';
  const heldEnter = browser ? closed(undefined, 'k2') : option('k2');
  const expected = {...shared, single: [...onlyEnabled, heldEnter, heldEnter, heldEnter, ...afterRelease]};
  assert.deepEqual(Object.keys(profiles).sort(), variants, `${source} profiles`);
  for (const [profile, traces] of Object.entries(profiles)) {
    assert.deepEqual(Object.keys(traces).sort(), Object.keys(expected).sort(), `${source} ${profile} scenarios`);
    for (const [name, states] of Object.entries(expected)) {
      const label = `${source} ${profile}/${name}`;
      assert.equal(traces[name].length, states.length, label);
      for (const [index, {open, focus, activated}] of states.entries()) {
        const actual = traces[name][index];
        const step = `${label} step ${index + 1}`;
        assert.equal(actual.open, open, `${step} open`);
        if (open || (browser && focus !== undefined)) {
          assert.equal(actual.focus, focus, `${step} focus`);
        }
        if (!browser) {
          if (!open) assert.equal(actual.focus, null, `${step} highlight cleared`);
          assert.deepEqual(actual.events, activated ? [activated] : [], `${step} callback count and key`);
        } else {
          assert.deepEqual(actual.events, activated
            ? [{kind: 'action', value: activated}, {kind: 'route', value: '#' + activated}] : [],
          `${step} action and route`);
        }
      }
    }
  }
}

verify(reference.profiles, 'browser');
for (const path of nativePaths) {
  const {platform, profiles} = read(path);
  verify(profiles, 'native');
  console.log(JSON.stringify({path, platform, chromium: reference.chromium,
    profiles: variants.length, scenariosPerProfile: Object.keys(shared).length + 1}));
}
