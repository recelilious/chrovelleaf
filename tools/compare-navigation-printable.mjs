import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referencePath, ...nativePaths] = process.argv.slice(2);
assert(referencePath && nativePaths.length, 'Provide browser.json and at least one native.json');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const reference = read(referencePath);
assert.deepEqual(reference.s2, read(new URL('../research/upstreams.json', import.meta.url)).s2);

const profiles = ['side-link/Tab', 'side-link/pointer', 'side-row/Tab', 'tag/Tab', 'tag/pointer',
  'tag-link/Tab', 'tag-removable/Tab'];
const browserOnly = ['side-child/child', 'tag-removable/child'];
const cases = ['printable', 'arrow', 'disabled', 'disabled-printable'];
const ids = profiles => profiles.flatMap(profile => cases.map(name => `${profile}/${name}`)).sort();
assert.deepEqual(Object.keys(reference.cases).sort(), ids([...profiles, ...browserOnly]), 'browser scenario ids');

function compareBrowser(id, {before, after}) {
  const [kind, entry, name] = id.split('/');
  const side = kind.startsWith('side');
  const rowSearch = kind === 'side-row';
  const link = side || kind === 'tag-link';
  const child = entry === 'child';
  const typed = name.endsWith('printable');
  const skipped = name.startsWith('disabled');
  const arrow = side ? 'ArrowDown' : 'ArrowRight';
  const initialSelection = entry === 'pointer' && !link ? ['a'] : [];
  const initialEvents = entry === 'pointer' ? link ? [['route', '#a']] : [['selected', ['a']]] : [];
  const initialRoute = entry === 'pointer' && side ? 'a' : null;
  const initialNode = child ? 'BUTTON' : kind === 'side-link' ? 'A' : 'row';
  assert.deepEqual(before, {focus: 'a', node: initialNode, current: initialRoute, visible: ['a', 'accent', 'plain'],
    selected: initialSelection, events: initialEvents, hostKeys: []}, id);
  const steps = name === 'printable' ? ['q', 'e', 'Enter'] : [typed ? 'e' : arrow, 'Enter'];
  assert.deepEqual(after.map(frame => frame.key), steps, id);
  const stays = typed ? !rowSearch : kind === 'tag-removable' && child;
  const chosen = stays ? 'a' : skipped ? 'plain' : 'accent';
  const retainedChild = child && chosen === 'a';
  const selection = link || child ? initialSelection : chosen === initialSelection[0] ? [] : [chosen];
  const activated = retainedChild ? (kind === 'tag-removable' ? [['remove', ['a']]] : [])
    : link ? [['route', '#' + chosen]] : [['selected', selection]];
  const hostKeys = [];
  for (const frame of after) {
    const commit = frame.key === 'Enter';
    const focus = frame.key === 'q' ? 'a' : chosen;
    if ((frame.key === 'q' && rowSearch) || (typed && !side && !child && !commit)) hostKeys.push(frame.key);
    assert.equal(frame.focus, focus, id);
    assert.equal(frame.node, focus === 'a' ? initialNode : side ? 'A' : 'row', id);
    assert.deepEqual(frame.visible, ['a', 'accent', 'plain'], id);
    assert.deepEqual(frame.current, commit && side && !retainedChild ? chosen : initialRoute, id);
    assert.deepEqual(frame.selected, commit ? selection : initialSelection, id);
    assert.deepEqual(frame.events, commit ? activated : [], id);
    assert.deepEqual(frame.hostKeys.filter(([key]) => key === 'q' || key === 'e'), hostKeys.map(key => [key, false]), id);
  }
}

for (const [id, scenario] of Object.entries(reference.cases)) compareBrowser(id, scenario);

const comparable = ({node, visible, hostKeys, ...frame}) => ({
  ...frame, visible: visible.length, hostKeys: hostKeys.map(([key]) => key).filter(key => key === 'q' || key === 'e'),
});
const nativeIds = ids(profiles);
for (const path of nativePaths) {
  const native = read(path);
  assert.deepEqual(Object.keys(native.cases).sort(), nativeIds, 'native scenario ids');
  for (const id of nativeIds) {
    const expected = reference.cases[id];
    assert.deepEqual(native.cases[id], {before: comparable(expected.before), after: expected.after.map(comparable)}, id);
  }
  console.log(JSON.stringify({platform: native.platform, path, compared: nativeIds.length, browserOnly: browserOnly.length * cases.length}));
}
