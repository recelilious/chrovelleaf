// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

const item = (id, label) => ({id, label});

async function checkBrowser(browser, origin, kind) {
  const inline = kind === 'autocomplete';
  const page = await browser.newPage({viewport: {width: 640, height: 470}, locale: 'en-US', reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const field = page.getByRole(inline ? 'searchbox' : 'combobox', {name: 'Async results'});
  const options = page.getByRole(inline ? 'menu' : 'listbox');
  const progress = name => page.locator(`[role="progressbar"][aria-label="${name}"]`);
  const option = name => options.getByRole(inline ? 'menuitem' : 'option', {name, exact: true});
  const pending = id => page.waitForFunction(id => window.asyncMenu?.pending(id), id);
  const release = (id, items, cursor) => page.evaluate(({id, items, cursor}) => window.asyncMenu.release(id, items, cursor), {id, items, cursor});
  const focused = () => field.evaluate(element => document.activeElement === element);
  const active = async name => {
    const handle = await field.elementHandle();
    try {
      await page.waitForFunction(({editor, expected}) =>
        (document.getElementById(editor.getAttribute('aria-activedescendant'))?.textContent ?? null) === expected,
      {editor: handle, expected: name});
    } finally {
      await handle.dispose();
    }
  };
  const actions = () => page.evaluate(() => window.asyncMenu.events.filter(([event]) => event === 'action').map(([, key]) => key));
  const cdp = await page.context().newCDPSession(page);
  const result = {};

  async function verifyProgress(name, describesEditor, listed = true) {
    await progress(name).waitFor();
    const {nodes} = await cdp.send('Accessibility.getFullAXTree');
    const node = nodes.find(node => !node.ignored && node.role?.value === 'progressbar' && node.name?.value === name);
    const editor = nodes.find(node => !node.ignored && node.role?.value === (inline ? 'searchbox' : 'combobox')
      && node.name?.value === 'Async results');
    assert(editor, `${kind}: named editor in Chromium AX`);
    assert.equal(Boolean(node), listed, `${kind}: ${name} in Chromium AX`);
    assert(!node?.properties?.some(property => property.name === 'focusable' && property.value.value), name);
    assert.equal(editor.description?.value === name, describesEditor, name);
  }

  try {
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await page.goto(`${origin}/?async-kind=${kind}`);
    await pending('initial');
    await field.focus();
    if (!inline) {
      assert(!await progress('Loading…').isVisible());
      await field.press('ArrowDown');
      await options.getByText('Loading…', {exact: true}).waitFor();
      assert(!await progress('Loading…').isVisible());
      await field.press('Escape');
      await verifyProgress('Loading…', true);
      assert.equal(await field.getAttribute('aria-expanded'), 'false');
      await field.press('ArrowDown');
      await options.getByText('Loading…', {exact: true}).waitFor();
    } else {
      await verifyProgress('Loading…', false);
      assert(await options.getByRole('progressbar', {name: 'Loading…'}).isVisible());
    }
    result.initialPresentation = inline ? 'collection-progress' : 'empty-label-and-field-progress';
    await release('initial', [item('seed', 'Seed')]);
    await option('Seed').waitFor();
    await progress('Loading…').waitFor({state: 'hidden'});

    await field.fill('a');
    await pending('a');
    await option('Seed').waitFor();
    await page.waitForTimeout(300);
    assert(!await progress('Loading…').isVisible());
    await field.fill('ab');
    await pending('ab');
    const start = await page.evaluate(() => performance.now());
    assert(await page.evaluate(() => window.asyncMenu.aborted('a')));
    await page.waitForTimeout(265);
    assert(!await progress('Loading…').isVisible(), `${kind}: no indicator at the older query's deadline`);
    if (!inline) {
      await verifyProgress('Loading…', true, false);
      result.fieldTimingMs = Math.round(await page.evaluate(() => performance.now()) - start);
      assert(result.fieldTimingMs >= 460 && result.fieldTimingMs < 1200, result.fieldTimingMs.toString());
    } else {
      await page.waitForTimeout(300);
      assert(!await progress('Loading…').isVisible());
    }
    await field.press('ArrowDown');
    await active('Seed');
    await release('ab', [item('winner', 'Winner'), item('kept', 'Kept')]);
    await option('Winner').waitFor();
    await progress('Loading…').waitFor({state: 'hidden'});
    await active(null);
    result.removedActive = 'seed';
    await field.press('ArrowDown');
    await active('Winner');
    await release('a', [item('obsolete', 'Obsolete')]);
    await page.waitForTimeout(60);
    assert.equal(await field.inputValue(), 'ab');
    assert(await focused());
    assert(await option('Winner').isVisible());
    assert(!await option('Obsolete').isVisible());
    await active('Winner');
    assert.deepEqual(await actions(), []);
    await field.press('Enter');
    await page.waitForFunction(() => window.asyncMenu.events.some(event => event[0] === 'action'));
    assert.deepEqual(await actions(), ['winner']);
    assert(await focused());
    result.stale = {query: 'ab', active: 'winner', action: 'winner', editorFocused: true};

    await field.fill('none');
    await pending('none');
    await release('none', []);
    await options.getByText('No results', {exact: true}).waitFor();
    await field.press('ArrowDown');
    await active(null);
    await field.press('Enter');
    assert.deepEqual(await actions(), ['winner']);
    result.empty = {label: 'No results', active: null, actions: 0};

    await field.fill('abc');
    await pending('abc');
    await release('abc', [item('shared', 'Shared')], 'next');
    await pending('next');
    await verifyProgress('Loading more…', false);
    assert(await options.getByRole('progressbar', {name: 'Loading more…'}).isVisible());
    await field.press('ArrowDown');
    await active('Shared');
    await release('next', [item('append', 'Appended')]);
    await option('Appended').waitFor();
    await progress('Loading more…').waitFor({state: 'hidden'});
    await active('Shared');
    await field.press('ArrowDown');
    await active('Appended');
    await field.press('Enter');
    await page.waitForFunction(() => window.asyncMenu.events.filter(([type]) => type === 'action').length === 2);
    assert.deepEqual(await actions(), ['winner', 'append']);
    assert(await focused());
    result.append = {retained: 'shared', action: 'append', editorFocused: true};
    result.requests = await page.evaluate(() => window.asyncMenu.events.filter(([type]) => type === 'request').map(([, id]) => id));
    assert.deepEqual(result.requests, ['initial', 'a', 'ab', 'none', 'abc', 'next']);
    return result;
  } catch (error) {
    const state = await page.evaluate(() => ({state: window.asyncMenu?.loadingState, events: window.asyncMenu?.events,
      active: document.activeElement?.outerHTML, text: document.body.innerText,
      sentinel: [...document.querySelectorAll('[data-testid="loadMoreSentinel"]')].map(node => node.getBoundingClientRect().toJSON())}));
    throw new Error(`${kind} ${JSON.stringify(state)}`, {cause: error});
  } finally {
    await page.context().close();
  }
}

export async function asyncLoading(browser, origin) {
  const result = {pageVisibility: {}};
  for (const kind of ['combo', 'autocomplete']) {
    result[kind] = await checkBrowser(browser, origin, kind);
    result.pageVisibility[kind] = await checkPaginationVisibility(browser, origin, kind);
  }
  return result;
}

async function checkPaginationVisibility(browser, origin, kind) {
  const inline = kind === 'autocomplete';
  const page = await browser.newPage({viewport: {width: 640, height: 470}, locale: 'en-US', reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const field = page.getByRole(inline ? 'searchbox' : 'combobox', {name: 'Async results'});
  const popup = page.getByRole('listbox');
  const pageRequests = () => page.evaluate(() => window.asyncMenu.events.filter(([event, id]) => event === 'request' && id === 'next').length);
  const result = {};
  try {
    await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    for (const target of ['Control', 'Parent']) {
      await page.goto(`${origin}/?async-kind=${kind}`);
      await page.waitForFunction(() => window.asyncMenu?.pending('initial'));
      if (!inline) {
        await field.focus();
        await field.press('ArrowDown');
        await popup.waitFor();
      }
      const id = `async-${target.toLowerCase()}`;
      await page.evaluate(id => { document.getElementById(id).hidden = true; }, id);
      await field.waitFor({state: 'hidden'});
      if (!inline) await page.locator('[role="listbox"]').waitFor({state: 'hidden'});
      // Let the observer deliver the pane's visibility change before publishing a new cursor.
      await page.waitForTimeout(140);
      await page.evaluate(() => window.asyncMenu.release('initial', [{id: 'one', label: 'One'}], 'next'));
      await page.waitForFunction(() => window.asyncMenu.loadingState === 'idle' || window.asyncMenu.pending('next'));
      await page.waitForTimeout(140);
      result[`hidden${target}`] = await pageRequests();
      assert.equal(result[`hidden${target}`], 0, `${kind}: hidden ${target.toLowerCase()} (popup visible ${await popup.isVisible()})`);
      await page.evaluate(id => { document.getElementById(id).hidden = false; }, id);
      if (!inline && !await popup.isVisible()) {
        await field.focus();
        await field.press('ArrowDown');
      }
      await page.waitForFunction(() => window.asyncMenu.pending('next'));
      result[`shown${target}`] = await pageRequests();
      assert.equal(result[`shown${target}`], 1, `${kind}: shown ${target.toLowerCase()}`);
    }
    return result;
  } finally {
    await page.context().close();
  }
}
