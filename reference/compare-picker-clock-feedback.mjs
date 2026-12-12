import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const profiles = ['en-GB', 'fr-FR'].flatMap(locale =>
  ['single', 'range'].flatMap(kind => ['native', 'aria'].map(mode => `${locale}.${kind}.${mode}`)));
const phases = ['opened', 'startEdited', 'startBlurred', 'startRepaired', 'repairBlurred', 'upperEdited',
  'upperBlurred', 'upperRepaired', 'upperRepairBlurred', 'retried', 'closed', 'reopened'];
const parts = ['Hour', 'Minute', 'Second'];
const start = '2024-02-28T09:30:20';
const end = '2024-02-29T17:45:40';
const badStart = '2024-02-28T09:30:19';
const badEnd = '2024-02-29T17:45:41';
const bounds = {
  'en-GB': ['Value must be 9:30:20 or later.', 'Value must be 17:45:40 or earlier.'],
  'fr-FR': ['La valeur doit être 9:30:20 ou ultérieure.', 'La valeur doit être 17:45:40 ou antérieure.'],
};
const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));
const fieldsFor = range => range ? ['Start time', 'End time'] : ['Time'];
const sameKeys = (object, keys, context) => assert.deepEqual(Object.keys(object).sort(), [...keys].sort(), context);

function readProvider(directory, platform) {
  if (platform !== 'uia') return readJSON(join(directory, 'atspi.json'));
  const phases = {'11': []};
  for (const row of readFileSync(join(directory, 'uia.tsv'), 'utf8').trimEnd().split(/\r?\n/)) {
    const [phase, name, role, focused, validity, description, target, visible, showing] = row.split('\t');
    assert.equal(row.split('\t').length, 9, row);
    assert.ok(['0', '1'].includes(focused) && ['0', '1'].includes(visible) && ['0', '1'].includes(showing), row);
    (phases[phase] ??= []).push({name, role: role === '50016' ? 'spin-button' : role,
      states: [...(focused === '1' ? ['focused'] : []), ...(validity === 'invalid' ? ['invalid-entry'] : [])],
      validity, description, relationship: target ? [target] : [], visibleText: visible === '1',
      showingText: showing === '1'});
  }
  return phases;
}

export function verifyClockFeedback(browser, readNative, readExternal, platform, mode) {
  assert.equal(browser.browser, '141.0.7390.37');
  assert.equal(browser.upstream?.commit, '064154814f6de5cd96968947b982431f8e6ff605');
  sameKeys(browser.traces, profiles, 'complete browser profile set');
  const results = [];
  for (const profile of profiles) {
    const [locale, kind, timing] = profile.split('.');
    const range = kind === 'range';
    const aria = timing === 'aria';
    const fields = fieldsFor(range);
    const trace = browser.traces[profile];
    sameKeys(trace, phases, profile);
    const provider = readExternal(profile);
    sameKeys(provider, phases.map((_, i) => String(i + 1)), `${profile} external phases`);
    const events = [];
    for (const [index, phase] of phases.entries()) {
      const step = index + 1;
      const location = `${profile}.${phase}`;
      const reference = trace[phase];
      const native = readNative(profile, step);
      const open = phase !== 'closed';
      const editingStart = [2, 4, 10].includes(step);
      const editingEnd = [6, 8].includes(step);
      const errorStartValue = [2, 3, 10, 11, 12].includes(step);
      const errorEndValue = [6, 7].includes(step);
      const value = range ? [errorStartValue ? badStart : start, errorEndValue ? badEnd : end]
        : errorStartValue ? badStart : errorEndValue ? badEnd : step >= 8 && step <= 9 ? end : start;
      if (editingStart || editingEnd) events.push(['value', value]);
      if ([1, 11, 12].includes(step)) events.push(['open', open]);
      assert.deepEqual(reference.value, value, `${location} browser controlled value`);
      assert.deepEqual(native.value, value, `${location} native controlled value`);
      assert.deepEqual(reference.events, events, `${location} browser callback payload and order`);
      assert.deepEqual(native.events, events, `${location} native callback payload and order`);
      assert.equal(native.open, open, `${location} native open`);
      const invalidAnchor = errorStartValue || errorEndValue;
      assert.equal(reference.anchorErrors.length, Number(invalidAnchor), `${location} browser anchor error`);
      assert.equal(Boolean(native.anchorDescription), invalidAnchor, `${location} native anchor error`);
      if (range && invalidAnchor) {
        assert.deepEqual(reference.anchorErrors, ['Host appointment error'], location);
        assert.equal(native.anchorDescription, 'Host appointment error', location);
      }
      if (!open) assert.equal(reference.focus, locale === 'en-GB' ? 'Calendar' : 'Calendrier', `${location} restored trigger`);
      const messages = fields.map(() => '');
      if ((aria && [2, 3, 10, 12].includes(step)) || (!aria && [3, 4].includes(step))) messages[0] = bounds[locale][0];
      if ((aria && [6, 7].includes(step)) || (!aria && [7, 8].includes(step))) messages[range ? 1 : 0] = bounds[locale][1];
      const owners = fields.map((_, i) => editingStart ? i === 0 : editingEnd && i === (range ? 1 : 0));
      const rows = provider[step];
      assert.equal(reference.clocks.length, open ? fields.length : 0, location);
      assert.equal(native.clocks.length, reference.clocks.length, location);
      assert.deepEqual(rows.map(row => row.name), open ? fields.flatMap(field => parts.map(part => `${field}, ${part}`)) : [], location);
      if (!open) {
        results.push({profile, phase, providerClockFocus: []});
        continue;
      }
      const labelsInBrowser = locale === 'en-GB' ? fields
        : range ? ['Heure de début', 'Heure de fin'] : ['Heure'];
      const partsInBrowser = locale === 'en-GB' ? ['hour', 'minute', 'second'] : ['heure', 'minute', 'seconde'];
      for (const [clock, group] of reference.clocks.entries()) {
        const message = messages[clock];
        assert.deepEqual(group.map(row => row.type), ['hour', 'minute', 'second'], location);
        const targetIds = new Set();
        const frame = native.clocks[clock];
        assert.equal(frame.name, `${fields[clock]}, Second`, location);
        assert.equal(frame.focusPixels > 15, owners[clock], `${location} painted focus`);
        assert.equal(frame.errorPixels > 15, Boolean(message), `${location} painted bound message`);
        for (const [segment, item] of group.entries()) {
          const check = `${location} ${fields[clock]}, ${parts[segment]}`;
          const active = owners[clock] && segment === 2;
          assert.equal(item.focused, active, check);
          assert.equal(item.role, 'spinbutton', check);
          assert.equal(item.invalid, Boolean(message), check);
          assert.deepEqual(item.errorMessage, [], check);
          const descriptions = item.describedBy.filter(target => target.visible && target.slot === 'errorMessage');
          assert.deepEqual(descriptions.map(target => target.text), message ? [message] : [], check);
          for (const {id} of descriptions) targetIds.add(id);
          const axName = `${partsInBrowser[segment]}, ${labelsInBrowser[clock]}`;
          const matches = reference.accessibility.filter(node => node.name === axName);
          assert.equal(matches.length, 1, `${check} Chromium accessibility name`);
          const [ax] = matches;
          assert.equal(Boolean(ax.focused), active, check);
          assert.equal(ax.invalid === 'true', Boolean(message), check);
          if (message) assert.ok(ax.description?.endsWith(message), `${check} Chromium description`);
          const row = rows[clock * 3 + segment];
          assert.equal(row.role, 'spin-button', check);
          assert.equal(row.description, message, `${check} native description`);
          assert.equal(row.visibleText, Boolean(message), `${check} native message node`);
          assert.equal(row.showingText, Boolean(message), `${check} native message visibility`);
          const typed = mode === 'extended' && Boolean(message);
          assert.equal(row.states.includes('invalid-entry'), typed, `${check} typed invalidity`);
          assert.deepEqual(row.relationship, typed ? [message] : [], `${check} provider described-by`);
          if (platform === 'uia') assert.equal(row.validity, typed ? 'invalid' : 'unsupported', check);
        }
        assert.equal(targetIds.size, Number(Boolean(message)), `${location} shared field error target`);
      }
      const observed = rows.filter(row => row.states.includes('focused')).map(row => row.name);
      if (observed.length) assert.deepEqual(observed,
        fields.filter((_, i) => owners[i]).map(field => `${field}, Second`), `${location} provider focus`);
      results.push({profile, phase, providerClockFocus: observed});
    }
  }
  return {platform, mode, passed: results.length, providerClockFocus: results.filter(row => row.providerClockFocus.length).length, results};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [browser, directory, platform, mode, output, ...extra] = process.argv.slice(2);
  assert.ok(browser && directory && ['uia', 'atspi'].includes(platform) && ['stock', 'extended'].includes(mode) && output && !extra.length,
    'Usage: node reference/compare-picker-clock-feedback.mjs BROWSER_JSON NATIVE_DIR uia|atspi stock|extended REPORT');
  const report = verifyClockFeedback(readJSON(browser),
    (profile, step) => readJSON(join(directory, profile, `phase-${step}.json`)),
    profile => readProvider(join(directory, profile), platform), platform, mode);
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(`${report.passed} phases passed (${report.providerClockFocus} with provider clock focus) for ${platform} ${mode}`);
}
