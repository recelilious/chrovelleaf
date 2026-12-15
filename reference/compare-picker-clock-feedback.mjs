import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const profiles = ['en-GB', 'fr-FR'].flatMap(locale =>
  ['single', 'range'].flatMap(kind => ['native', 'aria', 'form-native'].map(mode => `${locale}.${kind}.${mode}`)));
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
const fieldsFor = (locale, range) => locale === 'fr-FR' ? (range ? ['Heure de début', 'Heure de fin'] : ['Heure'])
  : range ? ['Start time', 'End time'] : ['Time'];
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
    const fields = fieldsFor(locale, range);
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
      const partsInBrowser = locale === 'en-GB' ? ['hour', 'minute', 'second'] : ['heure', 'minute', 'seconde'];
      for (const [clock, group] of reference.clocks.entries()) {
        const message = messages[clock];
        assert.deepEqual(group.map(row => row.type), ['hour', 'minute', 'second'], location);
        const targetIds = new Set();
        const frame = native.clocks[clock];
        assert.equal(frame.name, `${fields[clock]}, Second`, location);
        const stripVisible = reference.geometry[clock].strip.width > 0;
        assert.equal(frame.focusPixels > 15, owners[clock] && stripVisible, `${location} painted focus`);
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
          const axName = `${partsInBrowser[segment]}, ${fields[clock]}`;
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
          if (platform === 'uia') {
            const validity = mode === 'stock' ? 'unsupported' : typed ? 'invalid' : 'valid';
            assert.equal(row.validity, validity, check);
          }
        }
        assert.equal(targetIds.size, Number(Boolean(message)), `${location} shared field error target`);
      }
      const observed = rows.filter(row => row.states.includes('focused')).map(row => row.name);
      assert.deepEqual(observed,
        fields.filter((_, i) => owners[i]).map(field => `${field}, Second`), `${location} provider focus`);
      results.push({profile, phase, providerClockFocus: observed});
    }
  }
  return {platform, mode, passed: results.length, providerClockFocus: results.filter(row => row.providerClockFocus.length).length, results};
}

function verifyRejectedClockFeedback(browser, readNative, readExternal, platform, mode) {
  const altered = structuredClone(browser);
  delete altered.traces['fr-FR.single.native'].upperBlurred;
  assert.throws(() => verifyClockFeedback(altered, readNative, readExternal, platform, mode),
    /fr-FR\.single\.native/);
  for (const [step, message, matching] of [
    [2, bounds['en-GB'][0], /startEdited.*native description/],
    [5, bounds['en-GB'][0], /repairBlurred.*native description/],
  ]) {
    const changedProvider = profile => {
      const rows = readExternal(profile);
      if (profile === 'en-GB.range.native') rows[step][2].description = message;
      return rows;
    };
    assert.throws(() => verifyClockFeedback(browser, readNative, changedProvider, platform, mode), matching);
  }
  if (mode === 'extended') {
    const wrongTarget = profile => {
      const rows = readExternal(profile);
      if (profile === 'fr-FR.range.aria') rows[6][5].relationship = [bounds['fr-FR'][0]];
      return rows;
    };
    assert.throws(() => verifyClockFeedback(browser, readNative, wrongTarget, platform, mode),
      /upperEdited.*provider described-by/);
  }
}

function verifyClockTypography(browser, readNative) {
  assert.equal(browser.browser, '141.0.7390.37');
  assert.equal(browser.upstream.commit, '064154814f6de5cd96968947b982431f8e6ff605');
  sameKeys(browser.traces, profiles, 'complete browser typography profiles');
  const results = [];
  let clipped = 0;
  const near = (observed, expected, tolerance, context) =>
    assert.ok(Math.abs(observed - expected) <= tolerance, `${context}: measured ${observed}, expected ${expected}`);
  const advances = bands => bands.slice(1).map(([top], i) => top - bands[i][0]);
  for (const profile of profiles) {
    const [, kind, mode] = profile.split('.');
    const compact = mode !== 'native';
    const trace = browser.traces[profile];
    sameKeys(trace, phases, profile);
    for (const [i, phase] of phases.entries()) {
      const step = i + 1;
      const label = `${profile}.${phase}`;
      const reference = trace[phase];
      const native = readNative(profile, step);
      const expectedClocks = step === 11 ? 0 : kind === 'range' ? 2 : 1;
      assert.equal(reference.layout.length, expectedClocks, label);
      assert.equal(reference.geometry.length, expectedClocks, label);
      assert.equal(native.clocks.length, expectedClocks, label);
      for (const [index, mounted] of reference.layout.entries()) {
        const context = `${label} clock ${index + 1}`;
        const frame = native.clocks[index];
        const expected = reference.geometry[index];
        const actual = frame.geometry;
        const invalidClock = (mode === 'aria' ? [2, 3, 10, 12] : [3, 4]).includes(step) ? 0
          : (mode === 'aria' ? [6, 7] : [7, 8]).includes(step) ? expectedClocks - 1 : -1;
        assert.equal(Boolean(mounted), index === invalidClock, context);
        assert.equal(expected.field.width, compact ? 32 : kind === 'range' ? 128 : 208, `${context} mounted field width`);
        near(actual.field.width, expected.field.width, 0.5, `${context} field width`);
        near(actual.field.height, expected.field.height, 0.5, `${context} field height`);
        near(actual.box.y - actual.field.y, expected.box.y - expected.field.y, 0.5, `${context} label and gap`);
        near(actual.box.width, expected.box.width, 0.5, `${context} input width`);
        near(actual.strip.width, expected.strip.width, 0.5, `${context} segment strip width`);
        near(actual.strip.x - actual.box.x, expected.strip.x - expected.box.x, 0.5, `${context} segment strip inset`);
        if (index === 1) {
          near(actual.field.x - native.clocks[0].geometry.field.x,
            expected.field.x - reference.geometry[0].field.x, 0.5, `${context} range allocation`);
        }
        assert.equal(actual.scrollX > 0, expected.scrollX > 0, `${context} retained horizontal scroll`);
        if (compact && [3, 5, 7, 9].includes(step)) {
          const previous = readNative(profile, step - 1).clocks[index]?.geometry;
          if (previous) assert.equal(actual.scrollX, previous.scrollX, `${context} stable scroll during blur`);
        }
        if (compact && reference.clocks[index][2].focused && expected.strip.width > 0) {
          const intersection = Math.min(actual.second.x + actual.second.width, actual.strip.x + actual.strip.width) -
            Math.max(actual.second.x, actual.strip.x);
          assert.ok(intersection > 0 && intersection <= actual.strip.width, `${context} focused strip intersection`);
        }
        if (!mounted) {
          assert.equal(frame.layout, null, context);
          assert.equal(frame.errorPixels, 0, context);
          continue;
        }
        assert.deepEqual([mounted.fontSize, mounted.fontWeight, mounted.lineHeight, mounted.padding], [14, 400, 18, 7], context);
        const help = frame.layout;
        assert.ok(help, context);
        near(help.width, mounted.text.width, 0.5, `${context} help width`);
        near(help.height, mounted.text.height, 0.5, `${context} help block height`);
        near(help.textOffset, mounted.textOffset, 0.5, `${context} text offset`);
        near(help.visibleHeight, mounted.visibleHeight, 3, `${context} help inside the popup viewport`);
        assert.equal(help.height / mounted.lineHeight, mounted.lines.length, `${context} allocated line count`);
        assert.equal(help.ink.length, mounted.ink.length, `${context} visible rendered line count`);
        if (mounted.visibleHeight < mounted.text.height - 3) clipped++;
        assert.ok(mounted.ink.length > 0, `${context} mounted screenshot has painted help`);
        for (const [line, [top, bottom, left, right]] of mounted.ink.entries()) {
          const [aTop, aBottom, aLeft, aRight] = help.ink[line];
          near(aTop, top, 2, `${context} line ${line + 1} top`);
          near(aBottom - aTop, bottom - top, 2, `${context} line ${line + 1} ink height`);
          near(aLeft, left, 2, `${context} line ${line + 1} left edge`);
          near(aRight, right, 5, `${context} line ${line + 1} right edge`);
        }
        const browserAdvances = advances(mounted.ink);
        const nativeAdvances = advances(help.ink);
        browserAdvances.forEach((advance, i) => near(nativeAdvances[i], advance, 3, `${context} line advance ${i + 1}`));
        results.push({profile, phase, clock: index + 1, allocatedLines: mounted.lines.length, visibleLines: mounted.ink.length,
          browserWidth: mounted.text.width, nativeWidth: help.width, browserHeight: mounted.text.height, nativeHeight: help.height,
          browserVisibleHeight: mounted.visibleHeight, nativeVisibleHeight: help.visibleHeight, browserAdvances, nativeAdvances});
      }
    }
  }
  assert.ok(clipped > 0, 'the exercised compact range must clip part of its wrapped help at the popup edge');
  return {passed: profiles.length * phases.length, painted: results.length, clipped, results};
}

function verifyRejectedClockTypography(browser, readNative) {
  const wrongMode = structuredClone(browser);
  wrongMode.traces['fr-FR.range.aria'] = structuredClone(wrongMode.traces['fr-FR.range.native']);
  assert.throws(() => verifyClockTypography(wrongMode, readNative), /fr-FR\.range\.aria\.opened.*mounted field width/);
}

function verifyCoarseReopen(browser, readNative, readExternal, readFocus) {
  assert.equal(browser.browser, '141.0.7390.37');
  assert.equal(browser.upstream.commit, '064154814f6de5cd96968947b982431f8e6ff605');
  const cases = ['fr-FR.range.aria', 'fr-FR.range.form-native'];
  sameKeys(browser.traces, cases, 'coarse mounted range profiles');
  const results = [];
  for (const profile of cases) {
    const trace = browser.traces[profile];
    const rows = readExternal(profile);
    const focus = readFocus(profile);
    sameKeys(trace, phases, profile);
    sameKeys(rows, phases.map((_, i) => String(i + 1)), `${profile} external phases`);
    for (const [i, phase] of phases.entries()) {
      const step = i + 1;
      const expected = trace[phase];
      const actual = readNative(profile, step);
      const context = `${profile}.${phase}`;
      assert.deepEqual(actual.value, expected.value, `${context} value`);
      assert.deepEqual(actual.events, expected.events, `${context} callbacks`);
      assert.equal(actual.open, step !== 11, context);
      assert.equal(actual.clocks.length, step === 11 ? 0 : 2, context);
      assert.deepEqual(rows[step].map(row => row.name),
        step === 11 ? [] : fieldsFor('fr-FR', true).flatMap(label => parts.map(part => `${label}, ${part}`)), context);
      if (step === 11) {
        assert.equal(expected.focus, 'Calendrier', context);
        assert.ok(focus[11].includes('Calendar'), `${context} focus restored to the trigger`);
      }
      if (step === 12) assert.ok(focus[12].includes('février 2024'), `${context} focus entered the reopened calendar`);
      if (![1, 12].includes(step)) continue;
      for (const [index, clock] of actual.clocks.entries()) {
        const {box, panel, strip, scrollX} = clock.geometry;
        const mounted = expected.geometry[index];
        assert.deepEqual([box.width, box.height], [40, 40], context);
        assert.deepEqual([mounted.box.width, mounted.box.height], [40, 40], context);
        assert.equal(scrollX, 0, `${context} initial strip position`);
        assert.equal(strip.width, mounted.strip.width, `${context} initial visible strip`);
        assert.ok(Math.abs(box.y - mounted.box.y) <= 1, `${context} box y: ${box.y}, browser ${mounted.box.y}`);
        const visible = Math.min(box.height, panel.y + panel.height - box.y);
        const mountedVisible = Math.min(mounted.box.height, mounted.panel.y + mounted.panel.height - mounted.box.y);
        assert.ok(visible > 0 && Math.abs(visible - mountedVisible) <= 1, `${context} viewport intersection`);
        if (step === 12) assert.ok(visible < box.height, `${context} genuinely constrained viewport`);
        results.push({profile, phase, clock: index + 1, boxY: box.y, mountedBoxY: mounted.box.y, visible, mountedVisible});
      }
    }
  }
  return {passed: cases.length * phases.length, checkedBoxes: results.length, results};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--coarse-reopen') {
    const [browserPath, nativePath, platform, reportPath, ...extra] = process.argv.slice(3);
    assert.ok(browserPath && nativePath && ['uia', 'atspi'].includes(platform) && reportPath && !extra.length,
      'Usage: node reference/compare-picker-clock-feedback.mjs --coarse-reopen BROWSER_JSON NATIVE_DIR uia|atspi REPORT');
    const focus = platform === 'uia' ? profile => Object.fromEntries(
      readFileSync(join(nativePath, profile, 'focus.tsv'), 'utf8').trimEnd().split(/\r?\n/).map(row => {
        const [step, foreground, name] = row.split('\t');
        assert.equal(foreground, '1', `${profile} phase ${step} focus must come from the fixture window`);
        return [step, [name]];
      })) : profile => readJSON(join(nativePath, profile, 'focus.json'));
    const report = verifyCoarseReopen(readJSON(browserPath),
      (profile, step) => readJSON(join(nativePath, profile, `phase-${step}.json`)),
      profile => readProvider(join(nativePath, profile), platform), focus);
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log(`${report.passed} coarse keyboard and provider phases passed (${report.checkedBoxes} measured at open and reopen)`);
    process.exit(0);
  }
  if (process.argv[2] === '--typography') {
    const [browserPath, nativePath, reportPath, ...extra] = process.argv.slice(3);
    assert.ok(browserPath && nativePath && reportPath && !extra.length,
      'Usage: node reference/compare-picker-clock-feedback.mjs --typography BROWSER_JSON NATIVE_DIR REPORT');
    const browser = readJSON(browserPath);
    const readNative = (profile, step) => readJSON(join(nativePath, profile, `phase-${step}.json`));
    const report = verifyClockTypography(browser, readNative);
    verifyRejectedClockTypography(browser, readNative);
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log(`${report.passed} error typography and repair phases passed (${report.painted} painted)`);
    process.exit(0);
  }
  if (process.argv[2] === '--format') {
    const [browserPath, nativePath, reportPath, ...extra] = process.argv.slice(3);
    assert.ok(browserPath && nativePath && reportPath && !extra.length,
      'Usage: node reference/compare-picker-clock-feedback.mjs --format BROWSER_JSON NATIVE_FORMAT_JSON REPORT');
    const browser = readJSON(browserPath);
    const native = readJSON(nativePath);
    assert.equal(browser.browser, '141.0.7390.37');
    assert.equal(browser.upstream.commit, '064154814f6de5cd96968947b982431f8e6ff605');
    assert.equal(Object.keys(browser.formatHoldouts).length, 36);
    sameKeys(native.cases, Object.keys(browser.formatHoldouts), 'complete locale and zone holdout set');
    const results = Object.entries(browser.formatHoldouts).map(([key, reference]) => {
      const actual = native.cases[key];
      for (const name of ['initial', 'invalid', 'repaired', 'message']) {
        assert.equal(actual[name], reference[name], `${key} ${name}`);
      }
      return {key, ...actual};
    });
    assert.equal(native['hidden-zone'], 'Value must be 9:30:20 AM or later.');
    writeFileSync(reportPath, JSON.stringify({passed: results.length, results}, null, 2) + '\n');
    console.log(`${results.length} locale and zone holdouts passed`);
    process.exit(0);
  }
  const [browser, directory, platform, mode, output, ...extra] = process.argv.slice(2);
  assert.ok(browser && directory && ['uia', 'atspi'].includes(platform) && ['stock', 'extended'].includes(mode) && output && !extra.length,
    'Usage: node reference/compare-picker-clock-feedback.mjs BROWSER_JSON NATIVE_DIR uia|atspi stock|extended REPORT');
  const reference = readJSON(browser);
  const phase = (profile, step) => readJSON(join(directory, profile, `phase-${step}.json`));
  const external = profile => readProvider(join(directory, profile), platform);
  const report = verifyClockFeedback(reference, phase, external, platform, mode);
  if (platform === 'uia') {
    for (const profile of profiles) {
      const focus = readFileSync(join(directory, profile, 'focus.tsv'), 'utf8').trimEnd().split(/\r?\n/)
        .map(line => line.split('\t'));
      assert.equal(focus.length, phases.length, `${profile} foreground phase count`);
      assert.ok(focus.every(([step, foreground], i) => Number(step) === i + 1 && foreground === '1'), profile);
      assert.deepEqual(focus[10], ['11', '1', 'Calendar'], `${profile} UIA restored trigger`);
    }
  }
  verifyRejectedClockFeedback(reference, phase, external, platform, mode);
  report.rejectedMutations = mode === 'extended' ? 4 : 3;
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(`${report.passed} phases passed (${report.providerClockFocus} with provider clock focus) for ${platform} ${mode}`);
}
