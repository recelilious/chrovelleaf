// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {capture, open} from './menu-escape-focus.mjs';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-child-release-cases.json', import.meta.url)));
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));

async function run(page, origin, mode, path) {
  await page.goto(`${origin}/?tab-cycle=${mode}&shape=child-release&escape-focus=outside`);
  await page.locator('#tab-trigger').waitFor();
  await page.evaluate(capture);
  await page.evaluate(() => {
    const read = window.escapeProbe.read;
    const panel = () => {
      const child = document.querySelector('[role="menu"][aria-label="Branch"]')?.closest('[data-trigger]');
      return {childPainted: Boolean(child), childOpacity: child ? Number(getComputedStyle(child).opacity) : 0};
    };
    const input = [];
    const host = [];
    const describe = node => node?.closest('[role="menuitem"]')?.textContent.trim()
      ?? node?.closest('[role="menu"]')?.getAttribute('aria-label') ?? node?.id ?? '';
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'click']) {
      document.addEventListener(type, e => input.push({type, buttons: e.buttons, x: e.clientX, y: e.clientY,
        hit: describe(e.target), ...read(), ...panel()}), true);
    }
    for (const id of ['before', 'after']) {
      document.getElementById(id).addEventListener('click', () => host.push(id));
    }
    window.releaseProbe = {read: () => ({...read(), ...panel(), host: [...host]}), input, describe};
  });
  await page.locator('#before').focus();
  await open(page, mode, [234, 64]);
  await page.waitForFunction(() => {
    const {read, frames} = window.escapeProbe;
    return read().opacity === 1 && frames.some(f => f.open && f.opacity > 0 && f.opacity < 1);
  });
  const row = name => page.getByRole('menuitem', {name, exact: true}).boundingBox();
  const center = ({x, y, width, height}) => [Math.round(x + width / 2), Math.round(y + height / 2)];
  const branch = center(await row('Branch'));
  if (mode === 'keyboard') await page.keyboard.press('ArrowDown');
  else await page.mouse.move(...branch);
  await page.waitForFunction(() => window.escapeProbe.read().focus === 'Branch');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => {
    const panel = document.querySelector('[role="menu"][aria-label="Branch"]')?.closest('[data-trigger]');
    return window.escapeProbe.read().focus === 'Child first' && panel
      && getComputedStyle(panel).opacity === '1' && panel.getAnimations().length === 0;
  });
  const parent = await page.getByRole('menu', {name: 'Commands', exact: true}).boundingBox();
  const child = await page.getByRole('menu', {name: 'Branch', exact: true}).boundingBox();
  const alpha = center(await row('Alpha'));
  const blocked = center(await row('Blocked'));
  const last = center(await row('Child last'));
  const disabled = center(await row('Child disabled'));
  assert.ok(child.x > parent.x, 'child is to the right in this fixture');
  const rootRight = parent.x + parent.width;
  const gapX = child.x > rootRight ? (rootRight + child.x) / 2 : rootRight + 3;
  const gapY = child.x > rootRight ? child.y + child.height / 2 : child.y - 4;
  const targets = {child: last, 'child-disabled': disabled, 'child-padding': [last[0], Math.round(child.y + 3)],
    parent: alpha, 'parent-disabled': blocked, 'parent-padding': [alpha[0], Math.round(parent.y + 3)],
    branch, gap: [Math.round(gapX), Math.round(gapY)], outside: [85, 64], 'outside-move': [40, 365]};
  const reverse = path.startsWith('reverse');
  const start = reverse ? last : targets.outside;
  const end = reverse ? targets.outside : targets[path.replace(/-held$/, '')];
  const hit = await page.evaluate(([x, y]) => window.releaseProbe.describe(document.elementFromPoint(x, y)), end);
  const states = {};
  const mark = async name => { states[name] = await page.evaluate(() => window.releaseProbe.read()); };
  await page.mouse.move(...start);
  await mark('ready');
  await page.mouse.down();
  await mark('down');
  if (start !== end) await page.mouse.move(...end);
  await mark('move');
  if (path.endsWith('-held')) {
    await page.waitForTimeout(320);
    await mark('held');
  }
  await page.mouse.up();
  await mark('up');
  await frame(page);
  await mark('frame');
  await page.waitForTimeout(360);
  await mark('settled');
  const evidence = await page.evaluate(() => ({
    input: window.releaseProbe.input, frames: window.escapeProbe.frames, focus: window.escapeProbe.focus
  }));
  return {states, targets: {start, end, hit, parent, child}, ...evidence};
}

export async function menuChildRelease(browser, origin) {
  const page = await browser.newPage({viewport: {width: 640, height: 420}});
  page.setDefaultTimeout(3200);
  try {
    const cases = {};
    for (const mode of plan.modes) {
      cases[mode] = {};
      for (const path of [...plan.paths, ...(mode === 'press' ? plan.timed : [])]) {
        try {
          const trace = await run(page, origin, mode, path);
          cases[mode][path] = trace;
          console.log(mode, path, trace.targets.hit, Object.values(trace.states).map(s =>
            [s.open ? 'root' : s.painted ? 'exit' : 'gone', s.child ? 'child' : s.childPainted ? 'child-exit' : 'none',
              s.focus, s.events.map(e => e[1]).join(',')].join('/')).join(' '));
        } catch (error) {
          throw new Error(`${mode}/${path}`, {cause: error});
        }
      }
    }
    return cases;
  } finally {
    await page.context().close();
  }
}
