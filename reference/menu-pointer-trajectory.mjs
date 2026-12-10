// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/trajectory-cases.json', import.meta.url)));
const centerY = rect => rect.y + rect.height / 2;
const center = rect => [rect.x + rect.width / 2, centerY(rect)];

export async function menuPointerTrajectory(browser, origin) {
  const result = {};
  for (const profile of plan.profiles) {
    const page = await browser.newPage({viewport: {width: 640, height: 470}, reducedMotion: 'reduce'});
    const row = name => page.getByRole('menuitem', {name, exact: true});
    const popup = name => row(name).locator('xpath=ancestor::*[@role="menu"][1]');
    const box = async locator => {
      await locator.waitFor({timeout: 2500});
      const bounds = await locator.boundingBox();
      assert.ok(bounds);
      return bounds;
    };
    try {
      const samples = {};
      const url = `${origin}/?trajectory=${profile.x}${profile.rtl ? '&rtl' : ''}`;
      for (const [name, steps] of Object.entries(plan.scenarios)) {
        await page.goto(url);
        await page.getByRole('button', {name: 'Trajectory'}).click();
        await page.waitForTimeout(170);
        const parent = await box(popup('Travel'));
        const travel = await box(row('Travel'));
        const adjacent = await box(row('Adjacent'));
        const alternate = await box(row('Alternate'));
        const disabled = await box(row('Disabled branch'));
        await page.mouse.move(...center(travel));
        const target = await box(row('Target'));
        const child = await box(popup('Target'));
        const right = child.x > parent.x;
        const toward = fraction => right ? travel.x + travel.width * fraction
          : travel.x + travel.width * (1 - fraction);
        const points = {
          seed: [toward(0.4), centerY(travel)],
          aim: [toward(0.58), travel.y + travel.height * 0.72],
          cross: [toward(0.81), centerY(adjacent)],
          enter: [right ? target.x + 32 : target.x + target.width - 32, centerY(target)],
          direct: center(adjacent),
          sibling: center(alternate),
          reverse: [toward(0.53), centerY(adjacent)],
          'continue-reverse': [toward(0.42), centerY(adjacent)],
          leave: [320, 385],
          return: center(adjacent),
          disabled: center(disabled),
        };
        assert.equal(right ? 'right' : 'left', profile.side);
        await page.waitForTimeout(220);
        const state = step => page.evaluate(step => {
          const branch = [...document.querySelectorAll('[role="menuitem"][aria-expanded="true"]')]
            .map(row => row.textContent.trim().toLowerCase())
            .find(name => ['travel', 'alternate'].includes(name)) ?? '';
          return {step, branch, focus: document.activeElement?.textContent.trim() ?? '',
            actions: window.menuTrace.filter(event => event[0] === 'action').map(event => event[1])};
        }, step);
        const trace = [];
        for (const step of steps) {
          if (step === 'before-expiry') await page.waitForTimeout(630);
          else if (step === 'after-expiry') await page.waitForTimeout(580);
          else if (step === 'keyboard') await page.keyboard.press('ArrowDown');
          else if (step === 'activate-adjacent') await page.keyboard.press('Enter');
          else if (step === 'activate') await page.mouse.click(...points.enter);
          else if (step === 'alternate-leaf') {
            if (await row('Alternate leaf').count()) await page.mouse.click(...center(await box(row('Alternate leaf'))));
          } else await page.mouse.move(...points[step]);
          await page.waitForTimeout(['sibling','disabled'].includes(step) ? 280 : 72);
          trace.push(await state(step));
        }
        samples[name] = {side: profile.side, parent, child, trace};
      }
      result[profile.name] = samples;
    } finally {
      await page.context().close();
    }
  }
  return result;
}
