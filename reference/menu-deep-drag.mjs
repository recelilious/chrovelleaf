// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {capture} from './menu-escape-focus.mjs';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-deep-drag-cases.json', import.meta.url)));
const capturePlan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-windows-capture-cases.json', import.meta.url)));
const outside = [317, 25];

async function run(page, origin, layout, path, reduced, cross = null) {
  await page.goto(`${origin}/?tab-cycle=press&shape=deep-drag&escape-focus=outside&trigger-x=${layout.x}${layout.rtl ? '&rtl' : ''}`);
  const trigger = page.locator('#tab-trigger');
  await trigger.waitFor();
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
    reduced, 'Chromium motion media query');
  await page.evaluate(capture);
  await page.evaluate(() => {
    const labels = ['Commands', 'Branch', 'Inner'];
    const state = () => {
      const menus = labels.map(label => document.querySelector(`[role=menu][aria-label="${label}"]`));
      const panels = menus.map(menu => menu?.closest('[data-trigger]'));
      return {...window.escapeProbe.read(),
        levels: panels.map(panel => Boolean(panel && !panel.hasAttribute('data-exiting'))),
        paint: panels.map(panel => panel ? Number(getComputedStyle(panel).opacity) : null),
        bounds: menus.map(menu => menu?.getBoundingClientRect().toJSON() ?? null)};
    };
    const events = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click']) {
      document.addEventListener(type, event => events.push({type, button: event.button,
        buttons: event.buttons, pointerId: event.pointerId, trusted: event.isTrusted, point: [event.clientX,event.clientY],
        receiver: event.target.closest('[data-testid=underlay]') ? 'underlay'
          : event.target.closest('[role=menu]')?.getAttribute('aria-label') ?? event.target.tagName,
        hit: event.target.closest('[role=menuitem]')?.textContent.trim() ?? '', ...state()}), true);
    }
    const host = [];
    for (const id of ['before','after']) document.getElementById(id).addEventListener('click', () => host.push(id));
    window.deep = {state, events, host};
  });
  const row = async label => {
    const item = page.getByRole('menuitem', {name: label, exact: true, includeHidden: true});
    if (!await item.count()) return null;
    return item.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const y = Math.round(rect.y + rect.height / 2);
      for (const fraction of [0.5, 0.25, 0.75, 0.1, 0.9]) {
        const x = Math.round(rect.x + fraction * rect.width);
        if (node.contains(document.elementFromPoint(x, y))) return [x, y];
      }
      return rect.width && rect.height ? [Math.round(rect.x + rect.width / 2), y] : null;
    });
  };
  const marks = {};
  const mark = async name => { marks[name] = await page.evaluate(() => window.deep.state()); };
  const forward = layout.rtl ? 'ArrowLeft' : 'ArrowRight';
  const growth = path.endsWith('-grow');
  const fromTrigger = cross?.origin === 'trigger' || path === 'opener-grow';
  await trigger.focus();
  if (!fromTrigger) {
    await page.keyboard.press('ArrowDown');
    if (!growth) {
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press(forward);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press(forward);
    }
    await page.waitForFunction(growth => {
      const s = window.deep.state();
      return growth ? s.paint[0] === 1 : s.levels.every(Boolean) && s.paint.every(p => p === 1)
        && s.focus === 'Grand first';
    }, growth);
  }
  const box = await trigger.boundingBox();
  const opener = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  if (cross) {
    const origin = fromTrigger ? opener : await row('Grand last');
    assert(origin, 'held gesture starts at its intended element');
    const receiver = [317, 25];
    await mark('prepared');
    await page.mouse.move(...origin);
    await page.mouse.down();
    await mark('down');
    if (fromTrigger) await page.waitForFunction(() => window.deep.state().paint[0] === 1);
    await page.mouse.move(...receiver);
    await mark('crossed');
    if (cross.interruption === 'release-capture') {
      await page.evaluate(([x,y]) => {
        const press = window.deep.events.find(event => event.type === 'pointerdown');
        document.elementFromPoint(x,y)?.dispatchEvent(new PointerEvent('pointercancel', {
          bubbles:true, pointerId:press.pointerId, pointerType:'mouse', isPrimary:true,
          clientX:x, clientY:y, button:0, buttons:0,
        }));
      }, origin);
    }
    let destination = receiver;
    if (cross.destination === 'menu') {
      destination = await row(fromTrigger ? 'Alpha' : 'Grand last');
      assert(destination, 'enabled return destination');
      await page.mouse.move(...destination);
    }
    await mark('before-up');
    await page.mouse.up();
    await mark('up');
    await page.waitForTimeout(360);
    await mark('settled');
    const gestureInput = await page.evaluate(() => window.deep.events.slice());
    const recovery = {};
    if (!marks.settled.open) {
      await page.mouse.click(...opener);
      await page.waitForFunction(() => window.deep.state().paint[0] === 1);
      recovery.opened = await page.evaluate(() => window.deep.state());
    }
    const label = marks.settled.levels[2] ? 'Grand last' : 'Alpha';
    const choice = await row(label);
    assert(choice, 'recovery has an enabled command');
    await page.mouse.move(...choice);
    await page.waitForFunction(({choice, label}) =>
      document.elementFromPoint(...choice)?.closest('[role=menuitem]')?.textContent.trim() === label, {choice, label});
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(360);
    recovery.end = await page.evaluate(() => window.deep.state());
    recovery.input = (await page.evaluate(() => window.deep.events)).slice(gestureInput.length);
    return {marks, start:origin, end:destination, input:gestureInput, recovery};
  }
  const reverse = path.startsWith('reverse');
  const fromRow = path === 'root-to-leaf';
  const original = fromRow ? new Map([
    ['Inner', await row('Inner')], ['Grand last', await row('Grand last')]
  ]) : new Map();
  const point = async label => await row(label) ?? original.get(label);
  const move = async label => {
    const at = await point(label);
    if (at) await page.mouse.move(...at);
    return at;
  };
  const start = fromTrigger ? opener : reverse ? await row('Grand last') : fromRow ? await row('Alpha') : outside;
  assert.ok(start, 'visible drag origin');
  await mark('prepared');
  await page.mouse.move(...start);
  await mark('ready');
  await page.mouse.down();
  await mark('down');
  if (growth) await page.waitForTimeout(275);
  if (reverse) {
    await move('Inner');
    await mark('child');
    await move('Branch');
    await mark('root');
  } else {
    await move('Branch');
    if (growth) await page.waitForTimeout(330);
    await mark('root');
    await move('Inner');
    if (growth) await page.waitForTimeout(330);
    await mark('child');
    if (['branch', 'ancestor', 'outside'].includes(path)) {
      assert.ok(await move('Grand first'), 'grandchild transit row');
      await page.waitForTimeout(65);
    }
  }
  const target = {disabled:'Grand disabled',branch:'Inner',ancestor:'Alpha','reverse-ancestor':'Alpha',
    padding:null,outside:null,'reverse-outside':null}[path];
  const targetLabel = target === undefined ? 'Grand last' : target;
  let end = targetLabel ? await point(targetLabel) : outside;
  if (path === 'padding') {
    const {x, y, width} = await page.getByRole('menu', {name:'Inner'}).boundingBox();
    end = [Math.round(x + width / 2), Math.round(y + 3)];
  }
  assert.ok(end || growth, 'visible release destination');
  if (end) await page.mouse.move(...end);
  if (path === 'branch') {
    // Require the named receiver after the safe-corridor timeout if it
    // temporarily puts the parent pane behind the underlay.
    await page.waitForFunction(([x, y]) =>
      document.elementFromPoint(x, y)?.closest('[role=menuitem]')?.textContent.trim() === 'Inner', end);
  }
  await mark('before-up');
  await page.mouse.up();
  await mark('up');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await mark('frame');
  await page.waitForTimeout(360);
  await mark('settled');
  const evidence = await page.evaluate(() => ({input:window.deep.events,host:window.deep.host,
    focus:window.escapeProbe.focus}));
  return {marks, start, end, targetLabel, ...evidence};
}

export async function menuDeepDrag(browser, origin, reduced, windowsCapture = false) {
  const page = await browser.newPage({viewport:{width:640,height:420},
    reducedMotion: reduced ? 'reduce' : 'no-preference'});
  page.setDefaultTimeout(4000);
  try {
    const matrix = {};
    const layouts = windowsCapture ? [plan.layouts[0]] : plan.layouts;
    for (const layout of layouts) {
      matrix[layout.id] = {};
      for (const path of windowsCapture ? capturePlan.browser : plan.paths) {
        const trace = await run(page, origin, layout, path, reduced).catch(error => {
          throw new Error(`${layout.id}/${path}`, {cause:error});
        });
        matrix[layout.id][path] = trace;
        console.log(layout.id, path, Object.values(trace.marks).map(s =>
          [s.levels.map(Number).join(''),s.focus,s.events.map(e=>e[1]).join(',')].join('/')).join(' '));
      }
    }
    return matrix;
  } finally {
    await page.context().close();
  }
}

export async function menuCrossProcess(browser, origin) {
  const cases = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-cross-process-cases.json', import.meta.url)));
  const page = await browser.newPage({viewport:{width:640,height:420}, reducedMotion:'no-preference'});
  page.setDefaultTimeout(4000);
  try {
    const traces = {};
    for (const item of cases) {
      if (item.interruption === 'foreground-peer') continue;
      try {
        traces[item.id] = await run(page, origin, plan.layouts[0], item.id, false, item);
      } catch (error) {
        throw new Error(item.id, {cause:error});
      }
    }
    return traces;
  } finally {
    await page.context().close();
  }
}