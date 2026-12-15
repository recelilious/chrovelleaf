// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-coarse-cases.json', import.meta.url)));
const names = {more:'More', disabled:'SVG', pdf:'PDF', export:'Export'};

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForFunction(() => !document.querySelector('[data-entering],[data-exiting]') &&
    !document.getAnimations().some(animation => animation.playState === 'running'), null, {timeout:3000});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function sample(page) {
  return page.evaluate(() => {
    const rect = node => {
      const {x, y, width, height} = node.getBoundingClientRect();
      return {x, y, width, height};
    };
    const trigger = document.querySelector('button[aria-haspopup]');
    const active = document.activeElement;
    const focus = active === trigger ? 'trigger' : active?.getAttribute('role') === 'menu'
      ? 'menu:' + active.getAttribute('aria-label') : active?.getAttribute('role') === 'menuitem'
        ? 'row:' + active.textContent.trim() : 'window';
    const popups = [...document.querySelectorAll('[role=menu]')].filter(node => !node.closest('[data-exiting]'));
    const panels = popups.map(node => {
      const panel = node.closest('[data-placement]');
      return {name:node.getAttribute('aria-label'), bounds:rect(panel), placement:panel.dataset.placement};
    });
    const rows = popups.flatMap(node => [...node.querySelectorAll('[role=menuitem]')].map(row => ({
      name:row.textContent.trim(), bounds:rect(row), enabled:row.getAttribute('aria-disabled') !== 'true',
    })));
    return {open:trigger.getAttribute('aria-expanded') === 'true', focus, anchor:rect(trigger),
      panels, rows, events:window.menuTrace, input:window.menuCoarsePointers.splice(0)};
  });
}

async function runCase(browser, origin, width, height, edge, control) {
  const context = await browser.newContext({
    viewport:{width, height}, hasTouch:true, isMobile:true, deviceScaleFactor:1, reducedMotion:'reduce',
  });
  try {
    await context.addInitScript(() => {
      const input = window.menuCoarsePointers = [];
      for (const type of ['pointerdown', 'pointerup']) {
        document.addEventListener(type, event => input.push({type, source:event.pointerType}), true);
      }
    });
    const page = await context.newPage();
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + '/?coarse-menu&edge=' + edge + '&control=' + control);
    const trigger = page.getByRole('button', {name:'Actions', exact:true});
    await trigger.waitFor();
    const environment = await page.evaluate(() => ({
      viewport:[innerWidth, innerHeight], coarse:matchMedia('(pointer:coarse)').matches,
      dpr:devicePixelRatio, touchPoints:navigator.maxTouchPoints,
    }));
    assert.deepEqual(environment.viewport, [width, height]);
    assert(environment.coarse && environment.dpr === 1 && environment.touchPoints > 0);
    const session = await context.newCDPSession(page);
    const steps = [];
    for (const tap of plan.taps) {
      const target = tap === 'trigger' ? trigger : tap === 'outside' ? null
        : page.getByRole('menuitem', {name:names[tap], exact:true});
      const bounds = target && await target.boundingBox({timeout:2500});
      assert(bounds || tap === 'outside', 'No touch target for ' + tap);
      const point = bounds ? {x:bounds.x + bounds.width / 2, y:bounds.y + bounds.height / 2}
        : {x:width - 20, y:height / 2};
      const start = performance.now();
      await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[point]});
      if (tap === 'more') await pause(plan.branchHoldMs);
      const down = await sample(page);
      const holdMs = performance.now() - start;
      await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
      await settle(page);
      const up = await sample(page);
      assert.deepEqual(down.input, [{type:'pointerdown', source:'touch'}]);
      assert.deepEqual(up.input, [{type:'pointerup', source:'touch'}]);
      steps.push({tap, holdMs, down, up});
    }
    return {width, height, edge, control, environment, steps};
  } finally {
    await context.close();
  }
}

export async function menuCoarsePopover(browser, origin) {
  const cases = [];
  for (const [width, height] of plan.sizes) {
    for (const edge of plan.edges) {
      for (const control of plan.controls) {
        cases.push(await runCase(browser, origin, width, height, edge, control));
      }
    }
  }
  return cases;
}
