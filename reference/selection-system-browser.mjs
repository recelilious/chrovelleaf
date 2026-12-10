import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

function colorsIn(png, {x, y, width, height}) {
  const colors = {};
  for (let row = Math.ceil(y); row < Math.floor(y + height); row++) {
    for (let column = Math.ceil(x); column < Math.floor(x + width); column++) {
      const start = (row * png.width + column) * 4;
      const pixel = [...png.data.subarray(start, start + 3)].join(',');
      colors[pixel] = (colors[pixel] ?? 0) + 1;
    }
  }
  return colors;
}

const rgb = css => css.match(/\d+/g)?.slice(0, 3).join(',');
const transparent = 'rgba(0, 0, 0, 0)';

function verifyLayer(layer, roles, dark, name) {
  const {kind, state, size, paint, colors, center, thumbCenter, label, help, caption} = layer;
  const caseName = `${name}-${kind}-${size}-${state}`;
  const disabled = state.includes('disabled');
  const invalid = state.includes('invalid');
  assert.equal(layer.checked, state.startsWith('on') || state === 'emphasized' || state === 'mixed-on',
    `${caseName} checked value`);
  assert.equal(layer.mixed, state.startsWith('mixed'), `${caseName} mixed value`);
  const selected = layer.checked || layer.mixed;
  const checkbox = kind.startsWith('checkbox');
  const radio = kind.startsWith('radio');
  const surface = dark ? 'rgb(17, 17, 17)' : 'rgb(255, 255, 255)';
  const stateColor = disabled ? roles.GrayText : invalid && kind !== 'switch' ? roles.Mark
    : selected ? roles.Highlight : roles.ButtonBorder;
  const fill = checkbox ? selected ? stateColor : roles.Background : radio || !selected ? surface : stateColor;
  assert.equal(paint.forcedAdjust, 'none', caseName);
  assert.equal(paint.fill, fill, `${caseName} fill`);
  assert.equal(paint.border, selected && !radio ? transparent : stateColor, `${caseName} edge`);
  assert(colors[rgb(stateColor)] > 0, `${caseName} indicator state pixels`);
  assert(colors[rgb(fill)] > 0, `${caseName} indicator fill pixels`);
  if (checkbox && selected) {
    assert.equal(paint.artwork, roles.HighlightText, `${caseName} glyph`);
    assert(colors[rgb(roles.HighlightText)] > 0, `${caseName} glyph pixels`);
  } else if (radio) {
    assert.equal(center.join(','), rgb(surface), `${caseName} radio center`);
    const ring = Math.floor((layer.mark.width - 4) / 2);
    assert.equal(paint.borderWidth, selected ? `${ring}px` : '2px', caseName);
  } else if (kind === 'switch') {
    const thumb = selected ? surface : disabled ? roles.GrayText : dark ? 'rgb(219, 219, 219)' : 'rgb(41, 41, 41)';
    assert.equal(paint.thumb, thumb, `${caseName} thumb`);
    assert.equal(thumbCenter.join(','), rgb(thumb), `${caseName} thumb pixels`);
  }
  for (const [part, run, role] of [
    ['label', label, disabled ? roles.GrayText : roles.CanvasText],
    ['help', help, disabled ? roles.GrayText : invalid ? roles.Mark : roles.CanvasText],
    ['caption', caption, roles.CanvasText],
  ]) {
    if (!run) {
      assert(part === 'caption' && !kind.endsWith('-group'), `${caseName} missing ${part}`);
      continue;
    }
    assert.equal(run.color, role, `${caseName} ${part}`);
    assert(run.lines.length >= 2, `${caseName} ${part} should wrap`);
    for (const {colors} of run.lines) {
      assert(colors[rgb(role)] > 0, `${caseName} ${part} line pixels`);
    }
  }
}

async function captureProfile(page, url, name, output, coarse, dark) {
  await page.goto(url.href);
  await page.locator('.palette-cell').first().waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const matrix = await page.evaluate(() => {
    const rect = ({x, y, width, height}) => ({x, y, width, height});
    const roles = {};
    const swatch = document.createElement('span');
    swatch.style.forcedColorAdjust = 'none';
    document.body.append(swatch);
    for (const name of ['Background', 'Canvas', 'CanvasText', 'ButtonText', 'ButtonBorder',
      'Highlight', 'HighlightText', 'GrayText', 'Mark']) {
      swatch.style.color = name;
      roles[name] = getComputedStyle(swatch).color;
    }
    swatch.remove();
    const layers = [...document.querySelectorAll('.palette-cell')].map(cell => {
      const label = cell.querySelector('label:has(input)');
      const input = label.querySelector('input');
      const base = [...label.children].find(child => !child.contains(input) &&
        !child.hasAttribute('data-palette-label'));
      const mark = base.firstElementChild;
      const thumb = cell.dataset.kind === 'switch' ? mark.firstElementChild : null;
      const glyph = mark.querySelector('svg path, svg rect');
      const style = getComputedStyle(mark);
      const text = selector => {
        const span = cell.querySelector(selector);
        if (!span) return null;
        const range = document.createRange();
        range.selectNodeContents(span);
        const lines = new Map();
        for (const {x, y, width, height} of [...range.getClientRects()].map(rect)) {
          // Bidi punctuation can split one visual line into several inline rectangles.
          const line = lines.get(y);
          if (line) {
            const leading = Math.min(line.x, x);
            line.width = Math.max(line.x + line.width, x + width) - leading;
            line.x = leading;
          } else {
            lines.set(y, {x, y, width, height});
          }
        }
        return {color: getComputedStyle(span).color, lines: [...lines.values()]};
      };
      return {...cell.dataset, checked: input.checked, mixed: input.indeterminate,
        mark: rect(mark.getBoundingClientRect()), thumb: thumb && rect(thumb.getBoundingClientRect()),
        label: text('[data-palette-label]'), help: text('[data-palette-help]'), caption: text('[data-palette-caption]'),
        paint: {fill: style.backgroundColor, border: style.borderLeftColor, borderWidth: style.borderLeftWidth,
          forcedAdjust: style.forcedColorAdjust, thumb: thumb && getComputedStyle(thumb).backgroundColor,
          artwork: glyph && getComputedStyle(glyph).fill}};
    });
    return {roles, layers, forced: matchMedia('(forced-colors: active)').matches,
      coarse: matchMedia('(pointer: coarse)').matches, dark: matchMedia('(prefers-color-scheme: dark)').matches};
  });
  assert.deepEqual([matrix.forced, matrix.coarse, matrix.dark], [true, coarse, dark], name);
  assert.equal(matrix.layers.length, 240);
  const png = PNG.sync.read(await page.screenshot({path: join(output, name + '.png'),
    animations: 'disabled'}));
  const at = ({x, y, width, height}) => {
    const index = (Math.floor(y + height / 2) * png.width + Math.floor(x + width / 2)) * 4;
    return [...png.data.subarray(index, index + 3)];
  };
  return matrix.layers.map(layer => {
    for (const part of ['label', 'help', 'caption']) {
      for (const rect of layer[part]?.lines ?? []) rect.colors = colorsIn(png, rect);
    }
    layer.colors = colorsIn(png, layer.mark);
    layer.center = at(layer.mark);
    layer.thumbCenter = layer.thumb && at(layer.thumb);
    return {...layer, name, roles: matrix.roles, dark};
  });
}

async function captureFocus(page, name, roles) {
  const report = [];
  for (const kind of ['checkbox', 'checkbox-group', 'switch', 'radio', 'radio-group']) {
    const cell = page.locator(`.palette-cell[data-kind="${kind}"][data-size="M"][data-state="off"]`);
    await cell.locator('input').focus();
    const paint = await cell.evaluate(element => {
      const label = element.querySelector('label:has(input)');
      const mark = [...label.children].find(child => !child.querySelector('input') &&
        !child.hasAttribute('data-palette-label') && child.firstElementChild).firstElementChild;
      const {outlineWidth, outlineColor, outlineOffset, outlineStyle} = getComputedStyle(mark);
      return {outlineWidth, outlineColor, outlineOffset, outlineStyle};
    });
    assert.deepEqual(paint, {outlineWidth: '2px', outlineColor: roles.Highlight, outlineOffset: '2px',
      outlineStyle: 'solid'}, `${name}-${kind} focus`);
    const png = PNG.sync.read(await cell.screenshot());
    assert(colorsIn(png, {x: 0, y: 0, width: png.width, height: png.height})[rgb(roles.Highlight)] > 0,
      `${name}-${kind} focus pixels`);
    report.push({name, kind, paint});
  }
  return report;
}

export async function captureSelectionSystemPalette(browser, origin, output, lock) {
  await mkdir(output, {recursive: true});
  const results = [];
  const focus = [];
  for (const theme of ['light', 'dark']) {
    for (const coarse of [false, true]) {
      for (const dir of ['ltr', 'rtl']) {
        const context = await browser.newContext({forcedColors: 'active', colorScheme: theme,
          hasTouch: coarse, reducedMotion: 'reduce', viewport: {width: 1320, height: 8400}});
        try {
          await context.route('**/*', route => new URL(route.request().url()).origin === origin
            ? route.continue() : route.abort());
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          const url = new URL('/?system-palette', origin);
          url.searchParams.set('theme', theme);
          url.searchParams.set('dir', dir);
          const name = `${theme}-${dir}-${coarse ? 'coarse' : 'fine'}`;
          const profile = await captureProfile(page, url, name, output, coarse, theme === 'dark');
          results.push(...profile);
          focus.push(...await captureFocus(page, name, profile[0].roles));
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      }
    }
  }
  await writeFile(join(output, 'system-palette.json'), JSON.stringify({lock, chromium: browser.version(), results, focus}) + '\n');
  verifySelectionSystemPalette(results);
  const group = results.find(layer => layer.kind === 'checkbox-group' && layer.state === 'mixed');
  for (const part of ['caption', 'help']) {
    const lines = group[part].lines.map((line, index) => index ? line : {...line, colors: {}});
    const missingLine = {...group, [part]: {...group[part], lines}};
    assert.throws(() => verifyLayer(missingLine, group.roles, group.dark, group.name),
      new RegExp(`${part} line pixels`));
  }
  console.log(`Verified ${results.length} Chromium forced-color states at DPR 1.`);
}

export function verifySelectionSystemPalette(results) {
  assert.equal(results.length, 1920);
  assert.equal(new Set(results.map(({name, kind, size, state}) => `${name}/${kind}/${size}/${state}`)).size, 1920);
  for (const layer of results) verifyLayer(layer, layer.roles, layer.dark, layer.name);
}
