import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {orientations, sizes, swatches} from './profiles.mjs';

const samples = swatches.flatMap(({name, staticColor, backdrop}) =>
  orientations.flatMap(orientation => sizes.map(size => ({
    id: `divider-${name}-${orientation}-${size}`,
    name, size, orientation, staticColor, backdrop
  })))
);
samples.push({id: 'divider-default', name: 'normal', size: 'M', orientation: 'horizontal'});

/**
 * Return uncomposited CSS colors as sRGB bytes and sample the actual PNG
 * separately. Alpha in the computed CSS string retains the upstream precision.
 */
export async function captureDividers(page, origin, output, theme, dpr) {
  await page.goto(origin);
  await page.locator('#divider-default').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const measured = await page.evaluate(samples => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', {colorSpace: 'srgb', willReadFrequently: true});

    return samples.map(sample => {
      const element = document.getElementById(sample.id);
      const {x, y, width, height} = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = style.backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return {
        ...sample,
        geometry: {x, y, width, height},
        borderRadius: style.borderTopLeftRadius,
        browserColor: style.backgroundColor,
        cssRgba: [...context.getImageData(0, 0, 1, 1).data]
      };
    });
  }, samples);

  const screenshot = await page.screenshot({path: output + `/divider-${theme}.png`});
  const png = PNG.sync.read(screenshot);
  assert.equal(png.width, page.viewportSize().width * dpr);
  assert.equal(png.height, page.viewportSize().height * dpr);

  const cdp = await page.context().newCDPSession(page);
  const {root} = await cdp.send('DOM.getDocument');
  const geometry = {};
  const colors = {};

  for (const sample of measured) {
    const label = `${theme}/${sample.id}`;
    const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: '#' + sample.id});
    const {nodes: [node]} = await cdp.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
    sample.accessibility = {
      role: node.role.value,
      orientation: node.properties.find(property => property.name === 'orientation')?.value.value ?? null
    };

    const {x, y, width, height} = sample.geometry;
    const deviceBounds = [x, y, width, height].map(value => value * dpr);
    assert(deviceBounds.every(Number.isInteger), `${label}: swatch must be pixel-aligned`);
    const [left, top, pixelWidth, pixelHeight] = deviceBounds;
    const middleX = left + Math.floor(pixelWidth / 2);
    const middleY = top + Math.floor(pixelHeight / 2);
    const horizontal = sample.orientation === 'horizontal';
    const thickness = horizontal ? pixelHeight : pixelWidth;
    const pixel = (x, y) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)];
    const crossSection = offset => horizontal ? pixel(middleX, top + offset) : pixel(left + offset, middleY);
    sample.centerPixelRgba = pixel(middleX, middleY);
    sample.backdropPixelRgba = crossSection(-1);
    sample.cornerPixelRgba = pixel(left, top);

    assert.notDeepEqual(sample.centerPixelRgba, sample.backdropPixelRgba, label);
    for (let offset = 0; offset < thickness; offset++) {
      assert.deepEqual(crossSection(offset), sample.centerPixelRgba, label);
    }
    assert.deepEqual(crossSection(thickness), sample.backdropPixelRgba, label);
    assert.notDeepEqual(sample.cornerPixelRgba, sample.centerPixelRgba, label);

    const shapeKey = sample.id === 'divider-default' ? 'default' : `${sample.orientation}-${sample.size}`;
    const shape = {width, height, borderRadius: sample.borderRadius, accessibility: sample.accessibility};
    geometry[shapeKey] ??= shape;
    assert.deepEqual(shape, geometry[shapeKey], label);

    // S and M share a color, and orientation has no bearing on that color.
    const paletteKey = sample.size === 'L' ? 'L' : 'S-M';
    const palette = colors[sample.name] ??= {};
    const swatch = {
      browserColor: sample.browserColor,
      cssRgba: sample.cssRgba,
      centerPixelRgba: sample.centerPixelRgba,
      backdropPixelRgba: sample.backdropPixelRgba
    };
    palette[paletteKey] ??= swatch;
    assert.deepEqual(swatch, palette[paletteKey], label);
  }

  await cdp.detach();
  return {geometry, colors, samples: measured};
}
