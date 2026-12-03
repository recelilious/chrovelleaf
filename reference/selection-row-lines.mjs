import assert from 'node:assert/strict';

// Paint-band centers in logical pixels from the native Arial fixture at a4a49b2.
// Profiles share the vertical bands across direction, theme and renderer scale.
// The semantic part order matches the browser fixture. The native and browser
// line counts differ where the two renderers wrap the same text differently.
const lines = {
  'fine-144': {
    checkbox: {label: [17, 33, 51], help: [83, 99]},
    switch: {label: [16, 33, 51], help: [82, 100]},
    radio: {label: [17, 34, 52], help: [69]},
    'checkbox-group': {caption: [16, 33], label: [65, 83, 99], 'item-help': [117, 135],
      second: [164, 184], 'group-help': [213, 231, 248]},
    'radio-group': {caption: [16, 33], label: [66, 83], 'item-help': [102, 118],
      second: [148, 165], 'group-help': [196, 213, 231]},
  },
  'fine-208': {
    checkbox: {label: [16, 33], help: [66, 82]},
    switch: {label: [16, 34], help: [65, 83]},
    radio: {label: [17, 33], help: [53, 70]},
    'checkbox-group': {caption: [16, 33], label: [65], 'item-help': [84, 99],
      second: [131], 'group-help': [162, 178]},
    'radio-group': {caption: [16, 33], label: [66, 84], 'item-help': [102, 118],
      second: [148, 166], 'group-help': [196, 214]},
  },
  'coarse-144': {
    checkbox: {label: [20, 41, 65, 82], help: [125, 145, 167]},
    switch: {label: [19, 40, 63, 84], help: [123, 145, 167, 190]},
    radio: {label: [20, 41, 61], help: [84, 101, 119]},
    'checkbox-group': {caption: [18, 40, 62], label: [101, 123, 146], 'item-help': [166, 185, 202],
      second: [240, 264], 'group-help': [302, 323, 345]},
    'radio-group': {caption: [20, 41, 62], label: [103, 123, 148], 'item-help': [167, 184, 202],
      second: [239, 262, 286], 'group-help': [323, 344, 365, 387, 410]},
  },
  'coarse-208': {
    checkbox: {label: [20, 41], help: [82, 102]},
    switch: {label: [18, 41, 64], help: [102, 125]},
    radio: {label: [20, 41], help: [63, 81]},
    'checkbox-group': {caption: [18, 41], label: [82, 102], 'item-help': [125, 143],
      second: [181], 'group-help': [220, 242]},
    'radio-group': {caption: [20, 41], label: [82, 105], 'item-help': [125, 143],
      second: [181, 204], 'group-help': [242, 263, 286]},
  },
};

function measureLine(image, start, end, center, scale, coarse) {
  const {data, width, height} = image;
  const halfBand = coarse ? 6 : 5;
  let left = width;
  let right = 0;
  let pixels = 0;
  let scanlines = 0;
  for (let y = Math.max(0, (center - halfBand) * scale);
       y < Math.min(height, (center + halfBand + 1) * scale); y++) {
    let rowPixels = 0;
    for (let x = start; x < end; x++) {
      const offset = (y * width + x) * 4;
      const contrast = Math.max(Math.abs(data[offset] - data[0]), Math.abs(data[offset + 1] - data[1]),
        Math.abs(data[offset + 2] - data[2]));
      if (contrast < 20) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      rowPixels++;
    }
    pixels += rowPixels;
    if (rowPixels >= 2 * scale) scanlines++;
  }
  return {center, pixels, scanlines, span: Math.max(0, right - left)};
}

export function measureRowText(image, {scale, coarse, column, kind, dir}) {
  const expected = lines[`${coarse ? 'coarse' : 'fine'}-${column}`][kind];
  return Object.fromEntries(Object.entries(expected).map(([part, centers]) => {
    const inLabelLane = ['label', 'second', 'item-help'].includes(part) || (part === 'help' && kind === 'radio');
    const precededByError = (part === 'help' && kind === 'switch') || (part === 'group-help' && kind === 'radio-group');
    // Exclude the indicator and alert icon, and leave the trailing required glyph out of the caption.
    const leading = inLabelLane ? (kind === 'switch' ? (coarse ? 51 : 43) : (coarse ? 40 : 34))
      : precededByError ? (coarse ? 40 : 33) : 8;
    const trailing = part === 'caption' && kind === 'checkbox-group' ? 17 : 8;
    const start = (dir === 'rtl' ? trailing : leading) * scale;
    const end = image.width - (dir === 'rtl' ? leading : trailing) * scale;
    return [part, centers.map(center => measureLine(image, start, end, center, scale, coarse))];
  }));
}

export function verifyRowText(parts, scale, key) {
  for (const [part, measured] of Object.entries(parts)) {
    for (const [index, line] of measured.entries()) {
      // Allow raster and weight differences without letting a stray icon or pixel stand in for a text line.
      assert(line.pixels >= 12 * scale ** 2 && line.scanlines >= 3 * scale && line.span >= 10 * scale,
        `${key}: missing native ${part} line ${index + 1}`);
    }
  }
}
