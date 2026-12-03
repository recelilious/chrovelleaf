import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import pngjs from 'pngjs';

async function openFixture(browser, base, viewport, profile, reducedMotion = 'no-preference', general = false) {
  const page = await browser.newPage({viewport, deviceScaleFactor: 1, reducedMotion});
  await page.goto(`${base}/?scenario=exit-lifecycle&profile=${profile}${general ? '&general' : ''}`);
  await page.locator('#exit-origin').focus();
  await page.evaluate(() => window.exitSetOpen(true));
  const original = page.getByRole('button', {name: 'Original child'});
  await original.waitFor();
  await original.focus();
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState === 'finished'),
    null, {timeout: 2500});
  await original.evaluate(child => {
    let container = child.parentElement;
    while (container && !container.querySelector('#exit-color')) container = container.parentElement;
    container.setAttribute('data-exit-target', '');
    window.exitOriginal = child;
    const rect = window.exitOriginal.getBoundingClientRect();
    const under = document.querySelector('#exit-under');
    Object.assign(under.style, {left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px`});
    window.exitTarget = {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    window.exitRead = () => {
      const child = document.querySelector('[data-exit-target] #exit-child');
      let opacity = child ? 1 : null;
      for (let item = child; item; item = item.parentElement) opacity *= Number(getComputedStyle(item).opacity);
      const active = document.activeElement;
      return {
        mounted: !!child,
        sameChild: child === window.exitOriginal,
        active: active?.id || active?.tagName,
        role: child?.closest('[role="dialog"]')?.getAttribute('role') ?? null,
        label: child?.textContent ?? null,
        exiting: !!child?.closest('[data-exiting]'),
        opacity,
        pointer: child ? getComputedStyle(child).pointerEvents : null,
        hit: document.elementFromPoint(window.exitTarget.x, window.exitTarget.y)?.id || '(anonymous)',
        trace: window.overlayTrace.slice()
      };
    };
  });
  return page;
}

async function accessible(client) {
  const {root} = await client.send('DOM.getDocument');
  const nodes = {};
  for (const id of ['exit-child', 'exit-origin', 'exit-under']) {
    const selector = id === 'exit-child' ? '[data-exit-target] #exit-child' : `#${id}`;
    const {nodeId} = await client.send('DOM.querySelector', {nodeId: root.nodeId, selector});
    if (!nodeId) { nodes[id] = null; continue; }
    const {node} = await client.send('DOM.describeNode', {nodeId});
    const {nodes: tree} = await client.send('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
    const ax = tree.find(item => item.backendDOMNodeId === node.backendNodeId);
    nodes[id] = ax ? {
      role: ax.role?.value,
      name: ax.name?.value,
      ignored: ax.ignored,
      reasons: ax.ignoredReasons?.map(reason => reason.name) ?? [],
      properties: Object.fromEntries((ax.properties ?? []).map(({name, value}) => [name, value.value]))
    } : null;
  }
  return nodes;
}

async function closeAtStart(page) {
  return page.evaluate(() => {
    window.exitSetOpen(false);
    const read = window.exitRead();
    window.exitAnimations = document.getAnimations();
    for (const animation of window.exitAnimations) {
      animation.pause();
      animation.currentTime = 0;
    }
    return {...read, transitions: window.exitAnimations.map(animation => ({
      property: animation.transitionProperty,
      duration: animation.effect.getTiming().duration
    }))};
  });
}

async function pointerClick(page) {
  const {x, y, hit} = await page.evaluate(() => {
    const child = document.querySelector('[data-exit-target] #exit-child');
    if (child) {
      const rect = child.getBoundingClientRect();
      const under = document.querySelector('#exit-under');
      Object.assign(under.style, {left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px`});
      window.exitTarget = {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    }
    return {...window.exitTarget, hit: window.exitRead().hit};
  });
  const before = await page.evaluate(() => window.overlayTrace.length);
  await page.mouse.click(x, y);
  return {hit, activations: await page.evaluate(index => window.overlayTrace.slice(index), before)};
}

const afterFrames = page => page.evaluate(() => new Promise(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.exitRead())));
}));

async function colorPixels(page, output, name, occlude = false) {
  const rect = await page.locator('[data-exit-target] #exit-color').boundingBox();
  if (occlude) {
    await page.evaluate(({x, y, width, height}) => {
      const cover = document.querySelector('#exit-occluder');
      cover.setAttribute('popover', 'manual');
      Object.assign(cover.style, {
        display: 'block', inset: 'auto', margin: '0', border: '0', padding: '0',
        left: `${x}px`, top: `${y}px`, width: `${width / 2}px`, height: `${height}px`
      });
      cover.showPopover();
    }, rect);
  }
  const png = pngjs.PNG.sync.read(await page.screenshot({path: join(output, `${name}.png`)}));
  const pixel = fraction => {
    const index = 4 * (png.width * Math.floor(rect.y + rect.height / 2) + Math.floor(rect.x + rect.width * fraction));
    return Array.from(png.data.subarray(index, index + 3));
  };
  return {left: pixel(0.25), right: pixel(0.75)};
}

async function profileTrace(browser, base, viewport, output, profile) {
  const page = await openFixture(browser, base, viewport, profile);
  const client = await page.context().newCDPSession(page);
  await client.send('Accessibility.enable');
  const active = () => page.evaluate(() => window.exitRead().active);
  const read = () => page.evaluate(() => window.exitRead());
  const focusChild = () => page.evaluate(() => document.querySelector('[data-exit-target] #exit-child')?.focus());
  const initial = {...await read(), ax: await accessible(client), pixels: await colorPixels(page, output, `${profile}-open`)};
  const close = {...await closeAtStart(page), ax: await accessible(client)};
  assert.ok(close.transitions.length && close.sameChild, `live exit transition for ${profile}`);
  await page.keyboard.press('Tab');
  close.afterTab = await active();
  await focusChild();
  close.afterFocus = await active();
  close.click = await pointerClick(page);

  const time = profile === 'dialog' ? 40 : 80;
  await page.evaluate(time => {
    for (const animation of window.exitAnimations) animation.currentTime = time;
    window.exitMutateChild();
  }, time);
  const middle = {...await read(), ax: await accessible(client), pixels: await colorPixels(page, output, `${profile}-middle`, true)};
  assert.equal(middle.label, 'Updated child');
  assert.deepEqual(middle.pixels.left, [0, 170, 0]);
  assert.ok(middle.pixels.right[2] > middle.pixels.right[0], `visible blue child for ${profile}`);
  await page.keyboard.press('Tab');
  middle.afterTab = await active();
  await focusChild();
  middle.afterFocus = await active();
  await page.keyboard.press('Tab');
  middle.tabFromChild = await active();
  await focusChild();
  const before = await page.evaluate(() => window.overlayTrace.length);
  await page.keyboard.press('Enter');
  middle.enter = await page.evaluate(index => window.overlayTrace.slice(index), before);
  middle.click = await pointerClick(page);
  await focusChild();
  await page.evaluate(() => {
    for (const animation of window.exitAnimations) animation.finish();
  });
  await page.locator('[data-exit-target] #exit-child').waitFor({state: 'detached'});
  const removed = {...await read(), ax: await accessible(client)};
  removed.afterFrames = (await afterFrames(page)).active;
  removed.click = await pointerClick(page);
  await page.close();

  const reversalPage = await openFixture(browser, base, viewport, profile);
  await closeAtStart(reversalPage);
  const reversed = await reversalPage.evaluate(time => {
    for (const animation of window.exitAnimations) animation.currentTime = time;
    window.exitMutateChild();
    const before = window.exitRead();
    window.exitSetOpen(true);
    return {before, after: window.exitRead()};
  }, time);
  await reversalPage.close();

  const reduced = await openFixture(browser, base, viewport, profile, 'reduce');
  const reducedClose = await reduced.evaluate(() => {
    window.exitSetOpen(false);
    return {...window.exitRead(), matchesReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      transitions: document.getAnimations().map(animation => ({
      property: animation.transitionProperty,
      duration: animation.effect.getTiming().duration
    }))};
  });
  const reducedAfterFrame = await afterFrames(reduced);
  await reduced.locator('[data-exit-target] #exit-child').waitFor({state: 'detached'});
  const reducedRemoved = await afterFrames(reduced);
  await reduced.close();

  const outsidePage = await openFixture(browser, base, viewport, profile);
  await closeAtStart(outsidePage);
  const outsideFocus = await outsidePage.evaluate(() => {
    document.querySelector('#exit-after').focus();
    const duringExit = window.exitRead().active;
    for (const animation of window.exitAnimations) animation.finish();
    return duringExit;
  });
  await outsidePage.locator('[data-exit-target] #exit-child').waitFor({state: 'detached'});
  const outsideAfter = (await afterFrames(outsidePage)).active;
  assert.equal(outsideFocus, 'exit-after');
  assert.equal(outsideAfter, 'exit-after');
  await outsidePage.close();
  const pointerTarget = profile === 'dialog' ? 'exit-child' : 'exit-under';
  const activation = profile === 'dialog' ? 'child' : 'under';
  for (const stage of [close, middle]) {
    assert.equal(stage.click.hit, pointerTarget);
    assert.deepEqual(stage.click.activations, [[activation]]);
    assert.equal(stage.ax['exit-child'].ignored, false);
    assert.equal(stage.ax['exit-child'].properties.focusable, true);
    assert.equal(stage.afterFocus, 'exit-child');
  }
  assert.equal(close.active, 'exit-child');
  assert.equal(close.afterTab, 'exit-next');
  assert.equal(middle.tabFromChild, 'exit-next');
  assert.equal(middle.ax['exit-child'].name, 'Updated child');
  assert.deepEqual(middle.enter, [['child']]);
  assert.equal(removed.ax['exit-child'], null);
  assert.equal(removed.afterFrames, 'exit-origin');
  assert.equal(reversed.after.sameChild, true);
  assert.equal(reversed.after.exiting, false);
  assert.equal(reducedClose.matchesReducedMotion, true);
  assert.equal(reducedAfterFrame.mounted, true);
  assert.equal(reducedRemoved.active, 'exit-origin');
  return {initial, close, middle: {...middle, time}, removed, reversed, reducedClose, reducedAfterFrame, reducedRemoved,
    outsideFocus, outsideAfter};
}

async function measureExitEscape(browser, base, viewport, profile) {
  const results = {};
  for (const outside of [false, true]) {
    const page = await openFixture(browser, base, viewport, profile);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.exitIsOpen && window.exitRead().exiting);
    await page.evaluate(() => {
      window.exitAnimations = document.getAnimations();
      for (const animation of window.exitAnimations) {
        animation.pause();
        animation.currentTime = 18;
      }
    });
    if (outside) await page.locator('#exit-after').focus();

    // The first down starts a new press. The second sends a real repeated keydown.
    await page.keyboard.down('Escape');
    await page.keyboard.down('Escape');
    await page.keyboard.up('Escape');
    const during = await page.evaluate(() => window.exitRead());
    assert.ok(during.exiting && during.opacity > 0 && during.opacity < 1);
    assert.equal(during.active, outside ? 'exit-after' : 'exit-child');
    assert.deepEqual(during.trace, outside
      ? [['open-change', false], ['app-escape', false], ['app-escape', true]]
      : [['open-change', false], ['app-escape', true]]);

    await page.evaluate(() => {
      for (const animation of window.exitAnimations) animation.finish();
    });
    await page.locator('[data-exit-target] #exit-child').waitFor({state: 'detached'});
    const after = await afterFrames(page);
    assert.equal(after.active, outside ? 'exit-after' : 'exit-origin');
    results[outside ? 'outside' : 'inside'] = {during, after};
    await page.close();
  }
  return results;
}

export async function measureExitLifecycle(browser, base, viewport, output) {
  const traces = {};
  for (const profile of ['popover', 'nonmodal', 'dialog']) {
    traces[profile] = await profileTrace(browser, base, viewport, output, profile);
    traces[profile].escape = await measureExitEscape(browser, base, viewport, profile);
  }
  return traces;
}

export async function measureGeneralExitHitTesting(browser, base, viewport) {
  const traces = {};
  for (const profile of ['popover', 'nonmodal']) {
    const page = await openFixture(browser, base, viewport, profile, 'no-preference', true);
    const client = await page.context().newCDPSession(page);
    await client.send('Accessibility.enable');
    const alignScrollTargets = () => page.evaluate(() => {
      const inner = document.querySelector('#exit-inner-scroll');
      const outer = document.querySelector('#exit-outer-scroll');
      const rect = inner.getBoundingClientRect();
      const point = {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
      Object.assign(outer.style, {left: `${rect.x}px`, top: `${rect.y}px`});
      return {...point, hit: document.elementFromPoint(point.x, point.y).closest('[id]')?.id};
    });
    const scrollPositions = () => page.evaluate(() => ({
      inner: document.querySelector('#exit-inner-scroll')?.scrollTop ?? null,
      under: document.querySelector('#exit-outer-scroll').scrollTop
    }));
    const wheel = async target => {
      await page.mouse.move(target.x, target.y);
      await page.mouse.wheel(0, 64);
      await afterFrames(page);
      return scrollPositions();
    };
    const opened = await alignScrollTargets();
    const openScroll = await wheel(opened);
    assert.equal(opened.hit, 'exit-inner-scroll');
    assert.deepEqual(openScroll, {inner: 64, under: 0});

    const hoverTarget = await page.evaluate(() => window.exitTarget);
    const hoverRead = () => page.evaluate(() => ({
      child: document.querySelector('#exit-child').matches(':hover'),
      under: document.querySelector('#exit-under').matches(':hover')
    }));
    await page.mouse.move(hoverTarget.x, hoverTarget.y);
    assert.deepEqual(await hoverRead(), {child: true, under: false});
    const closed = await closeAtStart(page);
    assert.equal(closed.hit, 'exit-under');
    await afterFrames(page);
    const hoverAtStart = await hoverRead();
    await page.evaluate(() => {
      for (const animation of window.exitAnimations) animation.currentTime = 25;
    });
    await page.screenshot();
    const hoverAfterClose = await hoverRead();
    await page.evaluate(() => {
      for (const animation of window.exitAnimations) animation.currentTime = 80;
      window.exitMutateChild();
    });
    const target = await alignScrollTargets();
    const exitScroll = await wheel(target);
    assert.equal(target.hit, 'exit-outer-scroll');
    assert.deepEqual(exitScroll, {inner: 64, under: 64});
    const click = await pointerClick(page);
    assert.deepEqual(click, {hit: 'exit-under', activations: [['under']]});
    const source = await page.locator('#exit-drag').boundingBox();
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, {steps: 10});
    await page.mouse.move(target.x + 1, target.y);
    await page.mouse.up();
    const drag = await page.evaluate(() => window.overlayTrace.filter(event => event[0].startsWith('drop-')));
    assert.deepEqual(drag, [['drop-under', 'overlay drag']]);

    await page.locator('#exit-child').focus();
    await page.keyboard.press('Tab');
    const tab = await page.evaluate(() => document.activeElement.id);
    assert.equal(tab, 'exit-next');
    const ax = await accessible(client);
    assert.equal(ax['exit-child'].name, 'Updated child');
    assert.equal(ax['exit-child'].properties.focusable, true);
    await page.evaluate(() => window.exitSetOpen(true));
    const reversed = await alignScrollTargets();
    assert.equal(reversed.hit, 'exit-inner-scroll');
    assert.equal((await page.evaluate(() => window.exitRead())).sameChild, true);
    traces[profile] = {opened, openScroll, closed, hoverAtStart, hoverAfterClose, target, exitScroll, click, drag, tab, ax, reversed};
    await page.close();
  }
  traces.stationaryDrag = await measureStationaryDrag(browser, base, viewport);
  return traces;
}

async function measureStationaryDrag(browser, base, viewport) {
  const traces = {};
  for (const accepts of [false, true]) {
    for (const moves of [false, true]) {
      const page = await openFixture(browser, base, viewport, 'popover', 'no-preference', true);
      const target = await page.evaluate(accepts => {
        window.exitProbeStationaryDrag = true;
        window.exitUnderAccepts = accepts;
        const rect = document.querySelector('#exit-inner-scroll').getBoundingClientRect();
        const under = document.querySelector('#exit-outer-scroll');
        Object.assign(under.style, {left: `${rect.x}px`, top: `${rect.y}px`});
        return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
      }, accepts);
      const source = await page.locator('#exit-inner-drag').boundingBox();
      await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x, target.y, {steps: 10});
      await page.mouse.move(target.x + 1, target.y);
      await page.waitForFunction(() => window.overlayTrace.some(([event]) => event === 'dragover-inner'));
      await closeAtStart(page);
      if (moves) await page.mouse.move(target.x + 2, target.y);
      await page.mouse.up();
      await page.waitForFunction(() => window.overlayTrace.some(([event]) => event === 'dragend'));
      const events = await page.evaluate(() => window.overlayTrace.filter(([event]) =>
        event.startsWith('drag') || event.startsWith('drop-')));
      assert.ok(events.some(([event]) => event === 'dragover-inner'));
      const lowerMoves = events.filter(([event]) => event === 'dragover-under');
      assert.equal(lowerMoves.length > 0, moves);
      assert.ok(lowerMoves.every(([, accepted]) => accepted === accepts));
      assert.deepEqual(events.filter(([event]) => event.startsWith('drop-')),
        accepts && moves ? [['drop-under', 'overlay drag']] : []);
      assert.deepEqual(events.filter(([event]) => event === 'dragend'), [['dragend', accepts && moves ? 'copy' : 'none']]);
      traces[`${accepts ? 'accept' : 'reject'}-${moves ? 'move' : 'stationary'}`] = events;
      await page.close();
    }
  }
  return traces;
}

export async function measureExitActions(browser, base, viewport) {
  const traces = {};
  const script = fileURLToPath(new URL('../tools/check-browser-overlay-exit-uia.ps1', import.meta.url));
  const invokeProcess = promisify(execFile);
  for (const profile of ['popover', 'nonmodal', 'dialog']) {
    const page = await openFixture(browser, base, viewport, profile);
    const title = `Chrovelleaf AX Exit ${process.pid} ${profile}`;
    await page.evaluate(value => { document.title = value; }, title);
    const probe = async (name, ...flags) => JSON.parse((await invokeProcess('powershell.exe', [
      '-NoProfile', '-File', script, '-Title', title, '-Name', name, ...flags
    ], {timeout: 10000, windowsHide: true})).stdout);
    const open = await probe('Original child');
    await closeAtStart(page);
    const closed = await probe('Original child', '-Invoke');
    await page.waitForFunction(() => window.overlayTrace.filter(event => event[0] === 'child').length === 1);
    await page.evaluate(() => {
      for (const animation of window.exitAnimations) animation.currentTime = 40;
      window.exitMutateChild();
    });
    const middle = await probe('Updated child', '-Invoke');
    await page.waitForFunction(() => window.overlayTrace.filter(event => event[0] === 'child').length === 2);
    await page.evaluate(() => {
      for (const animation of window.exitAnimations) animation.finish();
    });
    await page.locator('[data-exit-target] #exit-child').waitFor({state: 'detached'});
    const removed = await probe('Updated child', '-ExpectAbsent');
    traces[profile] = {open, closed, middle, removed, activations: await page.evaluate(() => window.overlayTrace)};
    await page.close();
  }
  return traces;
}
