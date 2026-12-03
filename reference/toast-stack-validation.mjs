import assert from 'node:assert/strict';
import {hasGreenFill} from './toast-stack-frames.mjs';

const modes = ['normal', 'reduced'];
const steady = ['expand', 'collapse'];
const interruptions = ['arrival', 'dismissal', 'reversal'];
const interruptionOffsets = [0, 200, 400, 600];
export const sampleOffsets = [0, 100, 200, 300, 400, 600];
export const indexHeader = 'frame\trequested_ms\telapsed_ms\texpanded\tfocus_within\tfocused_key\trows\tactions';

export function capturePlan(browser = false) {
  const plan = new Map();
  for (const mode of modes) {
    for (const phase of [...steady, ...interruptions]) {
      if (interruptions.includes(phase)) plan.set(mode + '-' + phase + '-before-120', 120);
      const offsets = browser && interruptions.includes(phase) ? interruptionOffsets : sampleOffsets;
      for (const ms of offsets) plan.set(mode + '-' + phase + '-' + ms, ms);
    }
  }
  return plan;
}

export function validateBrowserTrace(reference) {
  assert.deepEqual(reference.offsets, sampleOffsets, 'Browser sample offsets');
  assert.deepEqual(Object.keys(reference.scenarios).sort(), modes, 'Browser motion modes');
  for (const mode of modes) {
    const trace = reference.scenarios[mode];
    assert.deepEqual(Object.keys(trace).sort(), [...interruptions, 'steady'].sort(), mode + ' browser scenarios');
    for (const phase of steady) {
      assert.deepEqual(trace.steady[phase].map(sample => sample.time), sampleOffsets, mode + ' ' + phase + ' samples');
    }
    for (const phase of interruptions) {
      assert.equal(trace[phase].before.time, 120, mode + ' ' + phase + ' before sample');
      assert.deepEqual(trace[phase].after.map(sample => sample.time), interruptionOffsets, mode + ' ' + phase + ' after samples');
    }
  }
}

export function indexFrames(text, expected = capturePlan()) {
  const [header, ...rows] = text.trimEnd().split(/\r?\n/);
  assert.equal(header, indexHeader);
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

export function checkRetentionTimes(frames, prefix) {
  const windows = [
    ['before-120', 120, 350],
    ['0', 16, 100], ['120', 115, 235], ['260', 255, 370], ['400', 390, 500], ['520', 510, 650],
  ];
  let previous;
  for (const [sample, lower, upper] of windows) {
    const name = prefix + '-' + sample;
    const elapsed = frames.get(name)?.elapsedMs;
    assert(Number.isInteger(elapsed) && elapsed >= lower && elapsed <= upper,
      name + ' elapsed ' + elapsed + ' ms falls outside the ' + lower + '–' + upper + ' ms window');
    if (sample !== 'before-120') {
      if (previous !== undefined) {
        assert(elapsed - previous >= 60 && elapsed - previous <= 190,
          name + ' elapsed gap from the previous sample is ' + (elapsed - previous) + ' ms');
      }
      previous = elapsed;
    }
  }
}

export function predecessorPixels(image, name) {
  const band = {
    'repeat-remove-before': [546, 583],
    'replace-replacement-before': [472, 508],
    'repeat-replacement-before': [472, 508],
  }[name];
  if (!band) return null;
  assert.deepEqual([image.width, image.height], [1320, 600]);
  const backdrop = image.data[4 * (300 * image.width + 20)];
  let pixels = 0;
  for (let y = band[0]; y < band[1]; y++) {
    for (let x = 520; x < 800; x++) {
      const i = 4 * (y * image.width + x);
      const r = image.data[i];
      const g = image.data[i + 1];
      const b = image.data[i + 2];
      // The native light blue token is #3b63fb. A fade of that blue over
      // the gray scrim alone stays on the line, even at partial opacity.
      const painted = name === 'repeat-remove-before'
        ? (backdrop - r) * 192 - (b - r) * (backdrop - 59) >= 12 * 192 && g <= backdrop - 12
        : name === 'replace-replacement-before' ? (r - b) * 53 + (g - b) * 73 >= 14 * 126
          : hasGreenFill(r, g, b);
      if (painted) pixels++;
    }
  }
  return pixels;
}

export function checkPredecessor(image, name) {
  const pixels = predecessorPixels(image, name);
  assert(pixels === null || pixels >= 320, name + ' has no painted predecessor in its sampled band');
  return pixels;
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

function combinedBounds(first, second) {
  const x = Math.min(first[0], second[0]);
  const y = Math.min(first[1], second[1]);
  return [x, y,
    Math.max(first[0] + first[2], second[0] + second[2]) - x,
    Math.max(first[1] + first[3], second[1] + second[3]) - y];
}

function bracket(elapsed) {
  return [...new Set([
    sampleOffsets.findLast(ms => ms <= elapsed) ?? 0,
    sampleOffsets.find(ms => ms >= elapsed) ?? sampleOffsets.at(-1),
  ])];
}

function browserLeadWidth(sample) {
  const lead = sample.boxes[0];
  const group = sample.animations.find(animation =>
    animation.pseudo === '::view-transition-group(' + lead.transitionName + ')');
  const width = Number.parseFloat(group?.presented?.width);
  assert(Number.isFinite(width), 'Browser lead transition group required at ' + sample.time + ' ms');
  return width;
}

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
        const frames = sampleOffsets.map(ms => at(mode, phase, ms));
        checkWidthTrajectory(frames, from, to, phase, 'normal ' + phase);
        for (const frame of frames) {
          for (const key of cardNames) {
            const widths = bracket(frame.elapsedMs).map(ms => key === 'lead'
              ? browserLeadWidth(trace.steady[phase].find(sample => sample.time === ms))
              : card(at(mode, phase, ms), 'browser', key)[2]);
            const width = card(frame, 'native', key)[2];
            assert(width >= Math.min(...widths) - 11 && width <= Math.max(...widths) + 11,
              'normal ' + phase + ' ' + key + ' width ' + width + ' at ' + frame.elapsedMs + ' ms differs from ' + widths);
          }
        }
      }
    }

    for (const phase of interruptions) {
      const before = at(mode, phase + '-before', 120);
      for (const key of ['middle', 'old']) {
        const shapes = [card(before, 'browser', key)];
        if (mode === 'reduced') shapes.push(card(open, 'browser', key), card(closed, 'browser', key));
        else {
          const prior = phase === 'dismissal' ? 'collapse' : 'expand';
          shapes.push(...bracket(before.elapsedMs).map(ms => card(at(mode, prior, ms), 'browser', key)));
        }
        checkCard(card(before, 'native', key), shapes, motion, mode + ' ' + phase + ' before ' + key);
      }
    }

    // An interrupted arrival can still paint both static layouts in reduced motion.
    // Its color mask can therefore cover the union of one card's two boxes.
    for (const ms of interruptionOffsets) {
      const frame = at(mode, 'arrival', ms);
      for (const key of cardNames) {
        const destination = card(arrival, 'browser', key);
        const shapes = [card(frame, 'browser', key), destination];
        const label = mode + ' arrival ' + key + ' at ' + ms;
        const measured = card(frame, 'native', key);
        if (mode === 'reduced' && ms < 400) {
          // Blending two different card fills can remove qualifying hue pixels
          // inside the envelope, leaving a visible fragment of either row.
          const [x, y, width, height] = combinedBounds(combinedBounds(expanded[key], destination), shapes[0]);
          assert(measured && measured[0] >= x - 14 && measured[0] + measured[2] <= x + width + 14
            && measured[1] >= y - 26 && measured[1] + measured[3] <= y + height + 26, label + ' crossfade envelope');
        } else {
          checkCard(measured, shapes, ms >= 400 ? settled : motion, label);
        }
      }
    }
    // The outgoing lead uses a different snapshot lifetime after host dismissal. Compare
    // the surviving rows from 200 ms, once their new appearance is observable on both.
    const promoted = layoutBox(trace.dismissal.after.at(-1).boxes[0]);
    for (const ms of [200, 400, 600]) {
      const frame = at(mode, 'dismissal', ms);
      for (const key of ['middle', 'old']) {
        const destination = key === 'middle' ? promoted : card(dismissal, 'browser', key);
        const shapes = ms >= 400 ? [destination] : [
          card(frame, 'browser', key), card(closed, 'browser', key), destination,
        ];
        // The native incoming slide can still be visible at the 200 ms sample.
        const slide = [motion[0], promoted[3] / 2, motion[2], motion[3]];
        const measured = card(frame, 'native', key);
        if (mode === 'reduced' && ms === 200 && key === 'middle') {
          assert(measured && measured[2] >= promoted[2] / 2 && measured[3] >= promoted[3] / 2,
            'reduced dismissal requires the promoted card through the outgoing blend');
        }
        checkCard(measured, shapes, ms >= 400 ? [10, 6, 16, 9] : slide,
          mode + ' dismissal ' + key + ' at ' + ms);
      }
    }
    // Chromium restarts its snapshot transition on reversal. Slint reverses from the
    // current geometry, so the shared collapsed endpoint matters once both have settled.
    for (const ms of interruptionOffsets) {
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
