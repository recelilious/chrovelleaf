import assert from 'node:assert/strict';

export async function captureFocus({page, freezeAt, unfreeze, settle, tabFromBefore}) {
  await page.evaluate(() => {
    window.focusSample = () => {
      const panel = document.querySelector('#panel');
      const body = document.querySelector('#body');
      const rect = node => {
        const {x, y, width, height} = node.getBoundingClientRect();
        return [x, y, width, height];
      };
      const active = document.activeElement;
      return {
        focus: active.matches('[aria-expanded]') ? 'title' : active.id || 'none',
        panel: rect(panel), body: rect(body), counts: window.fixture.counts,
        hidden: panel.hasAttribute('hidden'), ariaHidden: panel.getAttribute('aria-hidden') === 'true',
        neighborValue: document.querySelector('#neighbor').value
      };
    };
  });
  const read = () => page.evaluate(() => window.focusSample());
  const open = value => page.evaluate(value => window.fixture.open(value), value);
  const tabToBody = () => tabFromBefore(2);
  const events = {};
  for (const [name, target, dx, dy] of [
    ['exposed', 'body', 5, 5],
    ['padding', 'panel', 80, 11],
    ['outside', 'body', 5, 38],
    ['neighbor', 'body', 5, 38],
    ['disabled', 'accessory', 5, 5],
    ['disabled-open', 'accessory', 5, 5]
  ]) {
    await open(true);
    await settle();
    await tabFromBefore(name === 'disabled-open' ? 1 : 2);
    const bounds = await page.locator('#' + target).boundingBox();
    const x = bounds.x + dx;
    const y = bounds.y + dy;
    await page.locator('#neighbor').evaluate((node, state) => {
      node.hidden = !state.show;
      if (state.show) {
        node.style.left = state.x - 2 + 'px';
        node.style.top = state.y - 2 + 'px';
      }
    }, {show: name === 'neighbor', x, y});
    if (name !== 'disabled-open') {
      await open(false);
      await freezeAt(55);
    }
    const before = await read();
    const hit = await page.evaluate(([x, y]) => {
      const target = document.elementFromPoint(x, y);
      return target.closest('#body, #panel, #subject, #neighbor, #accessory')?.id ?? 'outside';
    }, [x, y]);
    await page.mouse.move(x, y);
    await page.mouse.down();
    const down = await read();
    await page.mouse.up();
    const up = await read();
    if (name === 'neighbor') await page.keyboard.type('x');
    events[name] = {hit, point: [x, y], before, down, up, afterKey: await read()};
    await page.locator('#neighbor').evaluate(node => node.hidden = true);
    if (name !== 'disabled-open') await unfreeze();
    await settle();
  }

  await open(true);
  await settle();
  await tabToBody();
  await open(false);
  await freezeAt(55);
  const closing = await read();
  await open(true);
  await freezeAt(37);
  const reversing = await read();
  await unfreeze();
  await settle();
  const reopened = await read();
  const grown = await page.evaluate(() => {
    window.fixture.grow();
    return window.focusSample();
  });
  events.reversal = {closing, reversing, open: reopened, grown};

  await page.emulateMedia({reducedMotion: 'reduce'});
  await open(true);
  await tabToBody();
  const before = await read();
  assert.equal(before.focus, 'body');
  const immediate = await page.evaluate(() => {
    window.fixture.open(false);
    return window.focusSample();
  });
  const stable = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.focusSample();
  });
  await tabToBody();
  events.reduced = {before, immediate, stable, tab: await read()};
  return events;
}
