// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export async function captureRetainedSiblings(makePage, PNG) {
  const cases = [
    'plain-focus', 'plain-click', 'plain-tab', 'blank-click',
    'slider-focus', 'slider-click', 'range-focus', 'range-click',
    'redirect', 'clear',
  ];
  const rows = [];
  for (const theme of ['light', 'dark']) {
    for (const name of cases) {
      const page = await makePage(theme, 1, '?focus');
      try {
        const editor = page.getByRole('textbox', {name: 'Amount', exact: true});
        const amount = page.locator('.number [role=group]');
        const targets = {
          editor,
          before: page.locator('#before'),
          sibling: page.locator('#after-amount'),
          slider: page.locator('.slider input[type=range]'),
          lower: page.locator('.range input[type=range]').first(),
          upper: page.locator('.range input[type=range]').last(),
        };
        await page.evaluate(() => {
          const owners = new Map([
            [document.querySelector('.number input'), 'editor'],
            [document.querySelector('#before'), 'before'],
            [document.querySelector('#after-amount'), 'sibling'],
            [document.querySelector('.slider input[type=range]'), 'slider'],
            ...[...document.querySelectorAll('.range input[type=range]')].map((node, index) =>
              [node, index === 0 ? 'lower' : 'upper']),
            [document.body, 'body'],
          ]);
          window.retainedOwner = () => owners.get(document.activeElement) ?? 'other';
          window.retainedEvents = [];
          for (const type of ['focus', 'blur', 'pointerdown', 'pointerup', 'keydown', 'keyup']) {
            document.addEventListener(type, event => {
              window.retainedEvents.push({type, owner: owners.get(event.target) ?? 'other',
                key: event.key ?? null, trusted: event.isTrusted});
            }, true);
          }
        });
        const focus = loc => loc.evaluate(node => node.focus());
        const sample = async phase => {
          await page.waitForTimeout(175);
          const {x, y, height} = await amount.boundingBox();
          const image = PNG.sync.read(await page.screenshot({clip: {
            x: Math.round(x) - 5, y: Math.round(y + height / 2), width: 6, height: 1,
          }}));
          const pixels = Array.from({length: 6}, (_, column) =>
            Array.from(image.data.subarray(column * 4, column * 4 + 3)));
          const color = theme === 'dark' ? '64,105,253' : '75,117,255';
          const ring = pixels.slice(0, 5).flatMap((pixel, x) => pixel.join(',') === color ? [x] : []);
          assert(ring.length === 0 || ring.join(',') === '1,2', name + ' browser ring geometry');
          rows.push({theme, case: name, phase, ring: ring.length, border: pixels[5],
            ...await page.evaluate(() => ({owner: window.retainedOwner(),
              draft: document.querySelector('.number input').value,
              value: window.getNumericNumber(),
              events: window.retainedEvents.splice(0),
              changes: window.numericEvents.splice(0).filter(([kind]) => kind === 'number').map(([, value]) => value)}))});
        };

        await focus(page.getByRole('button', {name: 'Increase Amount'}));
        await focus(editor);
        await page.evaluate(() => window.setNumericDisabled(true));
        await editor.evaluate(el => new Promise(resolve => {
          const wait = () => el.disabled ? resolve() : requestAnimationFrame(wait);
          wait();
        }));
        await page.evaluate(() => window.setNumericDisabled(false));
        await sample('retained');

        if (name === 'redirect' || name === 'clear') {
          await targets.sibling.evaluate((sibling, action) => {
            sibling.addEventListener('focus', () => {
              if (action === 'redirect') document.querySelector('.number input').focus();
              else sibling.blur();
            }, {once: true});
            sibling.focus();
          }, name);
          await sample('accepted');
        } else if (name.endsWith('-focus')) {
          const owner = name.startsWith('plain') ? 'sibling' : name.startsWith('slider') ? 'slider' : 'lower';
          await focus(targets[owner]);
          await sample('accepted');
        } else if (name === 'plain-tab') {
          await page.keyboard.down('Tab');
          await sample('press');
          await page.keyboard.up('Tab');
          await sample('release');
        } else {
          let point = {x: 580, y: 225};
          if (name === 'plain-click') {
            const {x, y, width, height} = await targets.sibling.boundingBox();
            point = {x: x + width / 2, y: y + height / 2};
          } else if (name === 'slider-click' || name === 'range-click') {
            const wrapper = page.locator(name === 'slider-click' ? '.slider' : '.range');
            const track = wrapper.locator('[data-orientation]').filter({has: page.locator('input')}).last();
            const {x, y, width, height} = await track.boundingBox();
            point = {x: x + width * (name === 'slider-click' ? .4 : .25), y: y + height / 2};
          }
          await page.mouse.move(point.x, point.y);
          await sample('hover');
          await page.mouse.down();
          await sample('press');
          await page.mouse.up();
          await sample('release');
        }
      } finally {
        await page.context().close();
      }
    }
  }
  return rows;
}
