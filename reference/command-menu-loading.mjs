// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

const row = (id, label, disabled = false) => ({id, label, disabled});
const short = [row('a', 'Alpha'), row('disabled', 'Disabled', true), row('b', 'Beta')];
const appended = [...short, row('g', 'Gamma')];
const long = [...short, ...Array.from({length: 77}, (_, index) => row('r' + index, 'Row ' + index))];
const frames = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));

async function capture(page, cdp) {
  const dom = await page.evaluate(() => {
    function bounds(node) {
      if (!node) return null;
      const {x, y, width, height} = node.getBoundingClientRect();
      return {x, y, width, height};
    }
    const menu = document.querySelector('[role=menu]');
    let scroll = menu;
    while (scroll && !['auto', 'scroll'].includes(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
    const focus = document.activeElement;
    const progress = [...(menu?.querySelectorAll('[role=progressbar]') ?? [])].map(node => ({
      name: node.getAttribute('aria-label'), bounds: bounds(node), wrapper: bounds(node.parentElement),
      wrapperRole: node.parentElement.getAttribute('role'), tab: node.tabIndex,
      animations: node.getAnimations({subtree: true}).length,
    }));
    return {
      active: {role: focus?.getAttribute('role'), text: focus?.textContent.trim().slice(0, 55),
        tag: focus?.tagName, inMenu: menu?.contains(focus) ?? false, isMenu: focus === menu},
      bounds: bounds(menu),
      font: menu ? {family: getComputedStyle(menu).fontFamily, size: getComputedStyle(menu).fontSize,
        lineHeight: getComputedStyle(menu).lineHeight} : null,
      viewport: scroll ? {bounds: bounds(scroll), height: scroll.clientHeight, offset: scroll.scrollTop,
        content: scroll.scrollHeight} : null,
      rows: [...(menu?.querySelectorAll('[data-key][role=menuitem]') ?? [])].map(node => ({
        key: node.dataset.key, name: node.textContent.trim(), disabled: node.getAttribute('aria-disabled') === 'true',
        bounds: bounds(node),
      })),
      sentinel: bounds(menu?.querySelector('[data-testid=loadMoreSentinel]')),
      status: menu?.textContent.trim(),
      progress,
      events: window.commandMenuLoading.events,
    };
  });
  const {nodes} = await cdp.send('Accessibility.getFullAXTree');
  return {...dom, ax: nodes.filter(node => !node.ignored && node.role?.value === 'progressbar').map(node => ({
    role: node.role.value, name: node.name.value,
    focusable: node.properties?.find(property => property.name === 'focusable')?.value.value ?? false,
  }))};
}

async function fresh(browser, origin, standalone, scroll, french = false, options = {}) {
  const page = await browser.newPage({viewport: {width: 640, height: 470}, hasTouch: french,
    reducedMotion: french ? 'reduce' : 'no-preference', locale: french ? 'fr-FR' : 'en-US'});
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await page.goto(origin + '/?command-loading=' + (standalone ? 'standalone' : 'trigger')
    + (scroll ? '&scroll' : '') + (french ? '&option-locale=fr-FR' : '')
    + (options.size ? '&command-size=' + options.size : '') + (options.raw ? '&command-raw' : ''));
  await page.waitForFunction(() => Boolean(window.commandMenuLoading));
  if (process.argv.includes('--command-arial')) {
    await page.addStyleTag({content: '[role=menu] { font-family: Arial !important; }'});
  }
  const cdp = await page.context().newCDPSession(page);
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), french);
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), french);
  const menu = page.getByRole('menu');
  const trigger = page.getByRole('button', {name: 'Actions'});
  const patch = (phase, rows, paging = false) => page.evaluate(
    ({phase, rows, paging}) => window.commandMenuLoading.patch(phase, rows, paging), {phase, rows, paging});
  const open = async () => {
    if (!standalone) {
      await trigger.press('ArrowDown');
      await menu.waitFor();
      await page.waitForFunction(() => {
        const node = document.querySelector('[role=menu]')?.closest('[data-placement]');
        return node && !node.hasAttribute('data-entering') && !node.hasAttribute('data-exiting')
          && node.getAnimations().length === 0 && getComputedStyle(node).opacity === '1';
      });
    } else {
      await page.getByRole('button', {name: 'Before'}).focus();
      await page.keyboard.press('Tab');
    }
  };
  const pointPress = async target => {
    const box = await target.boundingBox();
    assert(box);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (french) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  const close = async () => {
    if (!standalone) {
      await page.keyboard.press('Escape');
      await menu.waitFor({state: 'hidden'});
      await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Actions');
    }
  };
  return {page, menu, patch, open, close, pointPress, snapshot: async () => {
    await frames(page);
    return capture(page, cdp);
  }};
}

async function shortTrace(browser, origin, standalone, french) {
  const {page, menu, patch, open, close, pointPress, snapshot} = await fresh(browser, origin, standalone, false, french);
  const trace = {};
  const save = async stage => { trace[stage] = await snapshot(); };
  try {
    await open();
    await save('initial');
    await page.keyboard.press('Enter');
    await save('initialEnter');
    await patch('loading', short);
    await save('refresh');
    await page.getByRole('menuitem', {name: 'Alpha'}).focus();
    await patch('idle', short, true);
    await save('idle');
    await patch('loadingMore', short, true);
    await save('pending');
    await patch('error', short, true);
    await save('error');
    await patch('loadingMore', short);
    await save('retry');
    await patch('idle', appended);
    await save('append');
    await page.keyboard.press('ArrowDown');
    await save('next');
    await page.keyboard.press('Enter');
    if (!standalone) {
      await menu.waitFor({state: 'hidden'});
      await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Actions');
    }
    await save('keyboard');
    if (!standalone) await open();
    await pointPress(page.getByRole('menuitem', {name: 'Disabled'}));
    await save('disabled');
    if (!standalone && trace.disabled.events.findLast(event => event.type === 'open')?.value === false) {
      await menu.waitFor({state: 'hidden'});
      await open();
    }
    await pointPress(page.getByRole('menuitem', {name: 'Gamma'}));
    if (!standalone) await menu.waitFor({state: 'hidden'});
    await save('pointer');
    if (!standalone) await open();
    await patch('idle', []);
    await save('empty');
    await close();
    return trace;
  } catch (error) {
    console.error(JSON.stringify({trace, last: await snapshot()}));
    throw error;
  } finally {
    await page.close();
  }
}

async function scrollTrace(browser, origin, standalone) {
  const {page, patch, open, close, snapshot} = await fresh(browser, origin, standalone, true);
  const trace = {};
  try {
    await patch('idle', long, true);
    await open();
    trace.top = await snapshot();
    assert.equal(trace.top.events.filter(event => event.type === 'intent').length, 0);
    const step = offset => page.evaluate(offset => {
      let scroll = document.querySelector('[role=menu]');
      while (scroll && !['auto', 'scroll'].includes(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
      scroll.scrollTop = offset;
    }, offset);
    const {x, y} = trace.top.viewport.bounds;
    await page.mouse.move(x + 2, y + 25);
    await page.mouse.wheel(0, 90);
    await page.waitForFunction(() => {
      let scroll = document.querySelector('[role=menu]');
      while (scroll && !['auto', 'scroll'].includes(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
      return scroll?.scrollTop > 0;
    });
    trace.wheel = await snapshot();
    await page.keyboard.press('Home');
    const bottom = trace.top.viewport.content - trace.top.viewport.height;
    for (let offset = bottom - 400; offset <= bottom; offset += 10) {
      await step(offset);
      const sample = await snapshot();
      if (sample.events.some(event => event.type === 'intent')) {
        trace.threshold = sample;
        break;
      }
      trace.beforeThreshold = sample;
    }
    assert(trace.threshold);
    await step(0);
    trace.outside = await snapshot();
    await step(bottom);
    trace.reentry = await snapshot();
    await patch('loadingMore', long);
    trace.pending = await snapshot();
    await step(trace.pending.viewport.content - trace.pending.viewport.height);
    trace.pendingVisible = await snapshot();
    await step(trace.pending.viewport.offset);
    await patch('idle', [...long, row('z', 'Last command')]);
    trace.appended = await snapshot();
    await page.keyboard.press('End');
    trace.end = await snapshot();
    await close();
    return trace;
  } finally {
    await page.close();
  }
}

async function geometryTrace(browser, origin, standalone, french, size) {
  const {page, patch, open, snapshot} = await fresh(browser, origin, standalone, false, french, {size, raw: true});
  try {
    await open();
    const initial = await snapshot();
    await patch('loadingMore', short, true);
    const pending = await snapshot();
    await patch('error', short, true);
    const error = await snapshot();
    await patch('idle', short, true);
    const idle = await snapshot();
    await page.getByRole('menuitem', {name: 'Beta'}).focus();
    await patch('idle', [short[0], short[1], row('g', 'Gamma')], true);
    const replaced = await snapshot();
    return {initial, pending, error, idle, replaced};
  } finally {
    await page.close();
  }
}

export async function commandMenuLoading(browser, origin) {
  const report = {};
  for (const [name, standalone] of [['standalone', true], ['trigger', false]]) {
    report[name] = {fine: await shortTrace(browser, origin, standalone, false),
      coarseFrench: await shortTrace(browser, origin, standalone, true),
      scroll: await scrollTrace(browser, origin, standalone), geometry: {}};
    for (const size of ['S', 'M', 'L', 'XL']) {
      for (const french of [false, true]) {
        report[name].geometry[size + (french ? '-coarse' : '-fine')] = await geometryTrace(browser, origin, standalone, french, size);
      }
    }
  }
  return report;
}
