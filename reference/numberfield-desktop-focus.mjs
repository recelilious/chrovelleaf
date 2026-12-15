// SPDX-License-Identifier: Apache-2.0
import {readFile, rename, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';

async function atomic(directory, file, record) {
  const path = join(directory, file);
  await writeFile(path + '.writing', JSON.stringify(record) + '\n');
  await rename(path + '.writing', path);
}

export async function desktopFocus({makePage, browser, output, PNG, theme, tabBlur}) {
  const page = await makePage(theme, 1, tabBlur ? '?tab-blur' : '?focus');
  const field = page.locator('.number [role=group]');
  const targets = {
    editor: page.getByRole('textbox', {name: 'Amount', exact: true}),
    label: page.locator('.number label'),
    increase: page.getByRole('button', {name: 'Increase Amount', exact: true}),
    decrease: page.getByRole('button', {name: 'Decrease Amount', exact: true}),
    before: page.locator('#before'),
    after: page.locator('#after-amount'),
  };
  await page.evaluate(() => {
    document.title = 'Chrovelleaf pinned NumberField desktop';
    window.desktopFocusEvents = [];
    for (const type of ['focus', 'blur', 'pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup']) {
      window.addEventListener(type, event => {
        const target = event.target === window ? 'window' : event.target.id || event.target.localName || 'document';
        window.desktopFocusEvents.push({type, target, key: event.key ?? null, trusted: event.isTrusted,
          ...(event instanceof PointerEvent ? {x: event.clientX, y: event.clientY,
            button: event.button, buttons: event.buttons, pointerType: event.pointerType} : {})});
      }, true);
    }
  });
  const browserSession = await browser.newBrowserCDPSession();
  const {processInfo} = await browserSession.send('SystemInfo.getProcessInfo');
  const pid = processInfo.find(process => process.type === 'browser').id;
  const centers = {};
  for (const [name, locator] of Object.entries(targets)) {
    const {x, y, width, height} = await locator.boundingBox();
    centers[name] = [x + width / 2, y + height / 2];
  }
  if (tabBlur) {
    centers.blank = await page.evaluate(() => {
      const point = [Math.min(500, innerWidth - 20), 246];
      const hit = document.elementFromPoint(...point);
      if (!hit || hit.closest('.number,button,input,label,[role=button]')) {
        throw new Error('Missing unhandled desktop focus surface');
      }
      return point;
    });
  }
  await page.bringToFront();
  await atomic(output, 'ready.json', {pid, ...centers});

  for (let id = 0; ; id++) {
    const path = join(output, id + '.req');
    const end = Date.now() + 90000;
    let action;
    while (action === undefined) {
      try { action = (await readFile(path, 'utf8')).trim(); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (Date.now() >= end) throw new Error('Desktop focus driver did not send request ' + id);
        await pause(20);
      }
    }
    if (action === 'reset' || action === 'reset-keyboard') {
      await page.evaluate(() => {
        window.setNumericDisabled(false);
        window.setNumericNumber(3);
        document.getElementById('before').focus();
        window.numericEvents.length = 0;
      });
    } else if (action === 'setup-stepper') {
      await targets.increase.evaluate(el => el.focus());
    } else if (action === 'setup-editor') {
      await targets.editor.evaluate(el => el.focus());
    } else if (action === 'disable' || action === 'enable') {
      await page.evaluate(disabled => window.setNumericDisabled(disabled), action === 'disable');
    } else if (action === 'host-before') {
      await targets.before.evaluate(el => el.focus());
    } else if (action === 'outside' || action === 'outside-clear') {
      await targets.after.evaluate((el, clear) => {
        el.focus();
        if (clear) el.blur();
      }, action === 'outside-clear');
    } else if (!['sample', 'inactive', 'notify', 'quit'].includes(action)) {
      throw new Error('Unknown desktop focus request ' + action);
    }

    let ring = null;
    let border = null;
    if (action === 'sample') {
      const {x, y, height} = await field.boundingBox();
      const clip = {x: Math.round(x) - 5, y: Math.round(y + height / 2), width: 6, height: 1};
      const image = PNG.sync.read(await page.screenshot({clip}));
      const pixels = Array.from({length: 6}, (_, i) => [...image.data.subarray(i * 4, i * 4 + 3)]);
      const expected = theme === 'dark' ? '64,105,253' : '75,117,255';
      ring = pixels.filter(color => color.join(',') === expected).length;
      border = pixels[5];
    }
    const state = await field.evaluate((group, sample) => {
      const editor = group.querySelector('input');
      const active = document.activeElement;
      const names = [[editor, 'editor'], [group.querySelector('[slot=increment]'), 'increase'],
        [group.querySelector('[slot=decrement]'), 'decrease'], [document.getElementById('after-amount'), 'after'],
        [document.getElementById('before'), 'before'], [document.body, 'body'],
        [document.getElementById('first'), 'first'], [document.getElementById('last'), 'last']];
      const focus = names.find(([node]) => node === active)?.[1] ?? 'other';
      return {focus, documentFocused: document.hasFocus(), draft: editor.value,
        value: window.getNumericNumber(), disabled: editor.disabled,
        browserFocusVisible: group.hasAttribute("data-focus-visible"),
        browserFocusEvents: sample ? window.desktopFocusEvents.splice(0) : [],
        changes: (sample ? window.numericEvents.splice(0) : []).filter(([name]) => name === 'number').map(([, value]) => value)};
    }, action === 'sample' || action === 'inactive');
    await atomic(output, id + '.json', {...state, ring, border});
    if (action === 'quit') break;
  }
  await page.context().close();
}
