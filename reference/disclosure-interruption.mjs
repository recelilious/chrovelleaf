import assert from 'node:assert/strict';

export const controls = ['accordion', 'disclosure'];
export const profiles = ['coarse', 'dark-rtl', 'disabled-accessory', 'reduced-motion'];
const start = ['closed', 'title-focus', 'open', 'accessory-pointer', 'body-focus'];
export const motionSteps = [
  'closing-focused', 'exposed-pointer', 'clipped-pointer', 'closing-tab', 'reversing', 'late-collapse'
];

export function validateProfile(control, profile) {
  assert.ok(controls.includes(control) && profiles.includes(profile),
    'supply accordion or disclosure and coarse, dark-rtl, disabled-accessory, or reduced-motion');
}

export function checkpoints(profile) {
  return profile === 'reduced-motion' ?
    [...start, 'reduced-close', 'reduced-focus-settled', 'reduced-clipped-pointer', 'closed-tab', 'reopened', 'pointer-closed'] :
    [...start, ...motionSteps.slice(0, 3), ...(profile === 'disabled-accessory' ? ['disabled-accessory-closing'] : []),
      ...motionSteps.slice(3, -1), 'reopened', 'late-collapse', 'closed-focus', 'closed-tab'];
}

export async function captureInterruption({page, steps, record, freezeAt, unfreeze, settle, tabFromBefore, profile}) {
  await page.evaluate(() => {
    window.fixturePointerEvents = [];
    document.addEventListener('pointerdown', event => {
      window.fixturePointerEvents.push({type: event.pointerType, trusted: event.isTrusted});
    }, {capture: true});
  });
  const reduced = profile === 'reduced-motion';
  const stops = profile === 'disabled-accessory' ? 2 : 3;
  const host = expanded => page.evaluate(value => window.fixture.open(value), expanded);
  const click = async (bounds, dx, dy) => {
    const [x, y] = bounds;
    if (profile === 'coarse') {
      await page.touchscreen.tap(x + dx, y + dy);
    } else {
      await page.mouse.click(x + dx, y + dy);
      await page.mouse.move(380, 210);
    }
  };
  await tabFromBefore(0);
  await record('closed');
  await tabFromBefore(1);
  await record('title-focus');
  const {title, accessory} = steps.closed;
  await tabFromBefore(0);
  await click(title, title[2] / 2, title[3] / 2);
  if (!reduced) await settle();
  await record('open');
  await click(accessory, 5, 5);
  await record('accessory-pointer');
  await tabFromBefore(stops);
  await record('body-focus');
  const {body} = steps['body-focus'];
  await host(false);
  if (reduced) {
    await record('reduced-close');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await record('reduced-focus-settled');
    await click(body, 5, 5);
    await record('reduced-clipped-pointer');
    await tabFromBefore(stops);
    await record('closed-tab');
    await host(true);
    await record('reopened');
    await click(title, title[2] / 2, title[3] / 2);
    await record('pointer-closed');
    return;
  }
  await freezeAt(55);
  await record('closing-focused');
  await click(body, 5, 5);
  await record('exposed-pointer');
  await click(body, 5, body[3] - 2);
  await record('clipped-pointer');
  if (profile === 'disabled-accessory') {
    await click(accessory, 5, 5);
    await record('disabled-accessory-closing');
  }
  await tabFromBefore(stops);
  await record('closing-tab');
  await host(true);
  await freezeAt(33);
  await record('reversing');
  await unfreeze();
  await settle();
  await record('reopened');
  await host(false);
  await freezeAt(116);
  await record('late-collapse');
  await unfreeze();
  await settle();
  await record('closed-focus');
  await tabFromBefore(stops);
  await record('closed-tab');
}
