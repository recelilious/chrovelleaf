import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const offsets = [0, 100, 200, 300, 400, 600];

async function observeTransitions(page) {
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    const operations = [];
    window.stackOperations = operations;
    document.startViewTransition = update => {
      const mode = [...document.documentElement.classList].filter(name => name.includes('toast-'));
      const operation = {mode, status: 'pending'};
      operations.push(operation);
      const transition = start(update);
      transition.ready.then(() => {
        const animations = document.getAnimations().filter(animation =>
          animation.effect?.pseudoElement?.startsWith('::view-transition') || animation.animationName?.includes('-ua-view-transition'));
        for (const animation of animations) {
          animation.pause();
          animation.currentTime = 0;
        }
        operation.animations = animations;
        operation.status = 'ready';
      }, () => { operation.status = 'skipped'; });
      transition.finished.then(() => { operation.status = 'finished'; });
      return transition;
    };
  });
}

async function waitReady(page, ordinal) {
  await page.waitForFunction(i => window.stackOperations[i]?.status === 'ready', ordinal);
}

async function finish(page, ordinal) {
  await page.evaluate(i => {
    for (const animation of window.stackOperations[i].animations) animation.finish();
  }, ordinal);
  await page.waitForFunction(i => window.stackOperations[i].status === 'finished', ordinal);
}

async function layout(page) {
  return page.evaluate(() => {
    const dialogs = Array.from(document.querySelectorAll('[role=alertdialog]'));
    const list = dialogs[0].closest('[class*="toast-list-"]');
    const measure = element => {
      const css = getComputedStyle(element);
      return {width: parseFloat(css.width), height: parseFloat(css.height),
        marginInlineStart: parseFloat(css.marginInlineStart)};
    };
    return dialogs.map(card => {
      const content = card.querySelector('[role=alert]');
      const body = content.parentElement;
      const actions = Array.from(body.querySelectorAll('button'));
      const css = getComputedStyle(body);
      return {message: content.textContent, card: measure(card), content: measure(content),
        list: measure(list), body: {display: css.display, gap: parseFloat(css.columnGap),
          tracks: css.gridTemplateColumns, ...measure(body)},
        actions: Object.fromEntries(actions.map(action => [action.textContent.trim(), measure(action)])),
        companions: Array.from(list.querySelectorAll('[role=presentation]')).filter(child => child.style.translate)
          .map(child => ({scale: child.getBoundingClientRect().width / parseFloat(getComputedStyle(child).width),
            translate: getComputedStyle(child).translate, ...measure(child)})),
      };
    });
  });
}

function checkStackTransition(trace, phase, reduced) {
  const first = trace[0];
  const named = term => first.animations.filter(a => a.pseudo?.includes(term));
  assert.equal(first.focus, phase === 'expand' ? 'alertdialog' : 'region');
  assert.equal(first.undoReachable, false);
  assert.equal(first.showAll, phase === 'collapse');
  if (reduced) {
    assert.equal(named('toast-expand').length, 0);
    assert.deepEqual([...new Set(named('toast-list-').map(a => a.duration))], [400]);
  } else {
    assert.deepEqual([...new Set(named('toast-expand').map(a => a.duration))], [phase === 'expand' ? 300 : 600]);
    const groups = named('view-transition-group');
    assert(groups.some(a => a.duration === 400 && a.frames[0]?.transform && a.presented.z === '1'));
    assert(groups.some(a => a.pseudo.includes('toast-controls') && a.presented.z === '2'));
    for (const part of ['toast-action', 'toast-close', 'toast-content']) {
      assert(groups.some(a => a.pseudo.includes(part) && a.presented.z === '3'), phase + ' ' + part);
    }
  }
}

async function sample(page, ordinal, time, output, label) {
  const sample = await page.evaluate(({ordinal, time}) => {
    const transition = window.stackOperations[ordinal];
    for (const animation of transition.animations) animation.currentTime = time;
    const boxes = [...document.querySelectorAll('[role=alertdialog]')].map(card => {
      const {x, y, width, height} = card.getBoundingClientRect();
      return {message: card.querySelector('[role=alert]')?.textContent,
        transitionName: card.style.viewTransitionName, x, y, width, height,
        buttons: Array.from(card.querySelectorAll('button')).map(button => button.textContent.trim() || button.getAttribute('aria-label'))};
    });
    const button = label => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label);
    const target = button('Undo');
    const r = target?.getBoundingClientRect();
    const hit = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      time, boxes, mode: transition.mode,
      focus: document.activeElement.getAttribute('role') || document.activeElement.tagName,
      undoReachable: Boolean(hit && target.contains(hit)),
      showAll: Boolean(button('Show all')),
      animations: transition.animations.map(a => {
        const {duration, easing} = a.effect.getTiming();
        const pseudo = a.effect.pseudoElement;
        const frames = a.effect.getKeyframes().map(({transform, width, height, opacity, easing}) =>
          ({transform, width, height, opacity, easing}));
        const computed = pseudo && getComputedStyle(document.documentElement, pseudo);
        return {pseudo, name: a.animationName, duration, easing, frames,
          presented: computed && {transform: computed.transform, width: computed.width,
            height: computed.height, opacity: computed.opacity, translate: computed.translate, z: computed.zIndex}};
      }),
    };
  }, {ordinal, time});
  if (output) await page.screenshot({path: join(output, label + '-' + time + '.png')});
  return sample;
}

async function startStack(page, add) {
  await observeTransitions(page);
  for (const [ordinal, id, variant, message, options] of [
    [0, 'old', 'negative', 'Older message'],
    [1, 'middle', 'positive', 'Second message'],
    [2, 'lead', 'info', 'Changes saved', {actionLabel: 'Undo'}],
  ]) {
    await add(page, id, variant, message, options);
    await waitReady(page, ordinal);
    await finish(page, ordinal);
  }
  // Establish keyboard modality without the hover perspective shift.
  const collapsed = await layout(page);
  await page.getByRole('button', {name: 'Show all'}).focus();
  await page.keyboard.press('Enter');
  await waitReady(page, 3);
  return collapsed;
}

export async function traceToastStack(browser, openPage, add, output, reference) {
  const scenarios = {};
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const mode = reducedMotion === 'reduce' ? 'reduced' : 'normal';
    const result = scenarios[mode] = {};
    for (const scenario of ['steady', 'arrival', 'dismissal', 'reversal']) {
      const {page, context, errors} = await openPage(browser, 'light', '?toastOnly=1', false, reducedMotion);
      try {
        const collapsed = await startStack(page, add);
        const trace = result[scenario] = {};
        if (scenario === 'steady') {
          trace.expand = [];
          for (const time of offsets) trace.expand.push(await sample(page, 3, time, output, mode + '-expand'));
          checkStackTransition(trace.expand, 'expand', mode === 'reduced');
          await sample(page, 3, 120);
          const undo = await page.getByRole('button', {name: 'Undo'}).boundingBox();
          await page.mouse.click(undo.x + undo.width / 2, undo.y + undo.height / 2);
          assert.deepEqual(await page.evaluate(() => window.notificationFixture.events), []);
          await finish(page, 3);
          trace.layout = {collapsed, expanded: await layout(page)};
          const [lead] = trace.layout.expanded;
          const [stacked] = collapsed;
          const gridWidth = stacked.actions['Show all'].width + stacked.actions['Show all'].marginInlineStart
            + 2 * stacked.body.gap + stacked.actions.Undo.width;
          assert(Math.abs(stacked.body.width - Math.max(stacked.content.width, gridWidth)) < 0.05);
          assert(Math.abs(lead.body.width - (lead.content.width + lead.body.gap + lead.actions.Undo.width)) < 0.05);
          assert(trace.layout.expanded.every(row => row.card.width === lead.card.width));
          assert.deepEqual(stacked.companions.map(card => card.translate), ['0px 0px -12px', '0px 0px -24px']);
          await page.getByRole('button', {name: 'Undo'}).click();
          assert.deepEqual(await page.evaluate(() => window.notificationFixture.events), [['action', 'lead']]);
          // Collapse from the toast card using keyboard modality.
          await page.getByRole('alertdialog', {name: 'Changes saved'}).focus();
          await page.keyboard.press('Escape');
          await waitReady(page, 4);
          trace.collapse = [];
          for (const time of offsets) trace.collapse.push(await sample(page, 4, time, output, mode + '-collapse'));
          checkStackTransition(trace.collapse, 'collapse', mode === 'reduced');
          await finish(page, 4);
          assert.equal(await page.getByRole('alertdialog').count(), 1);
        } else {
          let prior = 3;
          if (scenario === 'dismissal') {
            await finish(page, 3);
            await page.keyboard.press('Escape');
            await waitReady(page, 4);
            prior = 4;
          }
          trace.before = await sample(page, prior, 120, output, mode + '-' + scenario + '-before');
          if (scenario === 'arrival') await add(page, 'arrived', 'neutral', 'New message');
          if (scenario === 'dismissal') await page.evaluate(() => window.notificationFixture.close('lead'));
          if (scenario === 'reversal') await page.keyboard.press('Escape');
          await waitReady(page, prior + 1);
          trace.interrupted = await page.evaluate(i => window.stackOperations[i].status, prior);
          trace.after = [];
          for (const time of [0, 200, 400, 600]) trace.after.push(await sample(page, prior + 1, time, output, mode + '-' + scenario));
          await finish(page, prior + 1);
          assert.equal(trace.interrupted, 'finished');
          assert.equal(await page.getByRole('alertdialog').count(), scenario === 'arrival' ? 4 : 1);
        }
        trace.finalFocus = await page.evaluate(() => document.activeElement.getAttribute('role') || document.activeElement.tagName);
        trace.events = await page.evaluate(() => window.notificationFixture.events);
        assert.equal(trace.finalFocus, scenario === 'arrival' ? 'alertdialog' : 'region');
        assert.deepEqual(trace.events, scenario === 'steady' ? [['action', 'lead']]
          : scenario === 'dismissal' ? [['close', 'lead']] : []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(output, 'stack-motion.json'), JSON.stringify({reference, offsets, scenarios}, null, 2) + '\n');
  console.log('Recorded nominal and reduced Show all, arrival, dismissal and reversal timelines.');
}

export async function traceToastRetention(browser, openPage, add, output, reference) {
  const scenarios = {};
  const samples = [0, 120, 260, 400];
  for (const mode of ['normal', 'reduced']) {
    const reduced = mode === 'reduced';
    const trace = scenarios[mode] = {};
    for (const scenario of ['remove', 'replace', 'arrival', 'repeat']) {
      const {page, context, errors} = await openPage(browser, 'light', '?toastOnly=1', false, reduced ? 'reduce' : 'no-preference');
      try {
        await startStack(page, add);
        let active = 3;
        if (scenario === 'remove') {
          await finish(page, active);
          await page.keyboard.press('Escape');
          await waitReady(page, ++active);
        }
        const close = key => () => page.evaluate(id => window.notificationFixture.close(id), key);
        const arrival = (key, color, text, actionLabel) => () => add(page, key, color, text, {actionLabel});
        const steps = {
          remove: [['remove', close('lead')]],
          replace: [['remove', close('middle')], ['replacement', arrival('replacement', 'neutral', 'Replacement message', 'Review')]],
          arrival: [['arrival', arrival('arrival', 'neutral', 'Incoming message', 'Archive')]],
          repeat: [['arrival', arrival('arrival', 'neutral', 'Incoming message', 'Archive')],
            ['remove', close('lead')], ['replacement', arrival('replacement', 'positive', 'Replacement message', 'Review')]],
        }[scenario];
        trace[scenario] = [];
        for (const [operation, mutate] of steps) {
          const prefix = [mode, scenario, operation].join('-');
          const before = await sample(page, active, 120, output, prefix + '-before');
          await mutate();
          await waitReady(page, ++active);
          const after = [];
          for (const ms of samples) after.push(await sample(page, active, ms, output, prefix));
          const beforeNames = new Set(before.boxes.map(card => card.transitionName));
          const nextNames = new Set(after[1].boxes.map(card => card.transitionName));
          const removed = before.boxes.filter(card => !nextNames.has(card.transitionName));
          const added = after[1].boxes.filter(card => !beforeNames.has(card.transitionName));
          const old = after[1].animations.filter(animation =>
            animation.pseudo?.startsWith('::view-transition-old(') && Number(animation.presented?.opacity) > 0);
          assert(old.some(animation => !/toast-(background|controls)/.test(animation.pseudo)), prefix + ' retained a toast or list');
          assert.equal(operation === 'remove' ? removed.length : added.length, 1, prefix + ' immediate live card change');
          await page.evaluate(i => {
            // Leave a known partially painted frame for the next interruption.
            for (const animation of window.stackOperations[i].animations) animation.currentTime = 120;
          }, active);
          assert.equal(await page.evaluate(i => window.stackOperations[i].status, active - 1), 'finished');
          trace[scenario].push({operation, before, after, removed, added});
        }
        await finish(page, active);
        assert.deepEqual(errors, []);
        const closes = (await page.evaluate(() => window.notificationFixture.events)).filter(event => event[0] === 'close');
        assert.deepEqual(closes, scenario === 'arrival' ? [] : [['close', scenario === 'replace' ? 'middle' : 'lead']]);
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(output, 'stack-retention.json'), JSON.stringify({reference, samples, scenarios}, null, 2) + '\n');
  console.log('Recorded retained paint for removal, replacement, arrival and repeated interruptions in both motion modes.');
}
