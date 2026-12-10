import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDirectory, nativeDirectory] = process.argv.slice(2);
assert(browserDirectory && nativeDirectory, 'Pass the Chromium capture and native capture directories.');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const halfTurn = Math.PI;
const radians = degrees => degrees * halfTurn / 180;
const degrees = angle => angle * 180 / halfTurn;
const wrapped = (value, span) => (value % span + span) % span;
const angularError = (a, b) => Math.abs(wrapped(a - b + 180, 360) - 180);
const maxDelta = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
function color(css) {
  const channels = css.match(/[0-9.]+/g).map(Number);
  if (css.startsWith('rgb')) return channels;
  const [lightness, chroma, , alpha] = channels;
  assert(css.startsWith('lch(') && chroma === 0 && [0, 100].includes(lightness), 'Unexpected CSS paint ' + css);
  const gray = lightness === 100 ? 255 : 0;
  return [gray, gray, gray, alpha];
}
const over = (paint, background) => {
  const alpha = paint[3] ?? 1;
  return paint.slice(0, 3).map((channel, index) => Math.round(channel * alpha + background[index] * (1 - alpha)));
};
const center = box => [box.x + box.width / 2, box.y + box.height / 2];

function pixel(image, x, y) {
  const column = Math.floor(image.scale * x);
  const row = Math.floor(image.scale * y);
  assert(column >= 0 && column < image.width && row >= 0 && row < image.height);
  return Array.from(image.data.subarray(4 * (row * image.width + column), 4 * (row * image.width + column) + 3));
}

function ringPixel(image, box, radius, angle) {
  const [cx, cy] = center(box);
  return pixel(image, cx + radius * Math.cos(radians(angle)), cy + radius * Math.sin(radians(angle)));
}

function centerlineError(image, box, radius, angle, expected) {
  return Math.min(...[-.75, -.5, 0, .5, .75].map(offset =>
    maxDelta(ringPixel(image, box, radius + offset, angle), expected)));
}

function cubic(time, x1, y1, x2, y2) {
  const at = (position, a, b) => 3 * (1 - position) * position * ((1 - position) * a + position * b) + position ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 28; step++) {
    const middle = (low + high) / 2;
    if (at(middle, x1, x2) < time) low = middle;
    else high = middle;
  }
  return at((low + high) / 2, y1, y2);
}

function motion(elapsed) {
  const phase = wrapped(elapsed, 1000) / 1000;
  const rotation = -90 + 360 * cubic(phase, .6, .1, .3, .9);
  const dash = (phase < .3 ? cubic(phase / .3, .25, .1, .25, 1.3) :
    1 - cubic((phase - .3) / .7, .25, .1, .25, 1.3));
  return {rotation, sweep: .25 + .55 * dash};
}

function isArc(pixel, track, ink) {
  const direction = ink.map((value, i) => value - track[i]);
  const numerator = direction.reduce((sum, value, i) => sum + value * (pixel[i] - track[i]), 0);
  return numerator > .6 * direction.reduce((sum, value) => sum + value ** 2, 0);
}

function maskAgreement(browser, native, browserBox, nativeBox, radius, browserTrack, browserInk, nativeTrack, nativeInk) {
  const [bx, by] = center(browserBox);
  const [nx, ny] = center(nativeBox);
  const extent = Math.ceil((radius + 1) * 2);
  const browserMask = [];
  const nativeMask = [];
  let shared = 0;
  let total = 0;
  for (let iy = -extent; iy <= extent; iy++) {
    for (let ix = -extent; ix <= extent; ix++) {
      const x = (ix + .5) / 2;
      const y = (iy + .5) / 2;
      if (Math.abs(Math.hypot(x, y) - radius) > 1) continue;
      const b = isArc(pixel(browser, bx + x, by + y), browserTrack, browserInk);
      const n = isArc(pixel(native, nx + x, ny + y), nativeTrack, nativeInk);
      if (b) browserMask.push([ix, iy]);
      if (n) nativeMask.push([ix, iy]);
      if (b || n) total++;
      if (b && n) shared++;
    }
  }
  assert(browserMask.length > 0 && nativeMask.length > 0, 'Both arc masks must cover pixels.');
  const fractionNear = (source, target) => source.filter(([x, y]) =>
    target.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 <= 4)).length / source.length;
  return {exact: shared / total, withinOnePx: Math.min(fractionNear(browserMask, nativeMask), fractionNear(nativeMask, browserMask))};
}

function verifyRadius(row, diameter, stroke, track, label) {
  assert(Math.abs(row.width - diameter) <= .01 && Math.abs(row.height - diameter) <= .01, label + ' diameter');
  assert(Math.abs(row.stroke - stroke) <= .01, label + ' foreground stroke');
  assert(Math.abs(row.trackDiameter - (diameter - stroke + track)) <= .01, label + ' track ring diameter');
  for (const point of [row.start, row.end]) {
    const radius = Math.hypot(point[0] - diameter / 2, point[1] - diameter / 2);
    assert(Math.abs(radius - (diameter - stroke) / 2) <= .02, label + ' stroke center radius');
  }
}

function pathMotion(row) {
  const angle = point => degrees(Math.atan2(point[1] - row.height / 2, point[0] - row.width / 2));
  const rotation = angle(row.start);
  const sweep = wrapped(angle(row.end) - rotation, 360) / 360;
  return {rotation, sweep};
}

const stationaryFrames = [
  ['reveal', 'still'], ['dark-still', 'dark-still'],
  ['forced-dark-still', 'forced-dark-still'], ['forced-light-still', 'forced-light-still'],
];
const motionFrames = ['reveal', 'phase-1150', 'phase-1300', 'phase-1500', 'phase-1750', 'cycle',
  'dark-running', 'forced-dark-running', 'forced-light-running', 'resumed', 'restart'];
const cssTimes = [1000, 1150, 1300, 1500, 1750, 1999, 2000];
const movingPalettes = {'dark-running': 'dark', 'forced-dark-running': 'forced-dark', 'forced-light-running': 'forced-light'};
const paletteTransitions = [
  ['missing-both', 'reveal'],
  ['missing-canvas', 'reveal'],
  ['missing-button-text', 'reveal'],
  ['missing-dark', 'dark-still'],
  ['caller-palette', 'dark-still'],
  ['missing-running', 'dark-still', true],
  ['restored-running', 'reveal', true],
];

function captionDelta(frame, row) {
  const [x, y] = center(row);
  const backdrop = pixel(frame, x + 2.5, y);
  let delta = 0;
  for (let dy = -2; dy <= 2; dy += .5) {
    for (let dx = -2; dx <= 2; dx += .5) {
      delta = Math.max(delta, maxDelta(pixel(frame, x + dx, y + dy), backdrop));
    }
  }
  return delta;
}

const results = [];
for (const density of ['fine', 'coarse']) {
  const chromium = read(join(browserDirectory, 'browser-' + density + '.json'));
  const folder = join(nativeDirectory, density);
  const native = name => read(join(folder, name + '.json'));
  const pixels = frame => {
    const data = readFileSync(join(folder, frame.frame + '.rgba'));
    assert.equal(data.length, frame.width * frame.height * 4);
    assert.equal(frame.scale, 2);
    return {...frame, data};
  };
  const report = {density, geometry: 0, referencePhases: 0, movingArcs: 0, movingPixelPairs: 0, forcedPixels: 0,
    minimumMaskAgreement: 1, minimumMaskWithinOnePx: 1,
    maxRegularColorDelta: 0, maxStaticColorDelta: 0, maxForcedColorDelta: 0,
    maxRotationError: 0, maxSweepError: 0, paletteTransitions: {}, actualMs: {}};

  for (const time of cssTimes) {
    const name = time === 1000 ? 'reveal' : 'phase-' + time;
    const fixture = chromium.frames[name];
    const image = {...PNG.sync.read(readFileSync(join(browserDirectory,
      'browser-' + density + '-' + name + '.png'))), scale: 2};
    const expected = motion(time);
    for (const svg of fixture.controls) {
      const css = svg.circles[2];
      const [a, b] = css.transform.match(/matrix\(([^)]*)\)/)[1].split(',').map(Number);
      assert(angularError(degrees(Math.atan2(b, a)) - 90, expected.rotation) < .03, svg.id + ' CSS rotation');
      assert(Math.abs((100 - css.dashOffset) / 100 - expected.sweep) < .001, svg.id + ' CSS sweep');
      assert.equal(css.cap, 'round');
      assert.equal(svg.durations.length, 2);
      assert(svg.durations.every(duration => duration === 1000));
      const radius = (svg.svg.width - css.strokeWidth) / 2;
      const track = over(color(svg.circles[1].stroke), pixel(image, ...center(svg.svg)));
      const ink = over(color(css.stroke), track);
      const inkError = centerlineError(image, svg.svg, radius, expected.rotation + 180 * expected.sweep, ink);
      assert(inkError <= 24, density + '/' + name + '/' + svg.id + ' rendered Chromium phase, delta ' + inkError);
      report.referencePhases++;
    }
  }
  for (const [browserName, nativeName] of stationaryFrames) {
    const fixture = chromium.frames[browserName];
    const browserImage = {...PNG.sync.read(readFileSync(join(browserDirectory,
      'browser-' + density + '-' + browserName + '.png'))), scale: 2};
    const nativeFrame = pixels(native(nativeName));
    for (const {id, svg, circles} of fixture.controls) {
      const label = density + '/' + nativeName + '/' + id;
      const row = nativeFrame.arcs.find(arc => arc.name === id + '-pending');
      assert(row, label);
      const [outline, track, arc] = circles;
      assert.equal(arc.radius, 'calc(50% - 1px)');
      assert.equal(arc.strokeWidth, 2);
      assert.equal(track.strokeWidth, fixture.forced ? 1 : 2);
      verifyRadius(row, svg.width, arc.strokeWidth, track.strokeWidth, label);
      assert(maxDelta(center(row), center(svg)) <= .51, label + ' center');
      const radius = (svg.width - arc.strokeWidth) / 2;
      for (const circle of circles) {
        assert(Math.abs(circle.geometryRadius - radius) <= .01, label + ' browser centerline radius');
        assert(maxDelta(circle.screenCenter, center(svg)) <= .02, label + ' browser stroke center');
      }
      const bBase = pixel(browserImage, ...center(svg));
      const nBase = pixel(nativeFrame, ...center(row));
      const bTrack = over(color(track.stroke), bBase);
      const nTrack = over(color(track.stroke), nBase);
      const bInk = over(color(arc.stroke), bTrack);
      const nInk = over(color(arc.stroke), nTrack);
      const at = (image, box, angle, r = radius) => ringPixel(image, box, r, angle);
      const trackError = (image, box, expected) => Math.min(...[-.45, -.25, 0, .25, .45].map(offset =>
        maxDelta(at(image, box, 90, radius + offset), expected)));
      const trackDelta = trackError(nativeFrame, row, nTrack);
      const arcDelta = centerlineError(nativeFrame, row, radius, -45, nInk);
      const browserTrack = trackError(browserImage, svg, bTrack);
      assert(browserTrack <= (fixture.forced ? 60 : 8), label + ' reference track sample, delta ' + browserTrack);
      assert(centerlineError(browserImage, svg, radius, -45, bInk) <= 8, label + ' reference arc sample');
      if (fixture.forced) {
        const bOuter = color(outline.stroke).slice(0, 3);
        const outlineError = (image, box, direction) => Math.min(...[90, 135, 180].flatMap(angle =>
          [.55, .75, .92].map(offset => maxDelta(at(image, box, angle, radius + direction * offset), bOuter))));
        const browserOutline = Math.max(outlineError(browserImage, svg, -1), outlineError(browserImage, svg, 1));
        // Only half a logical pixel of outline is exposed on each side of the inner track.
        assert(browserOutline <= 128, label + ' reference outline, delta ' + browserOutline);
        const outlineDelta = Math.max(outlineError(nativeFrame, row, -1), outlineError(nativeFrame, row, 1));
        assert(outlineDelta <= 48 && trackDelta <= 12 && arcDelta <= 12, label + ' forced paint, outline/track/arc deltas ' +
          [outlineDelta, trackDelta, arcDelta].join('/'));
        report.forcedPixels += 4;
        report.maxForcedColorDelta = Math.max(report.maxForcedColorDelta, outlineDelta, trackDelta, arcDelta);
      } else {
        const delta = Math.max(trackDelta, arcDelta);
        const metric = id.startsWith('regular') ? 'maxRegularColorDelta' : 'maxStaticColorDelta';
        assert(delta <= (id.startsWith('regular') ? 8 : 18), label + ' regular/static paint');
        report[metric] = Math.max(report[metric], delta);
        const {exact, withinOnePx} = maskAgreement(browserImage, nativeFrame, svg, row, radius, bTrack, bInk, nTrack, nInk);
        assert(exact >= .5 && withinOnePx >= .90, label + ' rounded arc pixel coverage ' +
          exact.toFixed(3) + ' exact, ' + withinOnePx.toFixed(3) + ' within 1 px');
        report.minimumMaskAgreement = Math.min(report.minimumMaskAgreement, exact);
        report.minimumMaskWithinOnePx = Math.min(report.minimumMaskWithinOnePx, withinOnePx);
      }
      report.geometry++;
    }
  }

  for (const name of motionFrames) {
    const frame = pixels(native(name));
    report.actualMs[name] = frame.ms;
    const expected = motion(frame.animationMs);
    const palette = chromium.frames[movingPalettes[name] ?? 'reveal'];
    for (const row of frame.arcs.filter(row => row.name !== 'table-pending')) {
      const observed = pathMotion(row);
      const angle = angularError(observed.rotation, expected.rotation);
      const sweep = Math.abs(observed.sweep - expected.sweep);
      assert(angle <= .05 && sweep <= .0005, name + '/' + row.name + ' pending timeline at ' + frame.ms +
        ' ms, angle error ' + angle.toFixed(2) + ' and sweep error ' + sweep.toFixed(3));
      report.maxRotationError = Math.max(report.maxRotationError, angle);
      report.maxSweepError = Math.max(report.maxSweepError, sweep);
      report.movingArcs++;
      const id = row.name.slice(0, -'-pending'.length);
      const {circles: [, track, ink]} = palette.controls.find(control => control.id === id);
      const radius = (row.width - row.stroke) / 2;
      const expectedTrack = over(color(track.stroke), pixel(frame, ...center(row)));
      const expectedInk = over(color(ink.stroke), expectedTrack);
      const middle = observed.rotation + 180 * observed.sweep;
      const gap = middle + 180;
      const tolerance = id.startsWith('regular') || palette.forced ? 12 : 20;
      assert(centerlineError(frame, row, radius, middle, expectedInk) <= tolerance,
        name + '/' + id + ' rendered native arc');
      const gapError = centerlineError(frame, row, radius, gap, expectedTrack);
      assert(gapError <= (palette.forced ? 84 : tolerance),
        density + '/' + name + '/' + id + ' rendered native gap, delta ' + gapError);
      report.movingPixelPairs++;
    }
  }

  for (const name of ['early', 'canceled', 'hidden', 'cleared']) {
    const frame = pixels(native(name));
    assert.deepEqual(frame.arcs.map(arc => arc.name), ['table-pending']);
    assert.equal(frame.focus, name === 'cleared' ? 'regular-action-xs' : 'regular-button-s');
    assert.equal(frame.activations, name === 'cleared' ? 2 : 1);
    const browserImage = {...PNG.sync.read(readFileSync(join(browserDirectory,
      'browser-' + density + '-' + name + '.png'))), scale: 2};
    for (const control of chromium.frames.reveal.controls.filter(control => control.id.startsWith('regular'))) {
      const radius = (control.svg.width - 2) / 2;
      const arcColor = color(control.circles[2].stroke).slice(0, 3);
      for (const image of [browserImage, frame]) {
        assert(maxDelta(ringPixel(image, control.svg, radius, -45), arcColor) > 10,
          name + '/' + control.id + ' does not paint the pending arc');
      }
    }
  }
  report.actualMs.hidden = native('hidden').ms;
  assert(report.actualMs.hidden < 1000 && report.actualMs.reveal >= 1000 && report.actualMs.restart >= 1000);
  assert(report.actualMs.cycle >= 2000, 'Sampled beyond the second cycle boundary.');
  const still = pixels(native('still'));
  const later = pixels(native('still-later'));
  const firstRows = still.width * 2 * 228 * 4;
  assert(still.data.subarray(0, firstRows).equals(later.data.subarray(0, firstRows)),
    'Explicit reduced motion keeps the Button and ActionButton rows stationary.');
  const table = still.arcs.find(arc => arc.name === 'table-pending');
  const [tableDiameter, tableStroke] = density === 'coarse' ? [40, 3.75] : [32, 3];
  const tableRadius = (tableDiameter - tableStroke) / 2;
  verifyRadius(table, tableDiameter, tableStroke, tableStroke, 'table loading');
  const tableMotion = pathMotion(table);
  assert(angularError(tableMotion.rotation, -90) <= .01 && Math.abs(tableMotion.sweep - .25) <= .001);
  assert(maxDelta(ringPixel(still, table, tableRadius, -45), ringPixel(still, table, tableRadius, 90)) > 10);
  const synthetic = pixels(native('synthetic'));
  for (const row of synthetic.arcs.filter(row => row.name !== 'table-pending')) {
    const radius = (row.width - 2) / 2;
    assert(maxDelta(ringPixel(synthetic, row, radius, -45), [226, 39, 91]) <= 8, row.name + ' synthetic ButtonText');
    assert(maxDelta(ringPixel(synthetic, row, radius, 90), [30, 115, 172]) <= 8, row.name + ' synthetic Canvas');
  }
  const hidden = pixels(native('hidden'));
  for (const id of ['regular-button-s', 'regular-action-xs']) {
    const row = still.arcs.find(row => row.name === id + '-pending');
    assert(captionDelta(hidden, row) >= 30, density + '/' + id + ' caption before the reveal');
  }
  let previous = still;
  for (const [name, browserName, running] of paletteTransitions) {
    const frame = pixels(native(name));
    const controls = chromium.frames[browserName].controls;
    assert.equal(controls.length, 27, 'Reference covers each palette, family and size.');
    assert.deepEqual(frame.arcs.map(row => row.name).sort(),
      [...controls.map(control => control.id + '-pending'), 'table-pending'].sort(),
      density + '/' + name + ' retains all named progress nodes');
    assert.equal(frame.focus, 'regular-button-s', name + ' retains focus');
    assert.equal(frame.activations, 1, name + ' retains activation count');
    assert(frame.animationMs > previous.animationMs && frame.ms > previous.ms, name + ' keeps the pending clock');
    previous = frame;
    const expectedPhase = running ? motion(frame.animationMs) : {rotation: -90, sweep: .25};
    const metrics = {controls: 0, minContrast: 255, maxPaintDelta: 0, maxCaptionDelta: 0, animationMs: frame.animationMs};
    for (const {id, svg, circles: [, track, ink]} of controls) {
      const label = density + '/' + name + '/' + id;
      const row = frame.arcs.find(arc => arc.name === id + '-pending');
      const explicit = name === 'caller-palette' && id === 'regular-button-s';
      const restored = name === 'restored-running';
      const forced = explicit || restored;
      verifyRadius(row, svg.width, 2, forced ? 1 : 2, label);
      const observed = pathMotion(row);
      assert(angularError(observed.rotation, expectedPhase.rotation) <= .05
        && Math.abs(observed.sweep - expectedPhase.sweep) <= .0005, label + ' uses the existing pending phase');

      const backdrop = pixel(frame, ...center(row));
      const expectedTrack = explicit ? [32, 92, 136] : restored ? [30, 115, 172] : over(color(track.stroke), backdrop);
      const expectedInk = explicit ? [236, 107, 37] : restored ? [226, 39, 91] : over(color(ink.stroke), expectedTrack);
      const radius = (row.width - row.stroke) / 2;
      const middle = observed.rotation + 180 * observed.sweep;
      const gap = middle + 180;
      const arcError = centerlineError(frame, row, radius, middle, expectedInk);
      // Probe several points inside the gap to resolve the 1px track between antialiased edges.
      const gapOffsets = forced ? [-15, -7.5, 0, 7.5, 15] : [0];
      const gapError = Math.min(...gapOffsets.map(offset =>
        centerlineError(frame, row, radius, gap + offset, expectedTrack)));
      assert(arcError <= (forced || id.startsWith('regular') ? 12 : 20),
        label + ' paints the expected arc (delta ' + arcError + ')');
      assert(gapError <= (forced ? 18 : 12), label + ' paints the expected track (delta ' + gapError + ')');
      const contrast = maxDelta(ringPixel(frame, row, radius, middle), ringPixel(frame, row, radius, gap));
      assert(contrast >= 25, label + ' has visible progress (arc versus gap RGB delta ' + contrast + ')');
      const caption = captionDelta(frame, row);
      assert(caption <= 2, label + ' hides the caption without hiding progress (inner RGB delta ' + caption + ')');
      metrics.controls++;
      metrics.minContrast = Math.min(metrics.minContrast, contrast);
      metrics.maxPaintDelta = Math.max(metrics.maxPaintDelta, arcError, gapError);
      metrics.maxCaptionDelta = Math.max(metrics.maxCaptionDelta, caption);
    }
    report.paletteTransitions[name] = metrics;
  }
  const reduced = chromium.frames['motion-pref'];
  assert(reduced.controls.every(control => control.durations.length === 2), 'Chromium retains its CSS animations with reduced-motion media.');
  results.push(report);
}

console.log(JSON.stringify(results, null, 2));
