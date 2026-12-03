import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {browserOptions, orientations, sizes, swatches, themes} from './profiles.mjs';

export const scales = [1, 1.25, 1.5, 2, 3];
export const view = {width: 352, height: 200};
export const geometries = [
  {name: 'aligned', offset: 0, short: false},
  {name: 'shifted', offset: 0.5, short: false},
  {name: 'short', offset: 0.5, short: true}
];

export function capSamples(theme, {offset = 0, short = false, offsetX = offset, offsetY = offset, ancestorX = 0, ancestorY = 0, lengthDelta = 0}) {
  return swatches.flatMap(({name, backdrop, staticColor}, row) =>
    orientations.flatMap((orientation, direction) => sizes.map((size, index) => {
      const column = direction * sizes.length + index;
      const thickness = {S: 1, M: 2, L: 4}[size];
      const horizontal = orientation === 'horizontal';
      const major = short ? 2.75 : (horizontal ? 44 : 20) + lengthDelta;
      return {
        id: ['divider', name, orientation, size].join('-'),
        x: 8 + column * 56 + offsetX + ancestorX,
        y: 8 + row * 32 + offsetY + ancestorY,
        swatchX: 4 + column * 56,
        swatchY: 4 + row * 32,
        width: horizontal ? major : thickness,
        height: horizontal ? thickness : major,
        backdrop: backdrop ?? (theme === 'dark' ? '#111111' : '#ffffff'),
        fill: staticColor ?? 'regular',
        orientation, size
      };
    }))
  );
}

export async function captureDividerCaps(browser, origin, output, upstream, profiles = geometries) {
  await mkdir(output, {recursive: true});
  for (const scale of scales) {
    for (const theme of themes) {
      const context = await browser.newContext({...browserOptions, viewport: view, deviceScaleFactor: scale, colorScheme: theme});
      try {
        await context.route('**/*', route => new URL(route.request().url()).origin === origin
          ? route.continue() : route.abort());
        const page = await context.newPage();
        await page.goto(origin);
        await page.locator('#divider-default').waitFor();
        for (const geometry of profiles) {
          const samples = capSamples(theme, geometry);
          const actual = await page.evaluate(({samples, theme, ancestorX, ancestorY}) => {
            document.body.style.cssText = 'margin:0;background:' + (theme === 'dark' ? '#111111' : '#ffffff');
            const main = document.querySelector('main');
            Object.assign(main.style, {position: 'relative', width: '100vw', height: '100vh'});
            const matrix = main.querySelector('.matrix');
            matrix.style.display = 'block';
            const active = new Set(samples.map(sample => sample.id));
            for (const child of matrix.children) {
              child.hidden = !active.has(child.querySelector('[id^=divider-]')?.id);
            }
            return samples.map(({id, x, y, swatchX, swatchY, width, height, backdrop}) => {
              const divider = document.getElementById(id);
              const swatch = divider.closest('.swatch');
              const track = divider.parentElement;
              Object.assign(track.style, {
                position: 'absolute', left: ancestorX + 'px', top: ancestorY + 'px'
              });
              Object.assign(swatch.style, {
                position: 'absolute', display: 'block', padding: '0', width: '56px', height: '32px',
                left: swatchX + 'px', top: swatchY + 'px',
                backgroundColor: backdrop
              });
              Object.assign(divider.style, {
                position: 'absolute', left: (x - swatchX - ancestorX) + 'px', top: (y - swatchY - ancestorY) + 'px',
                width: width + 'px', height: height + 'px'
              });
              const rect = divider.getBoundingClientRect();
              return [rect.x, rect.y, rect.width, rect.height];
            });
          }, {samples, theme, ancestorX: geometry.ancestorX ?? 0, ancestorY: geometry.ancestorY ?? 0});
          assert.deepEqual(actual, samples.map(({x, y, width, height}) => [x, y, width, height]));
          const stem = join(output, [scale, theme, geometry.name].join('-'));
          await page.screenshot({path: stem + '.png'});
          await writeFile(stem + '.json', JSON.stringify(Object.fromEntries(samples.map(({id}, i) => [id, actual[i]]))) + '\n');
        }
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(output, 'manifest.json'), JSON.stringify({
    upstream, chromium: browser.version(), scales, view, geometries: profiles
  }, null, 2) + '\n');
}
