import assert from 'node:assert/strict';

export function readNative(bytes) {
  const header = bytes.indexOf(10);
  const [width, height] = bytes.subarray(0, header).toString().trim().split(' ').map(Number);
  assert(width > 0 && height > 0 && bytes.length === header + 1 + width * height * 4);
  return {width, height, data: bytes.subarray(header + 1)};
}

export function scene(image, {mixedGreen = false} = {}) {
  return {
    backdrop: Array.from(image.data.subarray(4 * (300 * image.width + 20), 4 * (300 * image.width + 20) + 3)),
    cards: geometry(image, mixedGreen),
  };
}

// A pure or faded #3b63fb source has 40 green units per 192 blue units
// above red. Subtract its contribution to detect #05834e through a fade.
export function hasGreenFill(r, g, b) {
  return (g - r) * 192 - (b - r) * 40 >= 18 * 192;
}

function geometry(image, mixedGreen) {
  const colors = Object.fromEntries(['lead', 'middle', 'old'].map(
    key => [key, {left: Infinity, top: Infinity, right: -1, bottom: -1, count: 0}],
  ));
  for (let y = Math.floor(image.height * 0.4); y < image.height; y++) {
    for (let x = Math.floor(image.width * 0.32); x < Math.ceil(image.width * 0.68); x++) {
      const i = 4 * (y * image.width + x);
      const r = image.data[i];
      const g = image.data[i + 1];
      const b = image.data[i + 2];
      const key = mixedGreen && hasGreenFill(r, g, b) ? 'middle'
        : b > r + 25 && b > g + 16 ? 'lead'
        : g > r + 25 && g > b + 12 ? 'middle'
          : r > g + 25 && r > b + 25 ? 'old' : null;
      if (!key) continue;
      const bounds = colors[key];
      bounds.left = Math.min(bounds.left, x);
      bounds.top = Math.min(bounds.top, y);
      bounds.right = Math.max(bounds.right, x);
      bounds.bottom = Math.max(bounds.bottom, y);
      bounds.count++;
    }
  }
  return Object.fromEntries(Object.entries(colors).map(([key, {left, top, right, bottom, count}]) =>
    [key, count >= 20 ? {box: [left, top, right - left + 1, bottom - top + 1], pixels: count} : null]));
}
