// SPDX-License-Identifier: Apache-2.0
import {readFile} from 'node:fs/promises';
import {capture, open} from './menu-escape-focus.mjs';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-outside-cases.json', import.meta.url)));

async function run(page, origin, mode, path) {
  const shape = path === 'nested' ? 'nested' : 'row';
  const callback = path === 'callback' ? 'host-callback' : 'outside';
  await page.goto(`${origin}/?tab-cycle=${mode}&shape=${shape}&escape-focus=${callback}`);
  await page.locator('#tab-trigger').waitFor();
  await page.evaluate(capture);
  await page.evaluate(() => {
    window.hostPress = [];
    for (const id of ['before', 'after']) {
      document.getElementById(id).addEventListener('click', () => window.hostPress.push(id));
    }
  });
  await page.locator('#before').focus();
  await open(page, mode, [234, 64]);
  await page.waitForFunction(() => {
    const {read, frames} = window.escapeProbe;
    return read().opacity === 1 && frames.some(f => f.open && f.opacity > 0 && f.opacity < 1);
  }, null, {timeout: 3000});
  const row = async name => {
    const rect = await page.getByRole('menuitem', {name, exact: true}).boundingBox();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  };
  const alpha = await row('Alpha');
  const outside = [85, 64];
  const states = {};
  const mark = async name => {
    states[name] = await page.evaluate(() => ({...window.escapeProbe.read(), host: [...window.hostPress]}));
  };
  if (path === 'nested') {
    if (mode === 'keyboard') await page.keyboard.press('ArrowDown');
    else await page.mouse.move(...await row('Branch'));
    await page.waitForFunction(() => window.escapeProbe.read().focus === 'Branch');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => {
      const panel = document.querySelector('[role="menu"][aria-label="Branch"]')?.closest('[data-trigger]');
      return window.escapeProbe.read().focus === 'Child first' && panel
        && getComputedStyle(panel).opacity === '1' && panel.getAnimations().length === 0;
    });
  } else {
    if (mode === 'keyboard') await page.keyboard.press('ArrowDown');
    else await page.mouse.move(...await row('Bravo'));
    await page.waitForFunction(() => window.escapeProbe.read().focus === 'Bravo');
  }
  if (path === 'host-focused') await page.locator('#after').focus();
  await mark('ready');
  const button = path === 'secondary' ? 'right' : 'left';
  const start = path === 'trigger' ? [234, 64] : path === 'leave-row' ? alpha
    : path === 'disabled' ? await row('Blocked') : outside;
  await page.mouse.move(...start);
  await page.mouse.down({button});
  await mark('down');
  if (path === 'enter-row') await page.mouse.move(...alpha);
  if (path === 'enter-disabled') await page.mouse.move(...await row('Blocked'));
  if (path === 'enter-padding') await page.mouse.move(alpha[0], alpha[1] - 20);
  if (path === 'leave-row') await page.mouse.move(...outside);
  await page.mouse.up({button});
  await mark('up');
  if (path === 'exit-host') {
    await page.waitForFunction(() => {
      const x = window.escapeProbe.read();
      return !x.open && x.opacity > 0 && x.opacity < 1;
    }, null, {timeout: 1200});
    await page.mouse.click(363, 64);
    await mark('second');
  }
  await page.waitForTimeout(75);
  await mark('during');
  await page.waitForTimeout(275);
  await mark('settled');
  return states;
}

export async function menuOutside(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 420}});
  page.setDefaultTimeout(3200);
  const cases = {};
  try {
    for (const mode of plan.modes) {
      cases[mode] = {};
      for (const path of [...plan.paths, ...(plan.extra[mode] ?? [])]) {
        const states = await run(page, origin, mode, path);
        cases[mode][path] = states;
        console.log(mode, path, Object.values(states).map(x =>
          [x.open ? 'open' : x.painted ? 'exit' : 'gone', x.focus, x.host.join('+'), x.events.map(e=>e[1]).join(',')].join('/')).join(' '));
      }
    }
  } finally {
    await page.context().close();
  }
  return cases;
}
