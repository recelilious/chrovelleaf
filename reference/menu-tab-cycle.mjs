// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-tab-cycle-cases.json', import.meta.url)));
const paint = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const until = (page, test) => page.waitForFunction(test, undefined, {timeout: 2300});

function capture() {
  const read = () => {
    const root = document.querySelector('[role="menu"][aria-label="Commands"]');
    const overlay = root?.closest('[data-trigger]');
    const active = document.activeElement;
    const row = active?.closest('[role="menuitem"]');
    const focusedMenu = active?.closest('[role="menu"]');
    const marker = root?.querySelector('[role="menuitem"][tabindex="0"]');
    const child = document.querySelector('[role="menu"][aria-label="Branch"]');
    return {open: window.tabCycleOpen, painted: Boolean(overlay), exiting: overlay?.hasAttribute('data-exiting') ?? false,
      opacity: overlay ? Number(getComputedStyle(overlay).opacity) : 0,
      child: Boolean(child && !child.closest('[data-exiting]')),
      focus: row ? row.textContent.trim() : active === root ? 'menu' : active === child ? 'child-menu'
        : active?.id === 'tab-trigger' ? 'trigger' : active === document.body ? 'body' : active?.id || active?.tagName || '',
      focusedPanel: focusedMenu?.getAttribute('aria-label') ?? null,
      tabStop: marker?.textContent.trim() ?? null,
      actions: window.menuTrace.filter(([name]) => name === 'action').map(([, key]) => key),
    };
  };
  const keys = [];
  const hostEvents = [];
  for (const type of ['keydown', 'keyup']) {
    document.addEventListener(type, event => keys.push(['capture', type, event.key, event.shiftKey, event.repeat]), true);
    document.addEventListener(type, event => keys.push(['bubble', type, event.key, event.shiftKey, event.repeat, event.defaultPrevented]));
    for (const id of ['before', 'after']) {
      document.getElementById(id).addEventListener(type, event =>
        hostEvents.push([id, type, event.key, event.shiftKey, event.repeat]));
    }
  }
  window.tabProbe = {read, keys, hostEvents};
}

async function open(page, mode, point) {
  if (mode === 'keyboard') {
    await page.locator('#tab-trigger').focus();
    await page.keyboard.press('ArrowDown');
  } else {
    const button = mode === 'context' ? 'right' : 'left';
    await page.mouse.move(...point);
    await page.mouse.down({button});
    if (mode === 'long-press') await until(page, () => window.tabCycleOpen);
    await page.mouse.up({button});
  }
  await until(page, () => window.tabCycleOpen);
  await paint(page);
}

async function tap(page, reverse, repeat) {
  if (reverse) await page.keyboard.down('Shift');
  await page.keyboard.down('Tab');
  if (repeat) await page.keyboard.down('Tab');
  await page.keyboard.up('Tab');
  if (reverse) await page.keyboard.up('Shift');
}

async function run(page, origin, mode, path) {
  await page.goto(`${origin}/?tab-cycle=${mode}&shape=${path}`);
  const trigger = page.locator('#tab-trigger');
  await trigger.waitFor();
  const {x, y, width, height} = await trigger.boundingBox();
  const point = [x + width / 2, y + height / 2];
  await page.evaluate(capture);
  await page.locator('#before').focus();
  await open(page, mode, point);
  await until(page, () => window.tabProbe.read().opacity === 1);
  const states = {};
  const mark = async name => { await paint(page); states[name] = await page.evaluate(() => window.tabProbe.read()); };
  await mark('open');
  if (['row', 'nested', 'forward', 'reverse', 'host'].includes(path)) {
    const label = path === 'nested' ? 'Branch' : 'Bravo';
    if (mode === 'keyboard') await page.keyboard.press('ArrowDown');
    else {
      const bounds = await page.getByRole('menuitem', {name: label}).boundingBox();
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    }
    await page.waitForFunction(label => window.tabProbe.read().focus === label, label, {timeout: 2500});
    await mark('row');
  }
  if (path === 'nested') {
    await page.keyboard.press('ArrowRight');
    await until(page, () => window.tabProbe.read().child);
    await mark('child');
  } else if (['forward', 'reverse', 'host'].includes(path)) {
    await page.keyboard.press('Enter');
    await until(page, () => {
      const {exiting, opacity} = window.tabProbe.read();
      return exiting && opacity > 0 && opacity < 1;
    });
    states.exit = await page.evaluate(() => window.tabProbe.read());
    assert.equal(states.exit.open, false);
    if (path === 'host') await page.locator('#after').focus();
    else await open(page, mode, point);
    await mark('ready');
  }

  if (path === 'host') {
    await until(page, () => !window.tabProbe.read().painted);
    await mark('settled-host');
    await tap(page, true, false);
    await mark('reverse');
  } else if (path === 'forward' || path === 'reverse') {
    await tap(page, path === 'reverse', true);
    await mark('recovery');
    await page.keyboard.press('ArrowDown');
    await mark('navigation');
  } else {
    await tap(page, false, false);
    await mark('forward');
    await tap(page, true, false);
    await mark('reverse');
    await tap(page, false, true);
    await mark('repeat-forward');
    await tap(page, true, true);
    await mark('repeat-reverse');
  }
  await page.keyboard.press('Escape');
  await mark('escape');
  if (path === 'nested') {
    await page.keyboard.press('Escape');
    await mark('root-escape');
  }
  if (!states.escape.open || path === 'nested') await until(page, () => !window.tabProbe.read().painted);
  await mark('settled');
  const events = await page.evaluate(() => ({keyEvents: window.tabProbe.keys, hostEvents: window.tabProbe.hostEvents}));
  return {states, ...events};
}

export async function menuTabCycle(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 420}, reducedMotion: 'no-preference'});
  try {
    const cases = {};
    for (const mode of plan.modes) {
      cases[mode] = {};
      const paths = plan.interruptedModes.includes(mode) ? [...plan.paths, ...plan.interruptedPaths] : plan.paths;
      for (const path of paths) {
        try {
          cases[mode][path] = await run(page, origin, mode, path);
        } catch (error) {
          const state = await page.evaluate(() => ({state: window.tabProbe?.read(), keys: window.tabProbe?.keys}));
          throw new Error(`${mode}/${path} ${JSON.stringify(state)}`, {cause: error});
        }
      }
    }
    return cases;
  } finally {
    await page.context().close();
  }
}
