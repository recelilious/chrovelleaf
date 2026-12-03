import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserReport, ...nativeReports] = process.argv.slice(2);
assert(browserReport && nativeReports.length, 'Provide reference.json and one or more native.json files');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(browserReport);
const {s2} = read(new URL('../research/upstreams.json', import.meta.url));
assert.equal(browser.upstream.commit, s2.commit);

const curve = 'cubic-bezier(0.45, 0, 0.4, 1)';
const rail = 42;
const expanded = 232;
const profiles = ['light-no-preference', 'dark-no-preference', 'light-reduce', 'dark-reduce'];
const cases = ['collapse', 'expand', 'reverse-width', 'reverse-content'];
const round = value => Math.round(value);
const intermediateWidth = sample => sample.width > rail + 1 && sample.width < expanded - 1;
const revealAnimations = sample => sample.animations.filter(animation => animation.duration > 0);
const ends = trace => trace.transitions.filter(event => event.type === 'transitionend');
const mid = (value, lower, upper) => value > lower && value < upper;
const includesCenter = (sample, center) => sample.icons.some(y => Math.abs(y - center) <= 2);

function verifyEndpoints(reference, native) {
  for (const name of cases) {
    const browserFrames = reference.cases[name].samples;
    const nativeFrames = native.cases[name].samples;
    for (const index of [0, -1]) {
      const web = browserFrames.at(index);
      const window = nativeFrames.at(index);
      const isRail = index === 0 ? name !== 'collapse' : name !== 'expand';
      assert.equal(web.rail, isRail, name);
      assert.equal(window.rail, isRail, name);
      assert.equal(web.width, isRail ? rail : expanded, name);
      assert.equal(window.width, web.width, name);
      assert.equal(window.rows, web.rows.length + web.headers.length, name);
      for (const {key, y, height} of web.rows) {
        assert(includesCenter(window, y + height / 2), `${name} frame ${index} ${key} icon center`);
      }
      assert.equal(web.rows.find(row => row.current)?.key, isRail ? undefined : 'usage',
        `${name} current visible row`);
    }
    assert(browserFrames.every(sample => sample.route === '#usage'), `${name} retained selection`);
    assert(browserFrames.at(-1).focus, `${name} browser footer focus`);
  }
  assert.equal(reference.selected, '#settings');
  assert.equal(native.selected, reference.selected);
}

function verifyReduced(reference, native) {
  const heading = native.cases.expand.samples.at(-1).headingInk;
  assert(heading > 0);
  for (const name of cases) {
    const web = reference.cases[name];
    const window = native.cases[name];
    assert.deepEqual(web.transitions, [], `${name} reduced width events`);
    assert(web.samples.every(sample => !revealAnimations(sample).length), name);
    assert(web.samples.every(sample => sample.width === rail || sample.width === expanded), name);
    assert(web.samples.every(sample => sample.width === (sample.rail ? rail : expanded)
      || (sample.width === expanded && sample.rail && sample.time < 50)), `${name} reduced browser handoff`);
    for (const sample of window.samples) {
      assert.equal(sample.width, sample.rail ? rail : expanded, `${name} reduced width and layout snap together`);
      assert.equal(sample.headingInk, sample.rail ? 0 : heading, `${name} reduced headings snap`);
    }
  }
}

function verifyMotion(reference, native) {
  for (const source of [reference, native]) {
    const {collapse, expand, 'reverse-width': quick, 'reverse-content': late} = source.cases;
    assert(collapse.samples.some(intermediateWidth), 'Intermediate collapse widths');
    assert(collapse.samples.slice(1).every(sample => sample.rail), 'Immediate collapse content');
    assert(expand.samples.some(intermediateWidth), 'Intermediate expand widths');
    assert(expand.samples.every(sample => sample.rail || sample.width === expanded), 'Width settles before reveal');
    assert(quick.samples.some(intermediateWidth), 'Width reversal occurred during the width transition');
    assert(quick.samples.every(sample => sample.rail), 'Width reversal keeps rail visible');
    assert(late.samples.some(sample => !sample.rail), 'Late reversal entered the reveal');
  }

  const web = reference.cases;
  assert.deepEqual(ends(web.collapse).map(event => event.active), [200]);
  assert.deepEqual(ends(web.expand).map(event => event.active), [200]);
  assert.deepEqual(ends(web['reverse-content']).map(event => event.active), [200, 200]);
  const [browserReturn] = ends(web['reverse-width']);
  assert(web['reverse-width'].transitions.some(event => event.type === 'transitioncancel'));
  assert(mid(browserReturn.active, 0, 200), 'Browser width reversal shortens return');
  const visual = web.expand.samples.find(sample =>
    revealAnimations(sample).some(animation => animation.pseudo.endsWith('-header)')));
  assert(visual && visual.width === expanded && !visual.rail);
  const animations = revealAnimations(visual);
  const rows = animations.filter(animation => animation.pseudo.startsWith('::view-transition-group'));
  const headings = animations.filter(animation => animation.pseudo.endsWith('-header)'));
  assert.equal(rows.length, 4);
  assert(rows.every(animation => animation.delay === 0 && animation.duration === 200 && animation.cssCurve === curve));
  assert.equal(headings.length, 2);
  assert(headings.every(animation => animation.delay === 100 && animation.duration === 100 && animation.cssCurve === curve));
  const rowName = rows[0].pseudo.slice(rows[0].pseudo.indexOf('('));
  assert(web.expand.samples.some(sample => {
    const image = role => sample.animations.find(animation => animation.pseudo === `::view-transition-${role}${rowName}`);
    const group = image('group');
    const old = image('old');
    const incoming = image('new');
    return group && group.transform !== rows[0].transform && old && incoming
      && mid(Number(old.opacity), 0, 1) && mid(Number(incoming.opacity), 0, 1);
  }), 'Browser shared row moves while both images are partially opaque');
  assert(web.expand.samples.some(sample => sample.animations.some(animation =>
    animation.pseudo.endsWith('-header)') && mid(Number(animation.opacity), 0, 1))),
  'Browser headings reach intermediate opacity');
  assert(web.expand.samples.some(sample => revealAnimations(sample).length && !sample.hit));
  assert.equal(web.expand.samples.at(-1).hit, 'home');
  const webLate = web['reverse-content'];
  const webAfterReverse = webLate.samples.filter(sample => sample.time >= webLate.actions[1] + 35);
  assert(webAfterReverse.every(sample => sample.rail && revealAnimations(sample).length === 0));

  const window = native.cases;
  const firstMotion = window.expand.samples.find(sample => !sample.rail);
  const last = window.expand.samples.at(-1);
  const first = window.expand.samples[0];
  const railHome = web.expand.samples[0].rows.find(row => row.key === 'home');
  const fullHome = web.expand.samples.at(-1).rows.find(row => row.key === 'home');
  const startY = railHome.y + railHome.height / 2;
  const endY = fullHome.y + fullHome.height / 2;
  const reveal = window.expand.samples.filter(sample => !sample.rail);
  assert(mid(firstMotion.time, 150, 275), 'Native width completion sample near nominal 200 ms');
  assert(first.headingInk === 0 && last.headingInk > 0);
  assert(reveal.some(sample => sample.headingInk === 0
    && sample.icons.some(y => mid(y, startY + 1, endY - 1))), 'Rows move before section headings appear');
  const fade = reveal.find(sample => mid(sample.headingInk, 0, last.headingInk));
  assert(fade && fade.time >= firstMotion.time + 45, 'Native headings fade after the row move starts');
  const settled = reveal.find(sample => sample.headingInk === last.headingInk && includesCenter(sample, endY));
  assert(settled && mid(settled.time - firstMotion.time, 110, 260), 'Native reveal settles near 200 ms');
  assert.equal(window.expand.ignoredRevealPointer, true);

  const quick = window['reverse-width'];
  assert(mid(quick.reverseTime, 60, 120), 'Native quick reversal input near 80 ms');
  assert(mid(quick.reverseWidth, rail, expanded), 'Native reversal starts at an intermediate width');
  assert(Math.abs(quick.reverseWidthAfterInput - quick.reverseWidth) < 1, 'Native reversal keeps width continuous');
  const settledIndex = quick.samples.findIndex(sample => sample.time > quick.reverseTime && sample.width === rail);
  assert(settledIndex > 0, 'Native return settles');
  const quickSettled = quick.samples[settledIndex];
  const previous = quick.samples[settledIndex - 1];
  const expectedReturn = 200 * (quick.reverseWidth - rail) / (expanded - rail);
  const tolerance = previous.snapshotEnd - previous.time + 18;
  assert(previous.time - quick.reverseTime < expectedReturn + tolerance
    && quickSettled.snapshotEnd - quick.reverseTime > expectedReturn - tolerance, 'Native return follows the CSS shortening factor');
  const late = window['reverse-content'];
  const restored = late.samples.find(sample => sample.time >= late.reverseTime);
  assert(restored?.rail && restored.headingInk === 0 && includesCenter(restored, startY),
    'Native late reversal restores rail imagery immediately');
  return {
    widthRevealMs: round(firstMotion.time), headingsFadeAfterMs: round(fade.time - firstMotion.time),
    revealSettledAfterMs: round(settled.time - firstMotion.time),
    browserReverseInputMs: round(web['reverse-width'].actions[1]),
    browserShortReturnMs: round(browserReturn.active),
    nativeReverseInputMs: round(quick.reverseTime),
    nativeExpectedReturnMs: round(expectedReturn),
    nativeShortReturnSampleMs: round(quickSettled.time - quick.reverseTime),
  };
}

for (const path of nativeReports) {
  const native = read(path);
  const summary = {};
  for (const name of profiles) {
    const web = browser.profiles[name];
    const window = native.profiles[name];
    assert.equal(web.react, '19.3.0');
    assert.equal(web.viewTransitions, true);
    try {
      verifyEndpoints(web, window);
      if (name.endsWith('-reduce')) {
        verifyReduced(web, window);
        summary[name] = 'snapped';
      } else {
        summary[name] = verifyMotion(web, window);
      }
    } catch (error) {
      throw new Error(`${path}, ${name}: ${error.message}`, {cause: error});
    }
  }
  console.log(JSON.stringify({path, platform: native.platform, renderer: native.backend, profiles: summary}));
}
