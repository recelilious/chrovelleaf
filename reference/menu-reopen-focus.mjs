// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/reopen-focus-cases.json', import.meta.url)));

function installCapture() {
  const start = performance.now();
  const trigger = document.getElementById('reopen-trigger');
  const identities = new WeakMap();
  let nextIdentity = 1;
  const read = () => {
    const menu = document.querySelector('[role="menu"]');
    const panel = menu?.closest('[data-trigger]');
    const active = document.activeElement;
    const row = active?.closest('[role="menuitem"]');
    if (panel && !identities.has(panel)) identities.set(panel, nextIdentity++);
    const marked = menu?.querySelector('[role="menuitem"][data-focused]');
    const tabbable = menu?.querySelector('[role="menuitem"][tabindex="0"]');
    return {
      at: performance.now() - start,
      open: window.reopenFocusOpen,
      panel: panel ? identities.get(panel) : null,
      opacity: panel ? Number(getComputedStyle(panel).opacity) : 0,
      exiting: panel?.hasAttribute('data-exiting') ?? false,
      focus: row ? row.textContent.trim() : active === trigger ? 'trigger' : active === menu ? 'menu'
        : active === document.body ? 'body' : active?.id || active?.tagName || '',
      activeRow: marked?.textContent.trim() ?? null,
      tabStopRow: tabbable?.textContent.trim() ?? null,
      actions: window.menuTrace.filter(([type]) => type === 'action').map(([, key]) => key),
    };
  };
  const frames = [];
  const events = [];
  for (const type of ['pointerdown', 'pointerup', 'keydown', 'focusin']) {
    document.addEventListener(type, event => {
      events.push({type, at: performance.now() - start, key: event.key ?? null,
        target: event.target.closest('[role="menuitem"]')?.textContent.trim() ?? event.target.id ?? null});
    }, {capture: true});
  }
  window.menuMotionAction = key => events.push({type: 'action', at: performance.now() - start, key});
  const frame = () => {
    frames.push(read());
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.reopenProbe = {frames, events, read, marks: {}};
}

const mark = (page, label) => page.evaluate(label => {
  const sample = window.reopenProbe.read();
  window.reopenProbe.marks[label] = sample;
  return sample.at;
}, label);

const until = (page, predicate, value) => page.waitForFunction(predicate, value, {timeout: 2500});
const paint = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));

function settle(page) {
  return until(page, () => {
    const frame = window.reopenProbe.read();
    return frame.open ? frame.panel && frame.opacity === 1 && !frame.exiting : frame.panel === null;
  });
}

async function open(page, mode, point, prefix) {
  await page.mouse.move(...point);
  await page.mouse.down({button: mode === 'context' ? 'right' : 'left'});
  const down = await mark(page, prefix + '-down');
  if (mode === 'long-press') {
    await until(page, at => window.reopenFocusOpen || window.reopenProbe.read().at - at > 650, down);
  }
  await page.mouse.up({button: mode === 'context' ? 'right' : 'left'});
  await mark(page, prefix + '-up');
  await paint(page);
  return page.evaluate(() => window.reopenFocusOpen);
}

async function observe(page, origin, mode, timing, keys, host) {
  await page.goto(`${origin}/?reopen-focus=${mode}${host ? `&host-focus=${host}` : ''}`);
  const trigger = page.locator('#reopen-trigger');
  await trigger.waitFor();
  const {x, y, width, height} = await trigger.boundingBox();
  const point = [x + width / 2, y + height / 2];
  await page.evaluate(installCapture);
  await page.locator('#before').focus();
  assert.ok(await open(page, mode, point, 'first'), `${mode} first gesture must open`);
  await settle(page);
  await paint(page);
  await mark(page, 'initial');
  const row = page.getByRole('menuitem', {name: 'Bravo'});
  if (host === 'action') {
    await row.click();
  } else {
    const {x, y, width, height} = await row.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await until(page, () => window.reopenProbe.read().focus === 'Bravo');
    await page.keyboard.press('Enter');
  }
  await mark(page, 'commit');
  if (host) {
    if (host === 'exit') await page.locator('#after').focus();
    await mark(page, 'host-focus');
  } else {
    if (timing === 'exiting') {
      await until(page, () => {
        const frame = window.reopenProbe.read();
        return frame.exiting && frame.opacity > 0 && frame.opacity < 1;
      });
    } else {
      await settle(page);
      await paint(page);
    }
    await mark(page, 'before-reopen');
    await open(page, mode, point, 'reopen');
    await settle(page);
    await paint(page);
    await mark(page, 'reopened');
    for (const key of keys) {
      if (key === 'Hover Alpha') await page.getByRole('menuitem', {name: 'Alpha'}).hover();
      else if (key === 'Click Charlie') await page.getByRole('menuitem', {name: 'Charlie'}).click();
      else await page.keyboard.press(key);
      await paint(page);
      await mark(page, key);
    }
  }
  await settle(page);
  await paint(page);
  const settled = await mark(page, 'settled');
  await until(page, at => window.reopenProbe.read().at - at >= 100, settled);
  await mark(page, 'stable');
  return page.evaluate(() => {
    const {frames, events, marks} = window.reopenProbe;
    return {frames, events, marks};
  });
}

export async function menuReopenFocus(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 420}, reducedMotion: 'no-preference'});
  const cases = {};
  try {
    for (const mode of plan.modes) {
      cases[mode] = {};
      for (const timing of plan.reopens) {
        cases[mode][timing] = {};
        for (const [name, keys] of Object.entries(plan.keys)) {
          cases[mode][timing][name] = await observe(page, origin, mode, timing, keys, null);
        }
      }
      cases[mode].host = {};
      for (const host of plan.host) {
        cases[mode].host[host] = await observe(page, origin, mode, null, [], host);
      }
    }
  } finally {
    await page.context().close();
  }
  return cases;
}
