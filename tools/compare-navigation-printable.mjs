import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referencePath, ...args] = process.argv.slice(2);
const noCollation = args.includes('--no-collation');
const nativePaths = args.filter(value => value !== '--no-collation');
assert(referencePath && nativePaths.length, 'Provide browser.json and at least one native.json');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const reference = read(referencePath);
assert.deepEqual(reference.s2, read(new URL('../research/upstreams.json', import.meta.url)).s2);

const profiles = ['side-link/Tab', 'side-link/pointer', 'side-row/Tab', 'tag/Tab', 'tag/pointer',
  'tag-link/Tab', 'tag-removable/Tab'];
const browserOnly = ['side-child/child', 'tag-removable/child'];
const cases = ['printable', 'arrow', 'disabled', 'disabled-printable'];
const localized = ['side-row', 'side-link', 'tag'].flatMap(kind =>
  ['en-US', 'sv-SE', 'de-DE'].map(locale => `${kind}/Tab/locale-${locale}`));
const ids = profiles => [...profiles.flatMap(profile => cases.map(name => `${profile}/${name}`)), ...localized].sort();
const observedLetter = key => ['a', 'q', 'e'].includes(key);
assert.deepEqual(Object.keys(reference.cases).sort(), ids([...profiles, ...browserOnly]), 'browser scenario ids');

function compareBrowser(id, {before, after}) {
  const [kind, entry, name] = id.split('/');
  const side = kind.startsWith('side');
  const rowSearch = kind === 'side-row';
  const link = side || kind === 'tag-link';
  const child = entry === 'child';
  const locale = name.startsWith('locale-') ? name.slice(7) : '';
  const typed = name.endsWith('printable') || !!locale;
  const skipped = name.startsWith('disabled');
  const arrow = side ? 'ArrowDown' : 'ArrowRight';
  const initialSelection = entry === 'pointer' && !link ? ['a'] : [];
  const initialEvents = entry === 'pointer' ? link ? [['route', '#a']] : [['selected', ['a']]] : [];
  const initialRoute = entry === 'pointer' && side ? 'a' : null;
  const initialNode = child ? 'BUTTON' : kind === 'side-link' ? 'A' : 'row';
  assert.deepEqual(before, {focus: 'a', node: initialNode, current: initialRoute, visible: ['a', 'accent', 'plain'],
    selected: initialSelection, events: initialEvents, hostKeys: []}, id);
  const steps = name === 'printable' ? ['q', 'e', 'Enter'] : [locale ? 'a' : typed ? 'e' : arrow, 'Enter'];
  assert.deepEqual(after.map(frame => frame.key), steps, id);
  const stays = typed ? !rowSearch : kind === 'tag-removable' && child;
  const chosen = stays ? 'a' : skipped || (locale && locale !== 'en-US') ? 'plain' : 'accent';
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
    assert.deepEqual(frame.hostKeys.filter(([key]) => observedLetter(key)), hostKeys.map(key => [key, false]), id);
  }
}

for (const [id, scenario] of Object.entries(reference.cases)) compareBrowser(id, scenario);

const comparable = ({node, visible, hostKeys, ...frame}) => ({
  ...frame, visible: visible.length, hostKeys: hostKeys.map(([key]) => key).filter(observedLetter),
});
const nativeIds = ids(profiles);
for (const path of nativePaths) {
  const native = read(path);
  assert.deepEqual(Object.keys(native.cases).sort(), nativeIds, 'native scenario ids');
  for (const id of nativeIds) {
    const expected = structuredClone(reference.cases[id]);
    if (noCollation && ['side-row/Tab/printable', 'side-row/Tab/locale-en-US'].includes(id)) {
      for (const frame of expected.after) {
        if (frame.focus === 'accent') frame.focus = 'plain';
        if (frame.current === 'accent') frame.current = 'plain';
        if (frame.key === 'Enter') frame.events = [['route', '#plain']];
      }
    }
    assert.deepEqual(native.cases[id], {before: comparable(expected.before), after: expected.after.map(comparable)}, id);
  }
  assert.deepEqual(native.legacyCallbacks, {defaultSwedish: 2, legacy: noCollation ? 2 : 1,
    overrides: [{scoped: 1, direct: 1}, {scoped: 1, direct: 1}]}, 'legacy callback registration orders');
  console.log(JSON.stringify({platform: native.platform, path, compared: nativeIds.length,
    localeCases: localized.length, browserOnly: browserOnly.length * cases.length, collation: !noCollation}));
}
