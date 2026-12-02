import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function captureLoading(browser, origin, output) {
  const results = {chromium: browser.version(), cases: {}, prefetch: {}, presentation: {}};
  const page = await browser.newPage({
    viewport: {width: 420, height: 240}, deviceScaleFactor: 1, colorScheme: 'light',
    locale: 'en-US', reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(8000);
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const subject = page.locator('#subject');
  const grid = subject.getByRole('grid');
  const progress = grid.getByRole('progressbar');
  const setState = state => page.evaluate(state => window.setFixtureLoadingState(state), state);
  const goto = async query => {
    await page.goto(origin + '/?' + query);
    await grid.waitFor();
  };
  const settled = () => page.evaluate(() =>
    new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const observe = async name => {
    await settled();
    results.cases[name] = await grid.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const bar = el.querySelector('[role=progressbar]');
      const bounds = bar?.getBoundingClientRect();
      const loader = bar?.getAttribute('aria-label') === 'Loading more…' ? bar.closest('[role=row]') : null;
      const loadRow = loader?.getBoundingClientRect();
      return {
        viewport: [el.clientWidth, el.clientHeight], scroll: el.scrollTop, extent: el.scrollHeight,
        rows: el.getAttribute('aria-rowcount'),
        visibleRows: el.querySelectorAll('[role=row][data-key]').length,
        empty: el.innerText.trim().includes('No files'), retry: el.innerText.trim().includes('Try again'),
        requests: window.fixtureEvents.filter(([kind]) => kind === 'load-more').length,
        progress: !bar ? null : {
          label: bar.getAttribute('aria-label'), value: bar.getAttribute('aria-valuenow'),
          box: [bounds.x - rect.x, bounds.y - rect.y, bounds.width, bounds.height],
          loader: !loadRow ? null : [loadRow.y - rect.y, loadRow.height]
        }
      };
    });
    await subject.screenshot({path: join(output, 'loading-' + name + '.png')});
  };

  await goto('count=0&state=loading&retry');
  await progress.waitFor();
  await observe('initial');
  await setState('error');
  await grid.getByRole('button', {name: 'Try again'}).waitFor();
  await observe('initial-error');
  await grid.getByRole('button', {name: 'Try again'}).click();
  await progress.waitFor();
  await observe('initial-retry');
  await setState('idle');
  await grid.getByText('No files').waitFor();
  await observe('empty');
  await goto('count=0&default-empty');
  await observe('default-empty');
  await goto('count=0&state=loadingMore&load-more');
  await progress.waitFor();
  await observe('append-empty');

  await goto('count=6&load-more');
  await page.waitForFunction(() => window.fixtureEvents.some(([kind]) => kind === 'load-more'));
  await observe('append-ready');
  await setState('loadingMore');
  await progress.waitFor();
  await grid.evaluate(el => el.scrollTop = el.scrollHeight);
  await observe('appending');
  await setState('error');
  await progress.waitFor({state: 'detached'});
  await observe('append-error');
  await setState('loadingMore');
  await progress.waitFor();
  await grid.evaluate(el => el.scrollTop = el.scrollHeight);
  await observe('append-retry');
  await page.evaluate(() => window.completeFixtureAppend());
  await progress.waitFor({state: 'detached'});
  await grid.locator('[data-key="row-6"]').waitFor({state: 'attached'});
  await observe('append-complete');

  for (const width of [320, 220]) {
    await goto('count=30&load-more&width=' + width);
    // Approach the sentinel without jumping past the effective root margin.
    const events = [];
    for (const remaining of [340, 240, 200, 180, 160, 159, 158, 157, 120, 40, 0]) {
      await grid.evaluate((el, remaining) => el.scrollTop = el.scrollHeight - el.clientHeight - remaining, remaining);
      await settled();
      const observed = await grid.evaluate(el => ({
        remaining: el.scrollHeight - el.clientHeight - el.scrollTop,
        requested: window.fixtureEvents.filter(([kind]) => kind === 'load-more').length
      }));
      events.push(observed);
      if (observed.requested) break;
    }
    assert(events.at(-1).requested > 0, 'expected the load-more observer to fire');
    results.prefetch[width] = events;
  }

  await page.goto(origin + '/?count=2&load-more&hidden');
  await subject.waitFor({state: 'attached'});
  const requests = () => page.evaluate(() => window.fixtureEvents.filter(([kind]) => kind === 'load-more').length);
  const present = display => subject.evaluate((el, display) => el.style.display = display, display);
  const tracePresentation = async stage => {
    await settled();
    results.presentation[stage] = await requests();
  };
  await tracePresentation('hidden');
  await present('grid');
  await page.waitForFunction(() => window.fixtureEvents.some(([kind]) => kind === 'load-more'));
  await tracePresentation('shown');
  await present('none');
  await page.evaluate(() => window.completeFixtureAppend());
  await tracePresentation('closed-count-change');
  await present('grid');
  await page.waitForFunction(count => window.fixtureEvents.filter(([kind]) => kind === 'load-more').length > count,
    results.presentation.shown);
  await tracePresentation('reopened');
  assert.equal(results.presentation.hidden, 0, 'hidden ancestor prevents the initial observer request');
  assert.equal(results.presentation['closed-count-change'], results.presentation.shown,
    'hidden ancestor prevents observer recreation from requesting');
  await page.close();
  await writeFile(join(output, 'collections-loading-browser.json'), JSON.stringify(results, null, 2) + '\n');
}
