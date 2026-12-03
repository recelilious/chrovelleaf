// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const labels = {
  background: 'Provider background', origin: 'Open provider outer', outer: 'Provider outer',
  outerAction: 'Provider outer action', nested: 'Open provider inner', inner: 'Provider inner',
  innerAction: 'Confirm provider inner', close: 'Close provider outer',
};
const script = fileURLToPath(new URL('../tools/check-browser-overlay-exit-uia.ps1', import.meta.url));

export async function measureModalProvider(browser, base, viewport, useProvider) {
  const page = await browser.newPage({viewport, deviceScaleFactor: 1});
  await page.goto(`${base}/?scenario=modal-provider`);
  const title = `Chrovelleaf modal reference ${process.pid}`;
  await page.evaluate(title => { document.title = title; }, title);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Accessibility.enable');
  const ax = async () => Object.fromEntries((await cdp.send('Accessibility.getFullAXTree')).nodes
    .filter(node => !node.ignored && ['button', 'dialog', 'alertdialog'].includes(node.role?.value)
      && Object.values(labels).includes(node.name?.value))
    .map(node => [node.name.value, {role: node.role.value, description: node.description?.value,
      properties: Object.fromEntries((node.properties ?? []).map(prop => [prop.name, prop.value.value]))}]));
  const capture = async () => ({nodes: await ax(), focus: await page.evaluate(() => document.activeElement.id),
    actions: await page.evaluate(() => window.overlayTrace.slice())});
  const action = async label => {
    const button = page.getByRole('button', {name: label, exact: true});
    if (!useProvider) return button.click();
    try {
      const receipt = JSON.parse((await promisify(execFile)('powershell.exe', [
        '-NoProfile', '-File', script, '-Title', title, '-Name', label, '-Invoke', '-ButtonOnly'
      ], {timeout: 10000, windowsHide: true})).stdout);
      assert.equal(receipt.invokePattern, true);
      return {...receipt, input: 'UI Automation Invoke'};
    } catch (error) {
      if (!error.stderr?.includes('did not expose InvokePattern')) throw error;
      await button.press('Enter');
      return {input: 'Chromium keyboard Enter', invokePattern: false};
    }
  };
  const focus = id => page.waitForFunction(id => document.activeElement?.id === id, id);
  const initial = await capture();
  assert.equal(initial.nodes[labels.background].role, 'button');
  const originInvoke = await action(labels.origin);
  await page.getByRole('dialog', {name: labels.outer}).waitFor();
  const outer = await capture();
  assert.equal(outer.nodes[labels.outer].role, 'dialog');
  assert.equal(outer.nodes[labels.background], undefined);

  const nestedInvoke = await action(labels.nested);
  await page.getByRole('alertdialog', {name: labels.inner}).waitFor();
  const inner = await capture();
  assert.equal(inner.nodes[labels.inner].role, 'alertdialog');
  assert.equal(inner.nodes[labels.inner].description, 'Provider alert description');
  assert.equal(inner.nodes[labels.outer], undefined);
  assert.equal(inner.nodes[labels.outerAction], undefined);
  assert.equal(inner.nodes[labels.background], undefined);
  const innerInvoke = await action(labels.innerAction);
  await page.getByRole('alertdialog', {name: labels.inner}).waitFor({state: 'hidden'});
  await focus('provider-inner-origin');
  const restored = await capture();
  assert.equal(restored.nodes[labels.outer].role, 'dialog');
  assert.equal(restored.nodes[labels.inner], undefined);
  assert.equal(restored.nodes[labels.background], undefined);
  assert.deepEqual(restored.actions, [['inner']]);
  const outerInvoke = await action(labels.outerAction);
  const closeInvoke = await action(labels.close);
  await page.getByRole('dialog', {name: labels.outer}).waitFor({state: 'hidden'});
  await focus('provider-origin');
  const final = await capture();
  assert.equal(final.nodes[labels.background].role, 'button');
  assert.deepEqual(final.actions, [['inner'], ['outer']]);
  const backgroundInvoke = await action(labels.background);
  await page.waitForFunction(() => window.overlayTrace.some(([action]) => action === 'background'));
  const actions = await page.evaluate(() => window.overlayTrace.slice());
  assert.deepEqual(actions, [['inner'], ['outer'], ['background']]);
  await page.close();
  return {initial, outer, inner, restored, final, actions,
    provider: useProvider ? {originInvoke, nestedInvoke, innerInvoke, outerInvoke, closeInvoke, backgroundInvoke} : null};
}
