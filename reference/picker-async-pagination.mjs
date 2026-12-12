// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

const option = (id, label) => ({id, label});
const short = [option('a', 'Alpha'), option('b', 'Beta'), option('disabled', 'Disabled'), option('c', 'Charlie')];
const long = [...short, ...Array.from({length: 76}, (_, index) => option('long-' + index, 'Row ' + index))];
const loading = 'Loading…';
const loadingMore = 'Loading more…';

async function openPage(browser, origin, mode, motion) {
  const page = await browser.newPage({
    viewport: {width: 640, height: 470}, locale: 'en-US', reducedMotion: motion,
  });
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await page.goto(origin + '/?picker-paging=' + mode);
  await page.waitForFunction(() => Boolean(window.pickerPaging?.events));
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), motion === 'reduce');
  return page;
}

function probe(page) {
  const trigger = page.getByRole('button', {name: /Destination/});
  const list = page.getByRole('listbox');
  const progress = name => page.locator('[role=progressbar][aria-label="' + name + '"]');
  const pending = id => page.waitForFunction(id => window.pickerPaging.pending(id), id);
  const release = (id, items, cursor) => page.evaluate(
    ({id, items, cursor}) => window.pickerPaging.release(id, items, cursor), {id, items, cursor});
  const close = async () => {
    await page.waitForFunction(() => {
      const listbox = document.activeElement?.closest('[role=listbox]');
      if (!listbox) return false;
      for (let node = listbox; node; node = node.parentElement) {
        if (node.hasAttribute('data-entering') || getComputedStyle(node).opacity !== '1' || node.getAnimations().length > 0) return false;
      }
      return true;
    });
    await page.keyboard.press('Escape');
    await list.waitFor({state: 'hidden'});
    await page.waitForFunction(() => document.activeElement?.matches('button[aria-haspopup="listbox"]'));
  };
  const describe = () => page.evaluate(() => {
    function measure(node) {
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      return {x: rect.x, y: rect.y, width: rect.width, height: rect.height};
    }
    const button = document.querySelector('button[aria-haspopup="listbox"]');
    const listbox = document.querySelector('[role=listbox]');
    let scroller = listbox;
    while (scroller?.parentElement && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    const active = document.activeElement;
    const virtual = document.getElementById(listbox?.getAttribute('aria-activedescendant'));
    const owner = active === button ? 'trigger' : active === document.body ? 'body'
      : active?.closest('[role=listbox]') ? 'listbox' : 'other';
    return {
      expanded: button?.getAttribute('aria-expanded') === 'true',
      owner,
      active: (virtual ?? active?.closest('[role=option]'))?.textContent.trim() ?? null,
      selected: [...document.querySelectorAll('[role=option][aria-selected=true]')].map(node => node.textContent.trim()),
      trigger: measure(button),
      list: measure(listbox),
      viewport: listbox && scroller ? {
        height: scroller.clientHeight, scrollHeight: scroller.scrollHeight, offset: scroller.scrollTop,
      } : null,
      progress: [...document.querySelectorAll('[role=progressbar]')].map(node => ({
        name: node.getAttribute('aria-label'),
        bounds: measure(node),
        row: measure(node.closest('[role=option]')),
        activeAnimations: node.getAnimations({subtree: true}).length,
        tabIndex: node.tabIndex,
      })),
      events: window.pickerPaging.events,
    };
  });
  const ax = async () => {
    const session = await page.context().newCDPSession(page);
    try {
      const {nodes} = await session.send('Accessibility.getFullAXTree');
      return nodes.filter(node => !node.ignored && node.role?.value === 'progressbar').map(node => ({
        name: node.name?.value,
        focusable: node.properties?.find(prop => prop.name === 'focusable')?.value.value ?? false,
      }));
    } finally {
      await session.detach();
    }
  };
  return {trigger, list, progress, pending, release, close, describe, ax};
}

async function shortTrace(browser, origin, motion) {
  const page = await openPage(browser, origin, 'async', motion);
  const {trigger, list, progress, pending, release, close, describe, ax} = probe(page);
  const trace = {};
  const save = async stage => { trace[stage] = {...await describe(), ax: await ax()}; };
  try {
    await pending('initial');
    await progress(loading).waitFor();
    await save('initial');
    await release('initial', short, 'two');
    await progress(loading).waitFor({state: 'hidden'});
    await trigger.focus();
    await save('closed');
    await trigger.press('ArrowDown');
    await pending('two');
    await progress(loadingMore).waitFor();
    await save('pending');
    await close();
    await save('closedPending');
    await trigger.press('ArrowDown');
    await progress(loadingMore).waitFor();
    await save('reopenedPending');
    await close();
    await release('two', [option('d', 'Delta')], 'three');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await save('completedWhileClosed');
    await trigger.press('ArrowDown');
    await pending('three');
    await progress(loadingMore).waitFor();
    await save('nextPage');
    await release('three', [option('e', 'Echo')]);
    await list.getByRole('option', {name: 'Echo', exact: true}).waitFor();
    await progress(loadingMore).waitFor({state: 'hidden'});
    await save('finalPage');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await list.waitFor({state: 'hidden'});
    await save('selected');
    return trace;
  } catch (error) {
    console.error(JSON.stringify({trace, failure: await describe(), layers: await page.evaluate(() => {
      const layers = [];
      for (let node = document.querySelector('[role=listbox]'); node; node = node.parentElement) {
        layers.push({tag: node.tagName, data: {...node.dataset}, opacity: getComputedStyle(node).opacity,
          animations: node.getAnimations().map(animation => [animation.playState, animation.currentTime])});
      }
      return layers;
    })}));
    throw error;
  } finally {
    await page.close();
  }
}

async function longTrace(browser, origin) {
  const page = await openPage(browser, origin, 'async', 'reduce');
  const {trigger, list, pending, release, describe} = probe(page);
  try {
    await pending('initial');
    await release('initial', long, 'long-next');
    await trigger.press('ArrowDown');
    await list.getByRole('option', {name: 'Beta', exact: true}).waitFor();
    await page.waitForTimeout(150);
    const top = await describe();
    assert(top.viewport.scrollHeight > 2 * top.viewport.height);
    assert.deepEqual(top.events.filter(([kind]) => kind === 'fetch'), [['fetch', 'initial']]);
    const box = await list.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await page.waitForFunction(y => document.querySelector('[role=listbox]').scrollTop > y, top.viewport.offset);
    const middle = await describe();
    assert.equal(middle.events.filter(([kind]) => kind === 'fetch').length, 1);
    const samples = [];
    for (let step = 0; step < 24; step++) {
      const previous = (await describe()).viewport.offset;
      await page.mouse.wheel(0, 100);
      await page.waitForFunction(y => document.querySelector('[role=listbox]').scrollTop > y, previous);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const {viewport, events} = await describe();
      samples.push({offset: viewport.offset, accepted: events.some(([kind, id]) => kind === 'fetch' && id === 'long-next')});
      if (samples.at(-1).accepted) break;
    }
    await pending('long-next');
    const afterThreshold = await describe();
    assert(afterThreshold.viewport.offset > middle.viewport.offset);
    await page.mouse.wheel(0, 500);
    await page.waitForFunction(y => document.querySelector('[role=listbox]').scrollTop > y, afterThreshold.viewport.offset);
    const end = await describe();
    await page.evaluate(() => window.pickerPaging.reload());
    await page.waitForFunction(() => window.pickerPaging.aborted('long-next'));
    await pending('initial');
    await release('initial', short);
    await release('long-next', [option('stale', 'Stale')]);
    await list.getByRole('option', {name: 'Alpha', exact: true}).waitFor();
    assert.equal(await list.getByText('Stale', {exact: true}).count(), 0);
    return {top, middle, samples, afterThreshold, end, fresh: await describe()};
  } finally {
    await page.close();
  }
}

async function rawTrace(browser, origin) {
  const page = await openPage(browser, origin, 'raw', 'reduce');
  const {trigger, list, progress, describe} = probe(page);
  const patch = (state, items) => page.evaluate(({state, items}) => window.pickerPaging.patch(state, items), {state, items});
  try {
    const start = await page.evaluate(() => {
      const start = performance.now();
      window.pickerPaging.patch('loading', []);
      return start;
    });
    await progress(loading).waitFor();
    const initialDelayMs = await page.evaluate(start => performance.now() - start, start);
    const initial = await describe();
    await trigger.press('ArrowDown');
    const emptyInitialAttempt = await describe();
    assert(!emptyInitialAttempt.expanded);
    await trigger.click();
    assert(!(await describe()).expanded);
    await patch('loading', short);
    await trigger.press('ArrowDown');
    await list.waitFor();
    const openInitial = await describe();
    await page.waitForFunction(() => {
      const listbox = document.activeElement?.closest('[role=listbox]');
      if (!listbox) return false;
      for (let node = listbox; node; node = node.parentElement) {
        if (node.hasAttribute('data-entering') || getComputedStyle(node).opacity !== '1' || node.getAnimations().length > 0) return false;
      }
      return true;
    });
    await page.keyboard.press('Escape');
    await list.waitFor({state: 'hidden'});
    await patch('idle', short);
    await page.evaluate(() => window.pickerPaging.setPresentation(true, false));
    await trigger.waitFor();
    assert(await trigger.isDisabled());
    const disabled = await describe();
    await page.evaluate(() => window.pickerPaging.setPresentation(false, true));
    await trigger.waitFor({state: 'hidden'});
    const hidden = await describe();
    await page.evaluate(() => window.pickerPaging.setPresentation(false, false));
    await trigger.press('ArrowDown');
    await page.waitForFunction(() => window.pickerPaging.events.length > 0);
    await patch('loadingMore', short);
    await progress(loadingMore).waitFor();
    const pending = await describe();
    return {initialDelayMs, initial, emptyInitialAttempt, openInitial, disabled, hidden, pending};
  } finally {
    await page.close();
  }
}

export async function pickerAsyncPagination(browser, origin) {
  return {
    normal: await shortTrace(browser, origin, 'no-preference'),
    reduced: await shortTrace(browser, origin, 'reduce'),
    long: await longTrace(browser, origin),
    raw: await rawTrace(browser, origin),
  };
}
