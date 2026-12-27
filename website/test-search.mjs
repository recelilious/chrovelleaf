// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export async function checkSearch(browser, base) {
  const desktop = await browser.newPage({viewport: {width: 1400, height: 880}});
  const phone = await browser.newPage({
    viewport: {width: 390, height: 844},
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce'
  });
  desktop.setDefaultTimeout(6000);
  phone.setDefaultTimeout(6000);
  const errors = [];
  for (const page of [desktop, phone]) page.on('pageerror', error => errors.push(error.message));

  try {
    await desktop.goto(base + 'components/');
    await desktop.waitForSelector('html[data-ready=true]');
    const trigger = desktop.locator('.search');
    const dialog = desktop.getByRole('dialog', {name: 'Search documentation'});
    const field = dialog.getByRole('searchbox');
    const filter = desktop.locator('.filter input');
    await filter.press('/');
    assert.equal(await filter.inputValue(), '/');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');

    await trigger.press('b');
    await field.waitFor();
    assert(await desktop.locator('.ch-search-panel').evaluate(panel=>
      [panel,panel.parentElement].every(el=>getComputedStyle(el).opacity==='1' && getComputedStyle(el).clipPath==='none')),
      'The first search snapshot must contain the panel, including on a touch-capable desktop.');
    assert.equal(await field.inputValue(), 'b');
    await desktop.waitForFunction(() => document.activeElement.matches('.ch-search-field input'));
    const panel = desktop.locator('.ch-search-panel');
    const box = await panel.boundingBox();
    assert.equal(box.y, 8);
    assert.equal(box.width, 1280);
    assert.equal(box.height, 792);
    await desktop.waitForFunction(() => !document.documentElement.classList.contains('ch-search-transition'));
    await desktop.mouse.click(5, 420);
    await dialog.waitFor({state: 'hidden'});
    await desktop.waitForFunction(() => document.activeElement.matches('.search'));

    await trigger.press('ArrowDown');
    await field.waitFor();
    assert.equal(await field.inputValue(), '');
    await field.press('Escape');
    await dialog.waitFor({state: 'hidden'});

    await desktop.keyboard.press('/');
    await field.waitFor();
    await field.fill('Button');
    await field.press('ArrowDown');
    await desktop.waitForFunction(() =>
      document.querySelector('.ch-search-field input')?.hasAttribute('aria-activedescendant'));
    await field.press('ArrowUp');
    await field.press('Enter');
    await desktop.waitForURL(base + 'components/Button/');
    await dialog.waitFor({state: 'hidden'});

    const demo = desktop.frameLocator('iframe[title^="Button ·"]');
    await demo.locator('#app[data-status=ready]').waitFor();
    await demo.getByRole('button').first().press('Control+k');
    await field.waitFor();
    await dialog.getByRole('button', {name: 'Close search'}).click();
    await dialog.waitFor({state: 'hidden'});
    await desktop.waitForFunction(() => document.activeElement.matches('.search'));

    await phone.goto(base);
    await phone.waitForSelector('html[data-ready=true]');
    await phone.locator('.search').tap();
    const phoneDialog = phone.getByRole('dialog', {name: 'Search documentation'});
    const phoneField = phoneDialog.getByRole('searchbox');
    await phoneField.waitFor();
    assert.deepEqual(await phone.locator('.ch-search-panel').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return [rect.x, rect.y, rect.width === innerWidth, Math.abs(rect.height - visualViewport.height) < 1];
    }), [0, 0, true, true]);
    assert.equal(await phone.locator('.ch-search-underlay').evaluate(el => getComputedStyle(el).animationName), 'none');
    await phoneDialog.locator('.ch-search-sections').getByText('Guides', {exact: true}).tap();
    await phoneDialog.locator('a[href$="/guides/first-window/"]').waitFor();
    assert.equal(await phoneDialog.locator('a[href*="/components/"]').count(), 0);
    await phoneField.fill('no such widget');
    await phoneDialog.getByRole('status').getByText('No matches. Try a guide title or a component name.').waitFor();
    await phoneDialog.getByRole('button', {name: 'Close search'}).tap();
    await phoneDialog.waitFor({state: 'hidden'});
    assert.deepEqual(errors, []);
    console.log('Documentation search passed at desktop and touch widths, including keyboard, iframe shortcut, focus and reduced motion.');
  } finally {
    await desktop.close();
    await phone.close();
  }
}
