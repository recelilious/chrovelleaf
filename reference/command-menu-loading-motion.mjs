// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';

export const phases = [0, 100, 220, 300, 440, 650, 800, 999, 1000, 1250];
const rows = [{id:'alpha',label:'Alpha'}, {id:'disabled',label:'Unavailable',disabled:true},
  {id:'beta',label:'Beta'}];

const waitFrames = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function observe(page) {
  return page.evaluate(() => {
    const ring = document.querySelector('[role=progressbar]');
    const fill = ring?.querySelector('svg circle:last-child');
    const styles = fill && getComputedStyle(fill);
    const rect = ring?.getBoundingClientRect();
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const container = document.querySelector('[role=menu]')?.closest('[data-placement]');
    return {
      reduced: query.matches,
      color: styles?.stroke ?? null,
      stroke: styles ? parseFloat(styles.strokeWidth) : null,
      rotation: styles?.transform ?? null,
      dash: styles ? parseFloat(styles.strokeDashoffset) : null,
      name: ring?.getAttribute('aria-label') ?? null,
      value: ring?.getAttribute('aria-valuenow') ?? null,
      focus: document.activeElement?.getAttribute('role') === 'menu' ? 'menu'
        : document.activeElement?.textContent.trim().slice(0, 32),
      opacity: container ? Number(getComputedStyle(container).opacity) : null,
      bounds: rect ? {x:rect.x, y:rect.y, width:rect.width, height:rect.height} : null,
      events: window.commandMenuLoading.events,
      animations: (fill?.getAnimations() ?? []).map(animation => {
        const ids = window.commandMotionIds;
        if (!ids.has(animation)) ids.set(animation, ++window.commandMotionId);
        return {id:ids.get(animation), time:animation.currentTime,
          state:animation.playState, duration:animation.effect.getTiming().duration,
          iterations:String(animation.effect.getTiming().iterations),
          easing:animation.effect.getKeyframes().map(frame => frame.easing)};
      }),
    };
  });
}

const visibility = (page, show) => page.locator('#command-scroll').evaluate((node, show) => {
  node.style.display = show ? '' : 'none';
}, show);

async function popupPainted(page) {
  await page.waitForFunction(() => {
    const node = document.querySelector('[role=menu]')?.closest('[data-placement]');
    return node && !node.hasAttribute('data-entering') && !node.hasAttribute('data-exiting')
      && node.getAnimations().length === 0 && getComputedStyle(node).opacity === '1';
  });
}

async function phaseFrames(page, directory) {
  const frames = [];
  for (const time of phases) {
    await page.evaluate(time => {
      for (const animation of document.querySelector('[role=progressbar] svg circle:last-child').getAnimations()) {
        animation.pause();
        animation.currentTime = time;
      }
    }, time);
    await waitFrames(page);
    const sample = await observe(page);
    assert.equal(sample.animations.length, 2);
    assert(sample.animations.every(animation => animation.time === time && animation.duration === 1000
      && animation.iterations === 'Infinity'));
    const {x, y, width, height} = sample.bounds;
    const clip = {x:Math.floor(x)-1, y:Math.floor(y)-1,
      width:Math.ceil(x + width)-Math.floor(x)+2, height:Math.ceil(y + height)-Math.floor(y)+2};
    const name = 'phase-' + time + '.png';
    await page.screenshot({path:join(directory,name), clip});
    frames.push({time, ...sample, crop:{x:sample.bounds.x-clip.x,y:sample.bounds.y-clip.y,
      width:sample.bounds.width,height:sample.bounds.height}, file:name});
  }
  return frames;
}

async function lifecycle(page, standalone, defaultReduced) {
  await page.evaluate(() => {
    for (const animation of document.querySelector('[role=progressbar] svg circle:last-child').getAnimations()) {
      animation.play();
      animation.currentTime = 350;
    }
  });
  await waitFrames(page);
  const before = await observe(page);
  await page.emulateMedia({reducedMotion:defaultReduced?'no-preference':'reduce'});
  await waitFrames(page);
  const toggled = await observe(page);
  await page.emulateMedia({reducedMotion:defaultReduced?'reduce':'no-preference'});
  await waitFrames(page);
  const restored = await observe(page);
  assert.equal(before.reduced, defaultReduced);
  assert.equal(toggled.reduced, !defaultReduced);
  assert.equal(restored.reduced, defaultReduced);
  for (const [first, second] of [[before,toggled],[toggled,restored]]) {
    assert.deepEqual(first.animations.map(a=>a.id), second.animations.map(a=>a.id));
    second.animations.forEach((a,i) => assert(a.time > first.animations[i].time));
    assert.equal(first.focus, second.focus);
    assert.deepEqual(first.events, second.events);
  }
  if (standalone) await visibility(page, false);
  else {
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.textContent.trim()==='Actions');
  }
  const hidden = await observe(page);
  assert.equal(await page.getByRole('progressbar').count(), 0);
  assert.equal(hidden.animations.length, 0);
  if (standalone) await visibility(page, true);
  else await page.getByRole('button', {name:'Actions'}).press('ArrowDown');
  await page.waitForFunction(() => document.querySelector('[role=progressbar] svg circle:last-child')?.getAnimations().length === 2);
  const reopened = await observe(page);
  for (const a of reopened.animations) assert(!restored.animations.some(old=>old.id===a.id));
  assert(reopened.animations.every(a => a.time == null || a.time < 160), 'fresh CSS epoch');
  return {before,toggled,restored,hidden,reopened};
}

export async function commandMenuLoadingMotion(browser, origin, output) {
  const results = {};
  for (const host of ['standalone','trigger']) for (const density of ['fine','coarse']) {
    for (const reduced of [false,true]) for (const phase of ['initial','append']) {
      const id = [host,density,reduced?'reduce':'normal',phase].join('-');
      const directory = join(output,id);
      await mkdir(directory,{recursive:true});
      const page = await browser.newPage({viewport:{width:640,height:470}, locale:density==='coarse'?'fr-FR':'en-US',
        hasTouch:density==='coarse', deviceScaleFactor:1, reducedMotion:reduced?'reduce':'no-preference'});
      try {
        await page.route('**/*', route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
        await page.goto(origin+'/?command-loading='+host+(density==='coarse'?'&option-locale=fr-FR':''));
        await page.waitForFunction(()=>Boolean(window.commandMenuLoading));
        const cdp = await page.context().newCDPSession(page);
        await page.addStyleTag({content:'[role=menu] { font-family: Arial !important; }'});
        await page.evaluate(rows => {
          window.commandMotionIds = new WeakMap();
          window.commandMotionId = 0;
          window.commandMenuLoading.patch('idle', rows, false);
        }, phase==='initial'?[]:rows);
        if (host==='trigger') {
          await page.getByRole('button',{name:'Actions'}).press('ArrowDown');
          await popupPainted(page);
        } else {
          await page.getByRole('button',{name:'Before'}).focus();
          await page.keyboard.press('Tab');
        }
        await page.evaluate(({phase,rows})=>window.commandMenuLoading.patch(
          phase==='initial'?'loading':'loadingMore', phase==='initial'?[]:rows, false), {phase,rows});
        await page.waitForFunction(()=>document.querySelector('[role=progressbar] svg circle:last-child')?.getAnimations().length===2);
        const {nodes} = await cdp.send('Accessibility.getFullAXTree');
        const ax = nodes.filter(node=>!node.ignored&&node.role?.value==='progressbar').map(node=>({
          name:node.name.value, value:node.value?.value??null,
          focusable:node.properties?.find(p=>p.name==='focusable')?.value.value??false,
        }));
        const frames = await phaseFrames(page,directory);
        const motion = await lifecycle(page,host==='standalone',reduced);
        results[id] = {host,density,reduced,phase,ax,frames,motion};
      } finally { await page.close(); }
    }
  }
  return results;
}
