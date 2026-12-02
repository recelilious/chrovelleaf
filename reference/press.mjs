import assert from 'node:assert/strict';

export async function capturePressScenarios(page, origin) {
  await page.goto(origin + '/button');
  const subject = page.locator('#subject');
  await subject.waitFor();
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    document.getElementById('before').focus();
    document.addEventListener('pointerdown', event => {
      if (event.button === 0) window.referencePointerId = event.pointerId;
    }, {capture: true});
  });

  const {x, y, width, height} = await subject.boundingBox();
  const inside = [x + width / 2, y + height / 2];
  const outside = [x + width + 140, y + height + 40];
  const rows = {};
  const snapshot = async step => {
    // Let React commit updates and run passive effects before sampling the DOM.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    rows[step] = await subject.evaluate(element => ({
      pressed: element.hasAttribute('data-pressed'),
      hovered: element.hasAttribute('data-hovered'),
      focusVisible: element.hasAttribute('data-focus-visible'),
      focused: document.activeElement.id || document.activeElement.tagName,
      unavailable: element.disabled || element.getAttribute('aria-disabled') === 'true',
      activations: window.referenceEvents.filter(event => event.startsWith('press:')).length,
      callbacks: window.referenceEvents.slice()
    }));
  };
  const moveInside = () => page.mouse.move(...inside);
  const moveOutside = () => page.mouse.move(...outside);

  await snapshot('idle');
  await moveInside();
  await snapshot('hover');
  await page.mouse.down();
  await snapshot('mouse-down');
  await page.mouse.up();
  await snapshot('mouse-up-inside');

  await page.mouse.down();
  await moveOutside();
  await snapshot('drag-exit');
  await page.mouse.up();
  await snapshot('drag-up-outside');
  await moveInside();
  await page.mouse.down();
  await moveOutside();
  await moveInside();
  await snapshot('drag-reentry');
  await page.mouse.up();
  await snapshot('drag-reentry-up');

  await page.mouse.click(...inside, {button: 'right'});
  await snapshot('secondary-click');
  await page.mouse.down();
  await page.mouse.down({button: 'right'});
  await page.mouse.up({button: 'right'});
  await snapshot('secondary-during-primary');
  await page.mouse.up();
  // React Aria may synthesize a click 80 ms after pointerup if Chromium withheld click.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));
  await snapshot('primary-after-secondary');

  await page.mouse.down();
  await subject.evaluate(element => element.dispatchEvent(new PointerEvent('pointercancel', {
    bubbles: true, pointerType: 'mouse', pointerId: window.referencePointerId, isPrimary: true
  })));
  await moveOutside();
  await snapshot('pointer-cancel');
  await moveInside();
  await page.mouse.up();
  await snapshot('pointer-cancel-up');
  await moveOutside();

  await page.keyboard.press('Shift+Tab');
  await snapshot('shift-tab-before');
  assert.equal(rows['shift-tab-before'].focused, 'before');
  await page.keyboard.press('Tab');
  await snapshot('tab-focus');
  assert.equal(rows['tab-focus'].focused, 'subject');
  for (const [key, name] of [['Space', 'space'], ['Enter', 'enter']]) {
    await page.keyboard.down(key);
    await snapshot(name + '-down');
    await page.keyboard.down(key);
    if (name === 'space') await snapshot('space-repeat');
    await page.keyboard.up(key);
    await snapshot(name + '-up');
  }

  await page.keyboard.down('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.up('Space');
  await snapshot('tab-after');
  assert.equal(rows['tab-after'].focused, 'after');
  await subject.focus();
  assert.equal(await subject.evaluate(element => element.hasAttribute('data-pressed')), false);

  await page.keyboard.down('Space');
  await page.evaluate(() => window.referenceSetPending(true));
  await snapshot('pending-start');
  assert.equal(rows['pending-start'].focused, 'subject');
  assert.equal(rows['pending-start'].unavailable, true);
  await page.keyboard.up('Space');
  await snapshot('pending-release');
  await page.keyboard.press('Enter');
  await subject.evaluate(element => element.click());
  await snapshot('pending-use');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'after');
  await page.keyboard.press('Shift+Tab');
  await snapshot('pending-tab-focus');
  assert.equal(rows['pending-tab-focus'].focused, 'subject');
  await page.mouse.click(...inside);
  await snapshot('pending-pointer');
  await page.evaluate(() => window.referenceSetPending(false));
  await page.waitForFunction(() => document.getElementById('subject').getAttribute('aria-disabled') !== 'true');
  await snapshot('hover-after-pending-clears');
  await moveOutside();
  await moveInside();
  await subject.evaluate(element => element.click());
  await snapshot('accessibility-activate');

  await page.mouse.down();
  await snapshot('disable-down');
  await page.evaluate(() => window.referenceDisableButton());
  await snapshot('disable-while-pressed');
  assert.equal(rows['disable-while-pressed'].unavailable, true);
  await page.mouse.up();
  await subject.evaluate(element => element.click());
  await snapshot('disable-up');
  return rows;
}
