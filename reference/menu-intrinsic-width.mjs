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
        return {key:row.dataset.key, name:row.textContent.trim(), bounds:rect(row), lines:lines.size, style:style(row)};
      });
      return {bounds:rect(popup), placement:popup.dataset.placement, style:style(menu), rows};
    });
    return {trigger:rect(trigger), triggerStyle:style(trigger), panels, events:window.menuTrace,
      focusKey:document.activeElement?.dataset.key ?? null};
  });
}

async function platformFonts(page, selector = '[role=menuitem]') {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const {root} = await session.send('DOM.getDocument');
    const {nodeId} = await session.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    const {fonts} = await session.send('CSS.getPlatformFontsForNode',{nodeId});
    assert(fonts.some(font=>font.glyphCount>0),'Chromium rendered the menu label using a platform font');
    return fonts;
  } finally {
    await session.detach();
  }
}

async function profile(browser, origin, options) {
  const {width, density, control, label, size = 'M', fixed = false, live = false, edge = 'left'} = options;
  const touch = density === 'coarse';
  const context = await browser.newContext({viewport:{width, height:844}, deviceScaleFactor:1,
    hasTouch:touch, isMobile:touch, reducedMotion:'reduce'});
  try {
    const page = await context.newPage();
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const query = new URLSearchParams({'intrinsic-menu':'', control, label, size, edge});
    if (fixed) query.set('fixed', '');
    await page.goto(origin + '/?' + query);
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), touch);
    const press = locator => touch ? locator.tap() : locator.click();
    await press(page.getByRole('button', {name:'Actions', exact:true}));
    const more = page.getByRole('menuitem', {name:'More', exact:true});
    await more.waitFor();
    const opened = await snapshot(page);
    const fonts = await platformFonts(page);
    await press(more);
    await page.getByRole('menuitem', {name:'PDF', exact:true}).waitFor();
    const expanded = await snapshot(page);
    if (live) {
      const change = {label:plan.updatedRoot, child:plan.updatedChild, trigger:plan.updatedTrigger};
      await page.evaluate(update => window.updateIntrinsicMenu(update), change);
      await page.getByRole('button', {name:change.trigger, exact:true}).waitFor();
      const updated = await snapshot(page);
      assert(!updated.events.some(event => event[0] === 'action'));
      return {...options, opened, expanded, updated, fonts, events:updated.events};
    }
    await press(page.getByRole('menuitem', {name:'PDF', exact:true}));
    await page.waitForFunction(() => !document.querySelector('[role=menu]'));
    const events = await page.evaluate(() => window.menuTrace);
    assert.deepEqual(events, [['open', true], ['action', 'pdf'], ['open', false]]);
    return {...options, opened, expanded, fonts, events};
  } finally {
    await context.close();
  }
}

async function stableColumns(page) {
  const frames = await page.evaluate(async () => {
    const frames = [];
    let count = 0;
    for (let step = 0; step < 140; step++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const menu = document.querySelector('[role=menu]');
      const bounds = [...[menu?.closest('[data-placement]')], ...menu?.querySelectorAll('[role=menuitem]') ?? []]
        .filter(Boolean).map(element => {
          const {x,y,width,height} = element.getBoundingClientRect();
          return [x,y,width,height];
        });
      const signature = JSON.stringify(bounds);
      count = bounds.length && signature === frames.at(-1) ? count + 1 : 1;
      frames.push(signature);
      if (count === 12) return frames;
    }
    throw new Error('Shared menu geometry did not settle');
  });
  return {...await snapshot(page), frames};
}

export async function sharedMenuColumns(browser, origin, matchedFont = false) {
  const cases = [];
  for (const width of plan.widths) for (const density of plan.densities) for (const rtl of [false,true]) {
    const coarse = density === 'coarse';
    const context = await browser.newContext({viewport:{width,height:844}, deviceScaleFactor:1,
      hasTouch:coarse, isMobile:coarse, reducedMotion:'reduce'});
    try {
      const page = await context.newPage();
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const query = new URLSearchParams({'intrinsic-menu':'', control:'shared-columns'});
      if (rtl) query.set('rtl','');
      if (matchedFont) query.set('arial','');
      await page.goto(origin + '/?' + query);
      if (matchedFont) await page.addStyleTag({content:'* { font-family: Arial !important; }'});
      assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches),coarse);
      await page.getByRole('button',{name:'Actions',exact:true}).press('Enter');
      const phases = [await stableColumns(page)];
      const fonts = await platformFonts(page,'[role=menuitem] [slot=label]');
      const match = fonts => assert(fonts.every(font=>font.familyName==='Arial'),JSON.stringify(fonts));
      if (matchedFont) match(fonts);
      const short = 'Keep a local copy';
      const long = 'Archive every document in the selected workspace and include all review notes';
      for (const update of [{description:short}, {shortcut:true}, {description:long},
        {description:short,showExport:false}, {showExport:true}, {description:'',shortcut:false}]) {
        await page.evaluate(change => window.updateIntrinsicMenu(change), update);
        phases.push(await stableColumns(page));
        if (matchedFont && update.shortcut) {
          match(await platformFonts(page,'[role=menuitem] [slot=description]'));
          match(await platformFonts(page,'[role=menuitem] kbd'));
        }
      }
      assert(phases.every(phase => phase.focusKey === 'save'));
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => !document.querySelector('[role=menu]'));
      const events = await page.evaluate(() => window.menuTrace);
      assert.deepEqual(events,[['open',true],['action','save'],['open',false]]);
      cases.push({width,density,rtl,phases,fonts,events});
    } finally {
      await context.close();
    }
  }
  return cases;
}

export async function emptyMenuWidths(browser,origin) {
  const cases = [];
  for (const density of plan.densities) {
    const coarse = density === 'coarse';
    const context = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,
      hasTouch:coarse,isMobile:coarse,reducedMotion:'reduce'});
    try {
      const page = await context.newPage();
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.goto(origin+'/?intrinsic-menu&control=empty-menu');
      assert.equal(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches),coarse);
      await page.getByRole('button',{name:'Actions',exact:true}).press('Enter');
      const status = page.getByText('No results',{exact:true});
      await status.waitFor();
      const opened = await snapshot(page);
      const text = await status.evaluate(node=>{
        const range = document.createRange();
        range.selectNodeContents(node);
        const {x,y,width,height} = range.getBoundingClientRect();
        return {x,y,width,height};
      });
      await page.keyboard.press('Escape');
      await status.waitFor({state:'hidden'});
      const events = await page.evaluate(()=>window.menuTrace);
      assert.deepEqual(events,[['open',true],['open',false]]);
      cases.push({width:390,density,opened,text,events});
    } finally {
      await context.close();
    }
  }
  return cases;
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
    for (const control of plan.controls) {
      const {width, label, edge} = plan.flip;
      cases.push(await profile(browser, origin, {width, density, control, label, edge}));
    }
    for (const size of ['S', 'L', 'XL']) {
      cases.push(await profile(browser, origin, {width:820, density, control:'menu-trigger', label:plan.labels.at(-1), size}));
    }
    for (const fixed of [false, true]) {
      cases.push(await profile(browser, origin, {width:820, density, control:'menu-trigger', label:'A', fixed, live:true}));
    }
  }
  return cases;
}
