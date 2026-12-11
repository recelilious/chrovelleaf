import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const folder = process.argv[2];
assert(folder, 'Pass the directory containing the native and Chromium captures');
const referenceFolder = process.argv[3] ?? folder;
const file = name => readFileSync(join(folder, name));
const referenceFile = name => readFileSync(join(referenceFolder, name));
const reference = JSON.parse(referenceFile('reference-indicators.json'));
const profileFilter = process.argv[4];
if (profileFilter) assert(Object.hasOwn(reference.profiles, profileFilter), `Unknown profile ${profileFilter}`);
const origins = new Map(file('native-origins.tsv').toString().trim().split(/\r?\n/).map(line => {
  const [id, x, y] = line.split('\t');
  return [id, [Number(x), Number(y)]];
}));

function pixels(data, width, channels) {
  return (x, y) => {
    const offset = (Math.floor(y) * width + Math.floor(x)) * channels;
    return [data[offset], data[offset + 1], data[offset + 2]];
  };
}

function png(name) {
  const image = PNG.sync.read(referenceFile(name));
  if (reference.viewport) {
    assert.deepEqual([image.width, image.height], [reference.viewport.width, reference.viewport.height]);
  }
  return pixels(image.data, image.width, 4);
}

function ppm(name) {
  const bytes = file(name);
  const header = /^P6\n(\d+) (\d+)\n255\n/.exec(bytes.subarray(0, 100).toString('ascii'));
  assert(header);
  const width = Number(header[1]);
  const height = Number(header[2]);
  assert.equal(bytes.length, header[0].length + width * height * 3, 'Complete PPM viewport');
  for (const [x, y] of origins.values()) {
    assert(x >= 0 && y >= 0 && x + 208 <= width && y + 92 <= height, 'Case is inside the captured viewport');
  }
  return pixels(bytes.subarray(header[0].length), width, 3);
}

function blend(color, base, alpha) {
  return base.map((channel, index) => Math.round(alpha * color[index] + (1 - alpha) * channel));
}

function rendered(css, base) {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(css);
  if (rgb) return rgb.slice(1).map(Number);
  const overlay = /^lch\((0|100) 0 0(?: \/ ([\d.]+))?\)$/.exec(css);
  assert(overlay, `Expected an sRGB color or a static overlay, received ${css}`);
  const channel = Number(overlay[1]) === 100 ? 255 : 0;
  return blend([channel, channel, channel], base, Number(overlay[2] ?? 1));
}

const distance = (a, b) => Math.max(...a.map((channel, i) => Math.abs(channel - b[i])));
const near = (pixel, color, tolerance) => distance(pixel, color) <= tolerance;
const syntheticPalette = {
  // Match the named roles of the independent host snapshot in the example.
  canvas: [235, 246, 220], text: [45, 18, 91], face: [246, 213, 172], ink: [9, 85, 112]
};

function contrast(foreground, background) {
  const luminance = color => color.map(channel => channel / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
  const values = [luminance(foreground), luminance(background)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

function labelInk(read, [ox, oy], label, backdrop, inspectHeight) {
  const [x, y, width, height] = label.rect;
  const fontLine = /\/ ([\d.]+)px/.exec(label.font);
  const color = rendered(label.color, backdrop);
  const line = fontLine ? Number(fontLine[1]) : height;
  let ink = 0;
  let lines = 0;
  let left = Infinity;
  let right = -1;
  let top = Infinity;
  let bottomInk = -1;
  const runs = [];
  let lastPaintedRow = -10;
  const bottom = inspectHeight ?? Math.ceil(y + Math.min(height, line));
  for (let py = Math.max(0, Math.floor(y) - 2); py < bottom; py++) {
    let rowInk = 0;
    let rowLeft = Infinity;
    let rowRight = -1;
    for (let px = Math.max(0, Math.floor(x) - 5); px < Math.ceil(x + width); px++) {
      if (near(read(ox + px, oy + py), color, 42)) {
        rowInk++;
        left = Math.min(left, px);
        right = Math.max(right, px);
        top = Math.min(top, py);
        bottomInk = py;
        rowLeft = Math.min(rowLeft, px);
        rowRight = Math.max(rowRight, px);
      }
    }
    ink += rowInk;
    if (rowInk >= 2) {
      if (py - lastPaintedRow > 4) {
        lines++;
        runs.push([rowLeft, py, rowRight, py]);
      } else {
        const run = runs.at(-1);
        run[0] = Math.min(run[0], rowLeft);
        run[2] = Math.max(run[2], rowRight);
        run[3] = py;
      }
      lastPaintedRow = py;
    }
  }
  return {ink, lines, bounds: ink ? [left, top, right, bottomInk] : null, runs};
}

function scanBar(read, origin, example, trackColor, fillColor, native = false) {
  const {track: [, y, , height], size: [width, heightWithLabels]} = example;
  const [ox, oy] = origin;
  const scan = (axis, start, end, fixed, matches) => {
    const hits = [];
    for (let position = start; position < end; position++) {
      const pixel = axis === 'x' ? read(ox + position, oy + fixed) : read(ox + fixed, oy + position);
      if (matches(pixel)) hits.push(position);
    }
    return hits;
  };
  const filled = p => near(p, fillColor, 14);
  const inTrack = p => filled(p) || near(p, trackColor, 14);
  function longestRun(row) {
    let longest = [];
    let run = [];
    for (const x of scan('x', 0, width, row, inTrack)) {
      if (run.length && x - run.at(-1) > 2) run = [];
      run.push(x);
      if (run.length > longest.length) longest = run;
    }
    return longest;
  }
  // Subpixel glyph edges can coincide with the track gray. Search for the
  // longest horizontal run near the expected track and measure its offset.
  const firstRow = Math.max(0, Math.floor(y) - (native ? 10 : 1));
  const endRow = Math.min(Math.ceil(heightWithLabels) + (native ? 4 : 0),
    Math.ceil(y + height) + (native ? 6 : 0));
  const expectedCenter = y + height / 2;
  const rows = Array.from({length: endRow - firstRow}, (_, i) => firstRow + i)
    .sort((a, b) => Math.abs(a - expectedCenter) - Math.abs(b - expectedCenter));
  let center = expectedCenter;
  let track = [];
  for (const row of rows) {
    const candidate = longestRun(row);
    if (candidate.length > track.length) {
      center = row;
      track = candidate;
    }
  }
  const fill = track.filter(x => filled(read(ox + x, oy + center)));
  const vertical = [0.25, 0.5, 0.75].map(fraction => {
    const x = track[0] + fraction * (track.at(-1) - track[0]);
    const hits = scan('y', firstRow, endRow, x, inTrack);
    let top = center;
    let bottom = center;
    while (hits.includes(top - 1)) top--;
    while (hits.includes(bottom + 1)) bottom++;
    return {top, thickness: hits.includes(center) ? bottom - top + 1 : 0};
  }).sort((a, b) => b.thickness - a.thickness)[0];
  return {track: track.length, start: track[0], fill: fill.length, fillStart: fill[0], ...vertical};
}

function scanOutlinedBar(read, [ox, oy], example, trackColor, ink, backdrop, label) {
  const [x, y, width, height] = example.track;
  const pixel = (x, y) => read(ox + x, oy + y);
  const containsInk = (x, y) => distance(pixel(x, y), ink) <= distance(ink, backdrop) * 0.62
    && distance(pixel(x, y), ink) < distance(pixel(x, y), trackColor) * 1.35;
  const side = width < example.size[0] - 8;
  const left = Math.max(-2, Math.floor(x) - (side ? 14 : 2));
  const right = Math.min(Math.ceil(example.size[0]) + 1, Math.ceil(x + width) + (side ? 14 : 1));
  const edge = row => {
    let start = left;
    let best = {start, length: 0};
    for (let px = left; px <= right; px++) {
      if (!containsInk(px, row)) {
        start = px + 1;
      } else if (px - start + 1 > best.length) {
        best = {start, length: px - start + 1};
      }
    }
    return best;
  };
  let best;
  for (let top = Math.floor(y) - 6; top <= Math.ceil(y) + 4; top++) {
    for (const thickness of new Set([Math.floor(height), Math.ceil(height)])) {
      const upper = edge(top);
      const lower = edge(top + thickness + 1);
      const score = Math.min(upper.length, lower.length);
      if (!best || score > best.score) best = {upper, lower, score, top, thickness};
    }
  }
  const {upper, lower, score, top, thickness} = best;
  assert(score >= width - (side ? 14 : 0) - height - 5 && score >= 3, `${label} upper/lower outline: ${score}`);
  const middle = top + 1 + Math.floor(thickness / 2);
  // The top and bottom runs end where the rounded caps begin. Search across
  // the cap width for their exterior sides on the center row.
  const start = Math.min(upper.start, lower.start);
  const end = Math.max(upper.start + upper.length, lower.start + lower.length) - 1;
  const reach = Math.ceil(height / 2) + 1;
  const edges = Array.from({length: 2 * reach + 1}, (_, i) => i - reach);
  const first = edges.map(offset => start + offset).find(px => containsInk(px, middle));
  const last = edges.map(offset => end - offset).find(px => containsInk(px, middle));
  assert(first !== undefined && last !== undefined && first < last, `${label} missing rounded end outlines`);
  // Ignore the outline's one exterior pixel; cap antialiasing can share
  // the adjacent pixel with the foreground.
  const interior = Array.from({length: last - first - 1}, (_, i) => first + i + 1);
  const filled = interior.filter(px => near(pixel(px, middle), ink, 45));
  const track = interior.filter(px => near(pixel(px, middle), trackColor, 14));
  assert(interior.length - filled.length - track.length <= 6, `${label} unexpected color inside track`);
  for (const px of [first - 2, last + 2]) {
    assert(near(pixel(px, middle), backdrop, 14), `${label} fill escaped the rounded track`);
  }
  return {track: interior.length, start: first + 1, fill: filled.length, fillStart: filled[0],
    top: top + 1, thickness, outline: score, face: track.length};
}

function scanOutlinedCircle(read, [ox, oy], empty, [ex, ey], example, ink, backdrop) {
  const [diameter] = example.size;
  const center = diameter / 2;
  const radius = center - parseFloat(example.stroke) / 2;
  const contrast = distance(ink, backdrop);
  const filled = [];
  for (let i = 0; i < 72; i++) {
    const angle = i * Math.PI / 36;
    filled.push([0, -0.32, 0.32].some(offset => {
      const x = center + (radius + offset) * Math.sin(angle);
      const y = center - (radius + offset) * Math.cos(angle);
      const pixel = read(ox + x, oy + y);
      return distance(pixel, backdrop) - distance(empty(ex + x, ey + y), backdrop) > contrast * 0.27;
    }));
  }
  let outline = 0;
  for (let y = 0; y < diameter; y++) {
    for (let x = 0; x < diameter; x++) {
      const depth = distance(read(ox + x, oy + y), backdrop) / contrast;
      const radial = Math.hypot(x + 0.5 - center, y + 0.5 - center);
      if (Math.abs(radial - radius) <= parseFloat(example.stroke) / 2 + 1) outline += depth;
    }
  }
  return {filled, outline};
}

function omitOutline(read, [ox, oy], band, backdrop) {
  if (!band) return read;
  return (x, y) => {
    const dx = Math.floor(x) - Math.floor(ox);
    const dy = Math.floor(y) - Math.floor(oy);
    return dx >= band.start - 1 && dx <= band.start + band.track
      && dy >= band.top - 1 && dy <= band.top + band.thickness ? backdrop : read(x, y);
  };
}

function scanCircle(read, origin, example, trackColor, fillColor, backdrop) {
  const [diameter] = example.size;
  const width = Number.parseFloat(example.stroke);
  const radius = diameter / 2 - width / 2;
  const [ox, oy] = origin;
  const filled = [];
  const coverage = [];
  for (let i = 0; i < 72; i++) {
    const angle = i * Math.PI / 36;
    const sample = [0, -0.24, 0.24].map(offset => read(
      ox + diameter / 2 + (radius + offset) * Math.sin(angle),
      oy + diameter / 2 - (radius + offset) * Math.cos(angle)
    ));
    filled.push(sample.some(p => near(p, fillColor, 70) && distance(p, fillColor) < distance(p, trackColor)));
    coverage.push(sample.some(p => !near(p, backdrop, 10)));
  }
  const thickness = [];
  for (const [sx, sy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    let count = 0;
    for (let offset = -4; offset <= 4; offset++) {
      const x = diameter / 2 + (radius + offset) * sx;
      const y = diameter / 2 + (radius + offset) * sy;
      if (x < 0 || y < 0 || x >= diameter || y >= diameter) continue;
      const pixel = read(ox + x, oy + y);
      if (!near(pixel, backdrop, 12)) count++;
    }
    thickness.push(count);
  }
  return {filled, coverage: coverage.filter(Boolean).length, thickness};
}

const results = {};
const states = [];

function compareValueOverflow(profile, cases) {
  const browser = png(`reference-${profile}-0.png`);
  const native = ppm(`native-${profile}-0.ppm`);
  const white = [255, 255, 255];
  const summary = {states: 0, browserOverflow: 0, wrappedValues: 0, maxTrackWidthDelta: 0,
    maxTrackStartDelta: 0, maxTrackTopDelta: 0, maxValueFirstRowDelta: 0, maxValueInlineStartDelta: 0};
  for (const [id, [example]] of Object.entries(cases)) {
    const key = `${profile}/${id}`;
    const position = origins.get(id);
    assert(position, `${key} missing native origin`);
    const [ox, oy] = position;
    const [width] = example.size;
    const [, layout, direction, form] = id.split('-');
    const side = layout === 'side';
    const rtl = direction === 'rtl';
    const [label, value] = example.labels;
    const [trackX, trackY, trackWidth, trackHeight] = example.track;
    const physicalOverflow = ([x, , w]) => Math.max(-x, x + w - width, 0);
    const browserValueOverflow = Math.max(...value.boxes.map(physicalOverflow));
    const browserTrackOverflow = physicalOverflow(example.track);
    const wantedTrack = side ? example : {...example, track: [0, trackY, width, trackHeight]};
    const paint = scanBar(native, position, wantedTrack, rendered(example.trackColor, white),
      rendered(example.fillColor, white), true);
    assert(paint.track > 0 && paint.start >= 0 && paint.start + paint.track <= width, `${key} track containment`);
    const dx = Math.abs(paint.start - (side ? trackX : 0));
    const dw = Math.abs(paint.track - (side ? trackWidth : width));
    const dy = Math.abs(paint.top - trackY);
    assert(dx <= 3 && dw <= 3 && dy <= 5, `${key} native track: ${JSON.stringify(paint)} vs ${wantedTrack.track}`);

    // Check the adjoining gutter as well as the logical viewport inside the sample.
    for (let y = 0; y < 84; y++) {
      for (let x = -6; x < 214; x++) {
        if (x < 0 || x >= width) assert(near(native(ox + x, oy + y), white, 5), `${key} ink escaped at ${x},${y}`);
      }
    }
    const labelWidth = Math.ceil(label.boxes[0][2]) + 2;
    const labelX = rtl ? width - labelWidth : 0;
    const valueStart = rtl ? 0 : side ? paint.start + paint.track + 10 : labelWidth + 10;
    const valueEnd = rtl ? side ? paint.start - 10 : width - labelWidth - 10 : width;
    const valueProbe = {...value, rect: [valueStart, 0, valueEnd - valueStart, value.rect[3]]};
    const bottom = side ? 84 : paint.top - 2;
    const nativeLabel = labelInk(native, position, {...label, rect: [labelX, 0, labelWidth, label.rect[3]]}, white, bottom);
    const nativeValue = labelInk(native, position, valueProbe, white, bottom);
    assert(nativeLabel.lines === 1 && nativeLabel.ink >= 3, `${key} the label must remain visible beside the value`);
    const labelInset = rtl ? width - 1 - nativeLabel.bounds[2] : nativeLabel.bounds[0];
    assert(labelInset <= 4, `${key} primary label missing at inline start: ${nativeLabel.bounds}`);
    assert(nativeValue.ink >= 3 && nativeValue.lines === value.lines,
      `${key} native value lines ${nativeValue.lines}, Chromium ${value.lines}`);
    const browserValue = labelInk(browser, example.origin, value, white,
      Math.ceil(value.rect[1] + value.rect[3]));
    const firstRowDelta = Math.abs(nativeValue.runs[0][1] - browserValue.runs[0]?.[1]);
    let inlineStartDelta = null;
    if (browserValueOverflow < 0.5) {
      const edge = rtl ? 2 : 0;
      // The browser can rasterize one glyph row as several disconnected runs.
      // Group its ink with the line boxes read from the same DOM case.
      const centers = [...new Set(value.boxes.map(([, y, , h]) => y + h / 2))].sort((a, b) => a - b);
      const rows = centers.map(() => []);
      for (const run of browserValue.runs) {
        const center = (run[1] + run[3]) / 2;
        const closest = centers.reduce((a, b, i) => Math.abs(center - b) < Math.abs(center - centers[a]) ? i : a, 0);
        rows[closest].push(run[edge]);
      }
      const b = nativeValue.runs.filter(run => run[3] - run[1] >= 3);
      assert(rows.every(row => row.length > 0) && b.length === value.lines,
        `${key} value raster rows: ${JSON.stringify(browserValue.runs)} vs ${JSON.stringify(nativeValue.runs)}`);
      const a = rows.map(row => rtl ? Math.max(...row) : Math.min(...row));
      inlineStartDelta = Math.max(...a.map((start, i) => Math.abs(start - b[i][edge])));
      assert(firstRowDelta <= 5 && inlineStartDelta <= 5, `${key} value alignment: ${firstRowDelta}/${inlineStartDelta}`);
    }
    if (form === 'long' && browserValueOverflow > 2) {
      assert(nativeValue.bounds[2] - nativeValue.bounds[0] < value.boxes[0][2] - 2, `${key} clipped one-line value`);
    }
    states.push({profile, id, browserValueOverflow, browserTrackOverflow, browserValue: value,
      nativeValue: nativeValue.runs, nativeLabel: nativeLabel.runs, nativeTrack: paint,
      trackWidthDelta: dw, trackStartDelta: dx, trackTopDelta: dy, labelInset, firstRowDelta, inlineStartDelta});
    summary.states++;
    summary.browserOverflow += Number(browserValueOverflow > 0.5 || browserTrackOverflow > 0.5);
    summary.wrappedValues += Number(value.lines > 1);
    summary.maxTrackWidthDelta = Math.max(summary.maxTrackWidthDelta, dw);
    summary.maxTrackStartDelta = Math.max(summary.maxTrackStartDelta, dx);
    summary.maxTrackTopDelta = Math.max(summary.maxTrackTopDelta, dy);
    if (inlineStartDelta !== null) {
      summary.maxValueFirstRowDelta = Math.max(summary.maxValueFirstRowDelta, firstRowDelta);
      summary.maxValueInlineStartDelta = Math.max(summary.maxValueInlineStartDelta, inlineStartDelta);
    }
  }
  return summary;
}

for (const [profile, {cases, palette, reflow}] of Object.entries(reference.profiles)) {
  if (profileFilter && profile !== profileFilter) continue;
  if (reflow) {
    results[profile] = compareValueOverflow(profile, cases);
    continue;
  }
  const summary = {linearSamples: 0, circleSamples: 0, labelsCompared: 0, maxLinearTrackWidthDelta: 0,
    maxLinearFillWidthDelta: 0, maxLinearStrokeDelta: 0, maxLinearVerticalOffset: 0,
    maxCircleAngularSampleDelta: 0};
  const emptyBrowser = palette && png(`reference-${profile}-0.png`);
  const emptyNative = palette && ppm(`native-${profile}-0.ppm`);
  const synthetic = palette && new Map([300, 500].map(phase => [phase, ppm(`native-${profile}-synthetic-${phase}.ppm`)]));
  if (palette) {
    summary.labelContrast = +contrast(rendered(palette.CanvasText), rendered(palette.Canvas)).toFixed(2);
    summary.syntheticLabelContrast = +contrast(syntheticPalette.text, syntheticPalette.canvas).toFixed(2);
    assert(summary.labelContrast >= 4.5 && summary.syntheticLabelContrast >= 4.5, `${profile} label and value contrast`);
    summary.syntheticSamples = 0;
  } else {
    summary.maxCircleStrokeDelta = 0;
  }
  for (const phase of [0, 150, 300, 500, 750, 999, 1000, 1300]) {
    const native = ppm(`native-${profile}-${phase}.ppm`);
    const browser = png(`reference-${profile}-${phase}.png`);
    for (const [name, examples] of Object.entries(cases)) {
      for (const [index, example] of examples.entries()) {
        const id = examples.length > 1 ? `${name}-${index}` : name;
        if (phase !== 0 && !example.duration.length) continue;
        const position = origins.get(id);
        assert(position, `Missing native case ${id}`);
        const shade = /^(white|auto-dark)$/.test(name) ? 34 : /^(black|auto-light)$/.test(name) ? 238
          : profile === 'dark' ? 17 : 255;
        const backdrop = palette ? rendered(palette.Canvas) : [shade, shade, shade];
        const track = rendered(example.trackColor, backdrop);
        const fill = rendered(example.fillColor, track);
        const label = `${profile}/${id}/${phase}ms`;
        const syntheticFrame = synthetic && (example.duration.length ? synthetic.get(phase) : synthetic.get(300));
        if (syntheticFrame) {
          assert.deepEqual(syntheticFrame(position[0] + 207, position[1] + 91), syntheticPalette.canvas, `${label} synthetic Canvas`);
          summary.syntheticSamples++;
        }
        const browserBand = palette && !example.stroke
          ? scanOutlinedBar(browser, example.origin, example, track, fill, backdrop, `${label}/Chromium`) : null;
        const nativeBand = palette && !example.stroke
          ? scanOutlinedBar(native, position, example, track, fill, backdrop, `${label}/native`) : null;
        const syntheticBand = syntheticFrame && !example.stroke
          ? scanOutlinedBar(syntheticFrame, position, example, syntheticPalette.face, syntheticPalette.ink,
            syntheticPalette.canvas, `${label}/synthetic`) : null;
        if (syntheticBand) {
          assert(Math.abs(syntheticBand.track - nativeBand.track) <= 2 && Math.abs(syntheticBand.fill - nativeBand.fill) <= 2
            && syntheticBand.top === nativeBand.top && syntheticBand.thickness === nativeBand.thickness,
          `${label} synthetic outline and fill geometry: ${JSON.stringify(syntheticBand)} vs ${JSON.stringify(nativeBand)}`);
          if (nativeBand.fill < nativeBand.track - 6) assert(syntheticBand.face > 0, `${label} missing synthetic ButtonFace`);
        }
        if (phase === 0) {
          const browserText = omitOutline(browser, example.origin, browserBand, backdrop);
          const nativeText = omitOutline(native, position, nativeBand, backdrop);
          for (const [i, text] of example.labels.entries()) {
            const meterValue = i === 1 && ['meter-narrow', 'meter-wrap-rtl'].includes(name);
            const wrappedTop = ['bar-narrow-top', 'bar-wrap2-rtl', 'bar-wrap3-top', 'bar-wrap3-rtl'].includes(name);
            const narrowBarLabel = i === 0 && (wrappedTop || name === 'bar-narrow-rtl');
            const clippedLabel = i === 0 && name === 'bar-long-token';
            const wrapProbe = meterValue || narrowBarLabel;
            const browserBottom = wrapProbe ? Math.ceil(text.rect[1] + text.rect[3]) : undefined;
            const a = labelInk(browserText, example.origin, text, backdrop, browserBottom);
            const nativeBottom = wrapProbe ? 91 : clippedLabel ? Math.floor(example.track[1]) - 1 : undefined;
            const b = labelInk(nativeText, position, text, backdrop, nativeBottom);
            assert(a.ink >= 3 && b.ink >= 3, `${label} missing label ink for ${text.text}: ${a.ink}/${b.ink}`);
            if (syntheticBand) {
              const syntheticInk = labelInk(omitOutline(syntheticFrame, position, syntheticBand, syntheticPalette.canvas),
                position, {...text, color: `rgb(${syntheticPalette.text.join(', ')})`}, syntheticPalette.canvas, nativeBottom);
              assert(syntheticInk.ink >= 3, `${label} missing synthetic CanvasText for ${text.text}`);
            }
            if (wrapProbe) {
              assert.equal(b.lines, text.lines, `${label} narrow text lines for ${text.text}`);
            }
            if (narrowBarLabel && wrappedTop && !palette) {
              const browserLines = a.runs.filter(run => run[3] - run[1] >= 3);
              const nativeLines = b.runs.filter(run => run[3] - run[1] >= 3);
              assert.equal(browserLines.length, text.lines, `${label} Chromium text rows`);
              assert.equal(nativeLines.length, text.lines, `${label} native text rows`);
              for (const [line, run] of nativeLines.entries()) {
                assert(Math.abs(run[1] - browserLines[line][1]) <= 3,
                  `${label} label row ${line + 1} offset: ${run[1]} vs ${browserLines[line][1]}`);
              }
            }
            if (clippedLabel) {
              const columnEnd = text.rect[0] + text.rect[2];
              const [textStart, , textWidth] = text.boxes[0];
              assert(textStart + textWidth > columnEnd, `${label} expected Chromium overflow`);
              assert.equal(b.lines, 1, `${label} keeps the native label on one line`);
              const gapWidth = example.labels[1].rect[0] - columnEnd;
              const gap = {...text, rect: [columnEnd + 8, 0, gapWidth - 10, text.rect[3]]};
              assert.equal(labelInk(nativeText, position, gap, backdrop, nativeBottom).ink, 0,
                `${label} keeps native text out of the column gap`);
            }
            const baselineCase = wrappedTop || ['bar-S', 'bar-M', 'bar-L', 'bar-XL', 'bar-side',
              'bar-side-rtl', 'meter-narrow', 'meter-wrap-rtl', 'bar-narrow-rtl', 'bar-single-rtl'].includes(name);
            const firstInkOffset = b.runs[0]?.[1] - a.runs[0]?.[1];
            if (baselineCase) {
              assert(Math.abs(firstInkOffset) <= 5, `${label} first text row offset for ${text.text}: ${firstInkOffset}`);
            }
            if (meterValue && text.lines > 1) {
              const inlineStart = text.rect[0] === 0 ? 2 : 0;
              // A separated dot from a thresholded glyph is not another text line.
              const browserLines = a.runs.filter(run => run[3] - run[1] >= 3);
              const nativeLines = b.runs.filter(run => run[3] - run[1] >= 3);
              assert.equal(browserLines.length, text.lines, `${label} visible Chromium value lines`);
              assert.equal(nativeLines.length, text.lines, `${label} visible native value lines`);
              for (const [line, run] of nativeLines.entries()) {
                const edgeDelta = Math.abs(run[inlineStart] - browserLines[line][inlineStart]);
                assert(edgeDelta <= 5,
                  `${label} wrapped value line ${line + 1} inline-start delta: ${edgeDelta} (${browserLines[line]} vs ${run})`);
              }
            }
            states.push({profile, id, phase, labelIndex: i, browserTextLines: text.lines, nativeTextLines: b.lines,
              browserBaseline: text.baseline, baselineMethod: text.baselineMethod, firstInkOffset,
              browserInkBounds: a.bounds, nativeInkBounds: b.bounds, chromiumLines: a.runs, nativeLines: b.runs});
            summary.labelsCompared++;
          }
        }

        if (palette && example.stroke) {
          const zero = Object.keys(cases).find(key => /^circle-[SML]-0$/.test(key)
            && cases[key][0].size[0] === example.size[0]);
          assert(zero, `${label} missing empty circle of the same size`);
          const a = scanOutlinedCircle(browser, example.origin, emptyBrowser, cases[zero][0].origin, example, fill, backdrop);
          const b = scanOutlinedCircle(native, position, emptyNative, origins.get(zero), example, fill, backdrop);
          const circumference = Math.PI * (example.size[0] - parseFloat(example.stroke));
          const mismatch = a.filled.filter((hit, i) => hit !== b.filled[i]).length;
          const outline = Math.abs(a.outline - b.outline) / circumference;
          assert(a.outline > example.size[0] && b.outline > example.size[0], `${label} missing painted circle outline`);
          assert(outline <= 0.25 && mismatch <= 7,
            `${label} outlined circle coverage and angular delta: ${outline.toFixed(2)}/${mismatch}`);
          if (example.value === '100') {
            assert(a.filled.filter(Boolean).length >= 70 && b.filled.filter(Boolean).length >= 70,
              `${label} endpoint coverage`);
          }
          if (syntheticFrame) {
            const c = scanOutlinedCircle(syntheticFrame, position, synthetic.get(300), origins.get(zero), example,
              syntheticPalette.ink, syntheticPalette.canvas);
            assert(Math.abs(c.outline - b.outline) / circumference <= 0.18
              && c.filled.filter((hit, i) => hit !== b.filled[i]).length <= 3, `${label} synthetic circle colors and coverage`);
          }
          summary.circleSamples++;
          summary.maxCircleAngularSampleDelta = Math.max(summary.maxCircleAngularSampleDelta, mismatch);
          summary.maxCircleEquivalentStrokeDelta = Math.max(summary.maxCircleEquivalentStrokeDelta ?? 0, +outline.toFixed(2));
          states.push({profile, id, phase, angularMismatch: mismatch, chromiumOutlineInk: a.outline, nativeOutlineInk: b.outline});
        } else if (example.stroke) {
          const a = scanCircle(browser, example.origin, example, track, fill, backdrop);
          const b = scanCircle(native, position, example, track, fill, backdrop);
          const mismatch = a.filled.filter((hit, i) => hit !== b.filled[i]).length;
          const stroke = Math.max(...a.thickness.map((n, i) => Math.abs(n - b.thickness[i])));
          states.push({profile, id, phase, angularMismatch: mismatch,
            chromiumStroke: a.thickness, nativeStroke: b.thickness});
          summary.circleSamples++;
          summary.maxCircleAngularSampleDelta = Math.max(summary.maxCircleAngularSampleDelta, mismatch);
          summary.maxCircleStrokeDelta = Math.max(summary.maxCircleStrokeDelta, stroke);
          assert(a.coverage >= 70 && b.coverage >= 70, `${label} circle track coverage: ${a.coverage} vs ${b.coverage}`);
          assert(mismatch <= 7 && stroke <= 2, `${label} circle angular/stroke delta: ${mismatch}/${stroke}`);
        } else {
          const a = browserBand ?? scanBar(browser, example.origin, example, track, fill);
          const b = nativeBand ?? scanBar(native, position, example, track, fill, true);
          const trackDelta = Math.abs(a.track - b.track);
          const fillDelta = Math.abs(a.fill - b.fill);
          const strokeDelta = Math.abs(a.thickness - b.thickness);
          const verticalOffset = Math.abs(a.top - b.top);
          states.push({profile, id, phase, chromium: a, native: b});
          summary.linearSamples++;
          summary.maxLinearTrackWidthDelta = Math.max(summary.maxLinearTrackWidthDelta, trackDelta);
          summary.maxLinearFillWidthDelta = Math.max(summary.maxLinearFillWidthDelta, fillDelta);
          summary.maxLinearStrokeDelta = Math.max(summary.maxLinearStrokeDelta, strokeDelta);
          summary.maxLinearVerticalOffset = Math.max(summary.maxLinearVerticalOffset, verticalOffset);
          const side = a.track < example.size[0] - 8;
          const tolerance = side ? 14 : 3;
          const startDelta = a.fill && b.fill ? Math.abs(a.fillStart - b.fillStart) : 0;
          const wrappedTop = example.labels[0]?.lines > 1 && !side;
          const verticalTolerance = wrappedTop ? 3 : 5;
          assert(a.track > 0 && b.track > 0 && trackDelta <= tolerance &&
            fillDelta <= tolerance && strokeDelta <= 2 && startDelta <= tolerance && verticalOffset <= verticalTolerance,
          `${label} linear pixel geometry: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
        }
      }
    }
  }
  results[profile] = summary;
}

writeFileSync(join(folder, 'indicator-comparison.json'), JSON.stringify({summary: results, states}, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
