import assert from 'node:assert/strict';

async function probePath(page, slot, path) {
  const browser = await page.context().newCDPSession(page);
  await browser.send('Accessibility.enable');
  const {root} = await browser.send('DOM.getDocument');
  const selector = `.number [slot=${slot}]`;
  const stepper = page.locator(selector);
  const sibling = page.locator('#after-amount');
  const editor = page.locator('.number input');
  async function bySelector(selector) {
    const {nodeId} = await browser.send('DOM.querySelector', {nodeId: root.nodeId, selector});
    assert(nodeId, selector);
    return nodeId;
  }
  const stepperId = await bySelector(selector);
  const siblingId = await bySelector('#after-amount');
  async function ax(nodeId) {
    const {nodes: [node]} = await browser.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
    const props = Object.fromEntries((node.properties ?? []).map(prop => [prop.name, prop.value.value]));
    return {role: node.role.value, name: node.name?.value ?? null, ignored: node.ignored,
      focusable: props.focusable ?? null, focused: props.focused ?? null, disabled: props.disabled ?? null};
  }
  const rows = [];
  async function observe(phase, attempt = null) {
    const dom = await stepper.evaluate(button => {
      const active = document.activeElement;
      const editor = document.querySelector('.number input');
      const owner = active === editor ? 'editor' : active.slot || active.id || active.tagName;
      return {owner, disabled: button.getAttribute('aria-disabled') === 'true', tabIndex: button.tabIndex,
        value: Number(editor.value), changes: window.numericEvents.splice(0)};
    });
    rows.push({slot, path, phase, dom, ax: {stepper: await ax(stepperId), sibling: await ax(siblingId)}, attempt});
  }
  async function disable(disabled) {
    await page.evaluate(flag => window.setNumericDisabled(flag), disabled);
    await page.locator(disabled ? '.number input:disabled' : '.number input:enabled').waitFor({state: 'attached'});
    assert.equal(await editor.isDisabled(), disabled);
  }
  await page.evaluate(() => window.setNumericNumber(7));
  await page.waitForFunction(() => document.querySelector('.number input').value === '7');
  await sibling.focus();
  await observe('enabled');
  await stepper.focus();
  await observe('focus-request', 'DOM focus');
  await page.keyboard.press('Enter');
  await observe('focused-by-action', 'Enter');
  await page.evaluate(() => window.setNumericNumber(7));
  await page.waitForFunction(() => document.querySelector('.number input').value === '7');
  await observe('focused');
  await disable(true);
  await observe('disabled');
  await stepper.evaluate(el => el.click());
  await observe('disabled-action', 'DOM click');
  if (path === 'depart') {
    await sibling.focus();
    await observe('departed');
  }
  await disable(false);
  await observe('reenabled');
  if (path === 'retain') {
    await page.keyboard.press('Enter');
    await observe('activated', 'Enter');
  }
  return rows;
}

export async function captureStepperProviderReference(makePage) {
  const rows = [];
  for (const slot of ['increment', 'decrement']) {
    for (const path of ['retain', 'depart']) {
      const page = await makePage('light', 1, '?focus');
      try {
        rows.push(...await probePath(page, slot, path));
      } finally {
        await page.context().close();
      }
    }
  }
  return rows;
}
