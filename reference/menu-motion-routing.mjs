// SPDX-License-Identifier: Apache-2.0
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/trajectory-cases.json', import.meta.url)));
const scenarios = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/motion-routing-cases.json', import.meta.url)));
const row = (page, label) => page.locator('[role="menuitem"]').filter({hasText: new RegExp('^' + label + '$')});
const center = rect => [rect.x + rect.width / 2, rect.y + rect.height / 2];

function startCapture() {
  const clock = performance.now();
  const trigger = document.getElementById('trajectory-trigger');
  const identities = new WeakMap();
  let nextIdentity = 1;
  let point = [-1, -1];
  const identity = node => {
    if (!identities.has(node)) identities.set(node, nextIdentity++);
    return identities.get(node);
  };
  const label = node => node?.closest('[role="menuitem"]')?.textContent.trim() ?? '';
  const hit = () => label(document.elementFromPoint(...point));
  const read = () => ({
    at: performance.now() - clock,
    expanded: trigger.getAttribute('aria-expanded') === 'true',
    focus: label(document.activeElement) || document.activeElement?.id || document.activeElement?.tagName,
    triggerFocused: document.activeElement === trigger,
    branch: [...document.querySelectorAll('[role="menuitem"][aria-expanded="true"]')].map(label),
    actions: window.menuTrace.filter(event => event[0] === 'action').map(event => event[1]),
    hit: hit(),
    panels: [...document.querySelectorAll('[data-trigger="MenuTrigger"], [data-trigger="SubmenuTrigger"]')].map(node => {
      const style = getComputedStyle(node);
      return {id: identity(node), role: node.dataset.trigger === 'SubmenuTrigger' ? 'child' : 'root',
        opacity: Number(style.opacity), pointerEvents: style.pointerEvents,
        exiting: node.hasAttribute('data-exiting'), bounds: node.getBoundingClientRect().toJSON()};
    }),
  });
  const frames = [];
  const events = [];
  const marks = {};
  window.menuMotionAction = key => events.push({type: 'action', key, at: performance.now() - clock});
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'focusin']) {
    document.addEventListener(type, event => {
      if ('clientX' in event) point = [event.clientX, event.clientY];
      events.push({at: performance.now() - clock, type, hit: label(event.target), key: event.key ?? '',
        target: event.target.id || event.target.tagName});
    }, {capture: true});
  }
  function capture() {
    frames.push(read());
    requestAnimationFrame(capture);
  }
  requestAnimationFrame(capture);
  window.motionTrace = {frames, events, marks, read};
}

const mark = (page, name) => page.evaluate(name => {
  const sample = window.motionTrace.read();
  window.motionTrace.marks[name] = sample;
  return sample.at;
}, name);

const waitFor = (page, predicate, argument) => page.waitForFunction(predicate, argument, {timeout: 2500});

async function scenarioTrace(page, origin, profile, scenario, capture) {
  await page.goto(`${origin}/?trajectory=${profile.x}${profile.rtl ? '&rtl' : ''}`);
  await page.locator('#trajectory-trigger').waitFor();
  await page.evaluate(startCapture);
  await page.locator('#trajectory-trigger').click();
  await waitFor(page, () => window.motionTrace.read().panels.some(panel => panel.role === 'root' && panel.opacity === 1));
  const travel = await row(page, 'Travel').boundingBox();
  const adjacent = await row(page, 'Adjacent').boundingBox();
  await page.mouse.move(...center(travel));
  await waitFor(page, () => window.motionTrace.read().panels.some(panel =>
    panel.role === 'child' && panel.opacity > 0 && panel.opacity < 0.85));
  await mark(page, 'entry');
  const target = await row(page, 'Target').boundingBox();
  const clientRight = target.x > travel.x;
  const toward = fraction => travel.x + travel.width * (clientRight ? fraction : 1 - fraction);
  const childPoint = center(target);

  if (scenario === 'leave-reenter') {
    await page.mouse.move(320, 385);
    await mark(page, 'leave');
    await page.mouse.move(...childPoint);
    await mark(page, 'reenter');
    if (capture) await page.screenshot({path: join(capture, 'reenter.png'), animations: 'allow'});
  } else if (scenario === 'reopen-child' || scenario === 'exit-hit') {
    await page.mouse.move(...childPoint);
    await page.mouse.move(childPoint[0] + 3, childPoint[1]);
    await waitFor(page, () => window.motionTrace.read().focus === 'Target');
    await mark(page, 'child');
    await page.keyboard.press('Escape');
    await mark(page, 'close');
    if (scenario === 'reopen-child') {
      await page.keyboard.press(profile.rtl ? 'ArrowLeft' : 'ArrowRight');
      await mark(page, 'reopen');
    } else {
      await page.mouse.click(...childPoint);
      await mark(page, 'exit-click');
    }
  } else {
    await page.mouse.move(toward(0.41), travel.y + travel.height / 2);
    await page.mouse.move(toward(0.58), travel.y + travel.height * 0.72);
    const aim = await mark(page, 'aim');
    // Lead and crossing are two samples outside React Aria's 50 ms throttle.
    await waitFor(page, aim => window.motionTrace.read().at - aim >= 55, aim);
    await page.mouse.move(toward(0.81), center(adjacent)[1]);
    await mark(page, 'cross');
    if (scenario === 'keyboard-takeover' || scenario === 'reopen-root') {
      await page.keyboard.press('ArrowDown');
      await mark(page, 'keyboard');
      await page.keyboard.press('Enter');
    } else {
      await page.mouse.move(...childPoint);
      await mark(page, 'child');
      await page.mouse.click(...childPoint);
    }
    await mark(page, 'commit');
    if (scenario === 'reopen-root') {
      const trigger = await page.locator('#trajectory-trigger').boundingBox();
      await page.mouse.click(...center(trigger));
      await mark(page, 'reopen');
    } else {
      await waitFor(page, () => {
        const {panels, triggerFocused} = window.motionTrace.read();
        return panels.length === 0 && triggerFocused;
      });
      await mark(page, 'restored');
    }
  }

  // Keep frames through the end of the remaining opacity transition.
  await waitFor(page, () => window.motionTrace.read().panels.every(panel => panel.opacity === 1 && !panel.exiting));
  const settled = await mark(page, 'settled');
  if (['cross-commit', 'keyboard-takeover', 'reopen-root'].includes(scenario)) {
    await waitFor(page, at => window.motionTrace.read().at - at >= 100, settled);
  }
  if (capture) await page.screenshot({path: join(capture, 'steady.png'), animations: 'allow'});
  return page.evaluate(side => {
    const {frames, events, marks, read} = window.motionTrace;
    return {side, frames, events, marks, final: read()};
  }, clientRight ? 'right' : 'left');
}

export async function menuMotionRouting(browser, origin, output) {
  const result = {};
  for (const profile of plan.profiles) {
    const page = await browser.newPage({viewport: {width: 640, height: 470}, reducedMotion: 'no-preference'});
    try {
      result[profile.name] = {};
      for (const scenario of scenarios) {
        const capture = profile === plan.profiles[0] && scenario === 'leave-reenter' ? output : null;
        result[profile.name][scenario] = await scenarioTrace(page, origin, profile, scenario, capture);
      }
    } finally {
      await page.context().close();
    }
  }
  return result;
}
