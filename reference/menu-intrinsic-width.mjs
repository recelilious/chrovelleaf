// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-intrinsic-cases.json', import.meta.url)));

async function snapshot(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForFunction(() => !document.querySelector('[data-entering],[data-exiting]') &&
    !document.getAnimations().some(animation => animation.playState === 'running'), null, {timeout:3000});
  return page.evaluate(() => {
    const rect = node => {
      const {x, y, width, height} = node.getBoundingClientRect();
      return {x, y, width, height};
    };
    const style = element => {
      const css = getComputedStyle(element);
      return {font:css.fontFamily, fontSize:css.fontSize, lineHeight:css.lineHeight,
        padding:[css.paddingLeft, css.paddingRight], maxWidth:css.maxWidth, columns:css.gridTemplateColumns};
    };
    const trigger = document.querySelector('button[aria-haspopup]');
    const panels = [...document.querySelectorAll('[role=menu]')].map(menu => {
      const popup = menu.closest('[data-placement]');
      const rows = [...menu.querySelectorAll('[role=menuitem]')].map(row => {
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        const range = new Range();
        const lines = new Set();
        while (walker.nextNode()) {
          if (!walker.currentNode.textContent.trim()) continue;
          range.selectNodeContents(walker.currentNode);
          for (const rect of range.getClientRects()) lines.add(Math.round(rect.y));
        }
        return {name:row.textContent.trim(), bounds:rect(row), lines:lines.size, style:style(row)};
      });
      return {bounds:rect(popup), placement:popup.dataset.placement, style:style(menu), rows};
    });
    return {trigger:rect(trigger), triggerStyle:style(trigger), panels, events:window.menuTrace};
  });
}

async function profile(browser, origin, options) {
  const {width, density, control, label, size = 'M', fixed = false, live = false} = options;
  const touch = density === 'coarse';
  const context = await browser.newContext({viewport:{width, height:844}, deviceScaleFactor:1,
    hasTouch:touch, isMobile:touch, reducedMotion:'reduce'});
  try {
    const page = await context.newPage();
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const query = new URLSearchParams({'intrinsic-menu':'', control, label, size});
    if (fixed) query.set('fixed', '');
    await page.goto(origin + '/?' + query);
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), touch);
    const press = locator => touch ? locator.tap() : locator.click();
    await press(page.getByRole('button', {name:'Actions', exact:true}));
    const more = page.getByRole('menuitem', {name:'More', exact:true});
    await more.waitFor();
    const opened = await snapshot(page);
    await press(more);
    await page.getByRole('menuitem', {name:'PDF', exact:true}).waitFor();
    const expanded = await snapshot(page);
    if (live) {
      const change = {label:plan.updatedRoot, child:plan.updatedChild, trigger:plan.updatedTrigger};
      await page.evaluate(update => window.updateIntrinsicMenu(update), change);
      await page.getByRole('button', {name:change.trigger, exact:true}).waitFor();
      const updated = await snapshot(page);
      assert(!updated.events.some(event => event[0] === 'action'));
      return {...options, opened, expanded, updated, events:updated.events};
    }
    await press(page.getByRole('menuitem', {name:'PDF', exact:true}));
    await page.waitForFunction(() => !document.querySelector('[role=menu]'));
    const events = await page.evaluate(() => window.menuTrace);
    assert.deepEqual(events, [['open', true], ['action', 'pdf'], ['open', false]]);
    return {...options, opened, expanded, events};
  } finally {
    await context.close();
  }
}

export async function intrinsicMenuWidths(browser, origin) {
  const cases = [];
  for (const width of plan.widths) {
    for (const density of plan.densities) {
      for (const control of plan.controls) {
        for (const label of plan.labels) cases.push(await profile(browser, origin, {width, density, control, label}));
      }
    }
  }
  for (const density of plan.densities) {
    for (const size of ['S', 'L', 'XL']) {
      cases.push(await profile(browser, origin, {width:820, density, control:'menu-trigger', label:plan.labels.at(-1), size}));
    }
    for (const fixed of [false, true]) {
      cases.push(await profile(browser, origin, {width:820, density, control:'menu-trigger', label:'A', fixed, live:true}));
    }
  }
  return cases;
}
