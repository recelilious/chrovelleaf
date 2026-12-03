import assert from 'node:assert/strict';

const modes = ['normal', 'reduced'];
const steady = ['expand', 'collapse'];
const interruptions = ['arrival', 'dismissal', 'reversal'];
export const sampleOffsets = [0, 100, 200, 300, 400, 600];
export const indexHeader = 'frame\trequested_ms\telapsed_ms\texpanded\tfocus_within\tfocused_key\trows\tactions';

export function capturePlan(browser = false) {
  const plan = new Map();
  for (const mode of modes) {
    for (const phase of [...steady, ...interruptions]) {
      if (interruptions.includes(phase)) plan.set(mode + '-' + phase + '-before-120', 120);
      const offsets = browser && interruptions.includes(phase) ? [0, 200, 400, 600] : sampleOffsets;
      for (const ms of offsets) plan.set(mode + '-' + phase + '-' + ms, ms);
    }
  }
  return plan;
}

export function indexFrames(text) {
  const [header, ...rows] = text.trimEnd().split(/\r?\n/);
  assert.equal(header, indexHeader);
  const expected = capturePlan();
  const frames = new Map();
  for (const row of rows) {
    const fields = row.split('\t');
    const [name, requested, elapsed, expanded, focused, focusedKey, count, actions] = fields;
    assert(expected.has(name), 'Unexpected frame ' + name);
    assert(!frames.has(name), 'Duplicate frame ' + name);
    assert.equal(fields.length, 8, name + ' index columns');
    assert.equal(requested, String(expected.get(name)), name + ' requested time');
    assert([elapsed, count, actions].every(value => /^\d+$/.test(value)), name + ' numeric fields');
    assert([expanded, focused].every(value => /^(true|false)$/.test(value)), name + ' focus and expansion fields');
    frames.set(name, {
      requestedMs: Number(requested), elapsedMs: Number(elapsed), expanded: expanded === 'true',
      focusWithin: focused === 'true', focusedKey, rows: Number(count), actions: Number(actions),
    });
  }
  for (const name of expected.keys()) assert(frames.has(name), 'Missing frame ' + name);
  return frames;
}

export function validateAssets(files, extension, plan) {
  const assets = new Set(files.filter(file => file.endsWith(extension)));
  for (const name of plan.keys()) assert(assets.delete(name + extension), 'Missing capture ' + name + extension);
  assert.equal(assets.size, 0, 'Unexpected captures ' + [...assets].join(', '));
}

export function checkCard(box, references, tolerance, label) {
  assert(box && references.length && references.every(Boolean), label + ' requires visible card bounds');
  for (const [i, property] of ['x', 'y', 'width', 'height'].entries()) {
    const values = references.map(reference => reference[i]);
    const low = Math.min(...values) - tolerance[i];
    const high = Math.max(...values) + tolerance[i];
    assert(box[i] >= low && box[i] <= high,
      label + ' ' + property + ' measured ' + box[i] + ', expected ' + low + ' to ' + high);
  }
}

const cardNames = ['lead', 'middle', 'old'];
const card = (frame, renderer, key) => frame[renderer].cards[key]?.box;
const layoutBox = row => [row.x, row.y, row.width, row.height];

export function checkWidthTrajectory(frames, from, to, phase, label) {
  for (const key of cardNames) {
    const start = card(from, 'native', key)[2];
    const end = card(to, 'native', key)[2];
    const shrinks = (key === 'lead') === (phase === 'expand');
    const direction = shrinks ? -1 : 1;
    assert(direction * (end - start) >= 4, label + ' ' + key + ' width direction');
    const widths = frames.map(frame => {
      const width = card(frame, 'native', key)?.[2];
      assert(Number.isFinite(width), label + ' ' + key + ' sampled width');
      assert(width >= Math.min(start, end) - 3 && width <= Math.max(start, end) + 3,
        label + ' ' + key + ' sampled width ' + width + ' outside endpoints');
      return width;
    });
    const middle = widths.filter((width, i) => frames[i].elapsedMs >= 55 && frames[i].elapsedMs <= 320
      && direction * (width - start) >= 2 && direction * (end - width) >= 2);
    assert(middle.length, label + ' ' + key + ' has no measured intermediate width');
    for (let i = 1; i < widths.length; i++) {
      assert(direction * (widths[i] - widths[i - 1]) >= -3, label + ' ' + key + ' width reversed in flight');
    }
  }
}

export function checkStackGeometry(captures, reference) {
  const at = (mode, phase, ms) => captures[mode + '-' + phase + '-' + ms];
  for (const mode of modes) {
    const open = at(mode, 'expand', 600);
    const closed = at(mode, 'collapse', 600);
    const arrival = at(mode, 'arrival', 600);
    const dismissal = at(mode, 'dismissal', 600);
    const trace = reference.scenarios[mode];
    const closedLead = layoutBox(trace.steady.collapse.at(-1).boxes[0]);
    const expanded = Object.fromEntries(trace.steady.expand.at(-1).boxes.map((box, i) => [cardNames[i], layoutBox(box)]));
    const settled = [7, 3, 12, 4];
    const motion = [14, 26, 17, 30];

    checkCard(card(closed, 'native', 'lead'), [closedLead], settled, mode + ' collapsed lead');
    for (const key of cardNames) {
      checkCard(card(open, 'native', key), [expanded[key]], settled, mode + ' expanded ' + key);
      if (key !== 'lead') {
        checkCard(card(closed, 'native', key), [card(closed, 'browser', key)], [9, 5, 14, 6], mode + ' collapsed ' + key);
      }
    }
    const widths = cardNames.map(key => card(open, 'native', key)[2]);
    assert(Math.max(...widths) - Math.min(...widths) <= 1, mode + ' expanded cards share a width');
    if (mode === 'normal') {
      for (const phase of steady) {
        const [from, to] = phase === 'expand' ? [closed, open] : [open, closed];
        checkWidthTrajectory(sampleOffsets.map(ms => at(mode, phase, ms)), from, to, phase, 'normal ' + phase);
      }
    }

    for (const phase of interruptions) {
      const before = at(mode, phase + '-before', 120);
      for (const key of ['middle', 'old']) {
        const shapes = [card(before, 'browser', key)];
        if (mode === 'reduced') shapes.push(card(open, 'browser', key), card(closed, 'browser', key));
        checkCard(card(before, 'native', key), shapes, motion, mode + ' ' + phase + ' before ' + key);
      }
    }

    // A host arrival reflows native rows immediately. The browser animates the same rows
    // into their new slots. Both can occupy the interval between that frame and the target.
    for (const ms of [0, 200, 400, 600]) {
      const frame = at(mode, 'arrival', ms);
      for (const key of cardNames) {
        const destination = card(arrival, 'browser', key);
        checkCard(card(frame, 'native', key), [card(frame, 'browser', key), destination],
          ms >= 400 ? settled : motion, mode + ' arrival ' + key + ' at ' + ms);
      }
    }
    // The outgoing lead uses a different snapshot lifetime after host dismissal. Compare
    // the surviving rows from 200 ms, once their new appearance is observable on both.
    for (const ms of [200, 400, 600]) {
      const frame = at(mode, 'dismissal', ms);
      for (const key of ['middle', 'old']) {
        const destination = key === 'middle' ? layoutBox(trace.dismissal.after.at(-1).boxes[0])
          : card(dismissal, 'browser', key);
        const shapes = ms >= 400 ? [destination] : [card(frame, 'browser', key), destination];
        checkCard(card(frame, 'native', key), shapes, ms >= 400 ? [10, 6, 16, 9] : motion,
          mode + ' dismissal ' + key + ' at ' + ms);
      }
    }
    // Chromium restarts its snapshot transition on reversal. Slint reverses from the
    // current geometry, so the shared collapsed endpoint matters once both have settled.
    for (const ms of [0, 200, 400, 600]) {
      const frame = at(mode, 'reversal', ms);
      for (const key of cardNames) {
        const destination = key === 'lead' ? closedLead : card(closed, 'browser', key);
        const shapes = ms >= 400 ? [destination] : [card(frame, 'browser', key), destination, expanded[key]];
        checkCard(card(frame, 'native', key), shapes, ms >= 400 ? [9, 5, 14, 6] : motion,
          mode + ' reversal ' + key + ' at ' + ms);
      }
    }
  }
}
