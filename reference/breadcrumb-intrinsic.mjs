import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {listenLoopback} from './listen-loopback.mjs';

const reference = fileURLToPath(new URL('.', import.meta.url));
const [dependencyDir, outputDir, mode, fontFile, ...options] = process.argv.slice(2);
assert(dependencyDir && outputDir, 'Provide the reference dependencies and an evidence directory');
const [dependencies, output] = [resolve(dependencyDir), resolve(outputDir)];
const traceRenderer = mode === '--trace-renderer' || options.includes('--trace-renderer');
const probeMount = mode === '--mount';
const probeFontLifecycle = mode === '--font-lifecycle';
const probeActivationFocus = mode === '--activation-focus';
const probeCurrentCaption = mode === '--current-caption';
const probeFolder = mode === '--folder-keys';
const probeBoundaries = mode === '--folder-boundaries';
const probeRtlFonts = mode === '--rtl-fonts';
assert(!(probeMount || probeFontLifecycle) || fontFile, 'The font probe requires a local font file');
const mountFont = probeMount || probeFontLifecycle ? await readFile(resolve(fontFile)) : null;
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const {s2} = JSON.parse(await readFile(join(reference, '../research/upstreams.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json'), 'utf8'));
const installed = load(join(dependencies, 'node_modules', s2.name, 'package.json'));
assert.equal(installed.gitHead, s2.commit);
assert.equal(installed.version, s2.version);
assert.equal(lock.packages[`node_modules/${s2.name}`].integrity, s2.integrity);

const plugins = traceRenderer ? [{name: 'breadcrumb-renderer-observer', setup(bundle) {
  bundle.onLoad({filter: /Breadcrumbs\.mjs$/}, async ({path}) => {
    if (!path.replaceAll('\\', '/').includes('/@react-spectrum/s2/dist/private/')) return;
    const source = await readFile(path, 'utf8');
    const anchor = 'let sliceIndex = collection.size - visibleItems;';
    const takeWidth = 'setVisibleItems(Math.max(';
    const hook = 'let [visibleItems, setVisibleItems]';
    const update = 'let updateOverflow = (0, $a1dfd$useCallback)(()=>{';
    const onResize = 'onResize: updateOverflow';
    const onCollection = 'queueMicrotask(updateOverflow)';
    const onFontReady = 'document.fonts?.ready.then(()=>updateOverflow())';
    assert([anchor, takeWidth, hook, update, onResize, onCollection, onFontReady]
      .every(search => source.includes(search)));
    const contents = source.replace(hook, `
      const traceWidth = (cause, value) => {
        (globalThis.breadcrumbWrites ??= []).push({cause, value, collectionSize: collection.size});
        return value;
      };
      ` + hook).replace(anchor, anchor + `
      globalThis.breadcrumbRender = {size: collection.size, visibleItems, sliceIndex,
        keys: children.map(node => node.key), trailing: children.slice(sliceIndex).map(node => node.key)};`)
      .replace(update, update.replace('()=>{', '(trigger)=>{'))
      .replace(onResize, 'onResize: () => updateOverflow("resize")')
      .replace(onCollection, 'queueMicrotask(() => updateOverflow("collection-layout"))')
      .replace(onFontReady, 'document.fonts?.ready.then(() => updateOverflow("font-ready"))')
      .replaceAll('setVisibleItems(collection.size)', 'setVisibleItems(traceWidth(trigger, collection.size))')
      .replace(takeWidth, 'globalThis.breadcrumbWidth = {containerWidth, containerGap, folderGap, newVisibleItems, maxVisibleItems};\n' + takeWidth)
      .replace(/setVisibleItems\((Math\.max\([^;]+)\);/, 'setVisibleItems(traceWidth(trigger, $1));');
    return {contents, loader: 'js', resolveDir: dirname(path)};
  });
}}] : [];
const {outputFiles} = await build({
  absWorkingDir: reference, entryPoints: ['navigation-fixture.jsx', 'breadcrumb-intrinsic-fixture.jsx'],
  outdir: output, bundle: true, write: false, format: 'esm',
  nodePaths: [join(dependencies, 'node_modules')], define: {'process.env.NODE_ENV': '"production"'},
  target: 'chrome141', plugins,
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/' || path === '/legacy') {
    const entry = path === '/' ? 'breadcrumb-intrinsic-fixture' : 'navigation-fixture';
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
      `<!doctype html><html lang="en-US"><meta charset="utf-8"><style>body{margin:0}</style><link rel="stylesheet" href="/${entry}.css"><div id="app"></div><script type="module" src="/${entry}.js"></script>`
    );
  } else if (path === '/mount-font' && mountFont) {
    response.writeHead(200, {'Content-Type': 'font/ttf', 'Cache-Control': 'no-store'}).end(mountFont);
  } else if (files.has(path)) {
    response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(files.get(path));
  } else response.writeHead(404).end();
});
await mkdir(output, {recursive: true});
const origin = await listenLoopback(server);

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const trail = document.querySelector('ol[aria-label="Location"]');
    const measure = trail.querySelector(':scope > [inert]');
    const rect = node => {
      const {x, y, width, height} = node.getBoundingClientRect();
      return {x, y, width, height, offset: node.offsetWidth};
    };
    const textBox = node => {
      if (!node) return null;
      const range = document.createRange();
      range.selectNodeContents(node);
      const {x, y, width, height} = range.getBoundingClientRect();
      return {x, y, width, height};
    };
    const key = node => node?.querySelector('[data-probe-key]')?.dataset.probeKey ?? null;
    return {
      trail: rect(trail), host: rect(document.getElementById('app')),
      gap: Number.parseInt(getComputedStyle(trail).gap, 10),
      direction: getComputedStyle(trail).direction,
      fontStatus: document.fonts.status,
      ...(window.breadcrumbRender ? {renderer: window.breadcrumbRender, measurement: window.breadcrumbWidth,
        writes: window.breadcrumbWrites} : {}),
      inline: [...trail.querySelectorAll(':scope > li')].map(node => {
        const link = node.querySelector('a, [role=link]');
        const folder = node.querySelector('button');
        const glyph = node.querySelector(':scope > svg');
        const caption = node.querySelector('[data-probe-key]');
        const box = rect(node);
        const ancestor = trail.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return {kind: folder ? 'folder' : node.matches('[data-current]') ? 'current' : 'ancestor',
          key: key(node) ?? (link?.getAttribute('href')?.slice(1) || null),
          label: folder ? folder.getAttribute('aria-label') : node.textContent,
          disabled: folder ? folder.disabled : link?.getAttribute('aria-disabled') === 'true',
          labelWidth: link ? rect(link).width : null,
          labelFont: getComputedStyle(link ?? node.firstElementChild ?? node).font,
          ...(folder ? {trigger: rect(folder)} : {}),
          ...(link ? {link: rect(link)} : {}), textBox: textBox(caption),
          glyphBox: glyph ? rect(glyph) : null,
          iconBox: folder?.querySelector('svg') ? rect(folder.querySelector('svg')) : null,
          hitPoints: Object.fromEntries(['top', 'center', 'bottom', 'separator'].map((name, index) => {
            const point = index === 3 && glyph ? rect(glyph) : rect(folder ?? link ?? node);
            const edge = index === 0 ? box.y + 0.5 : index === 2 ? box.y + box.height - 0.5
              : point.y + point.height / 2;
            const target = document.elementFromPoint(point.x + point.width / 2, edge)?.closest('a, button');
            return [name, target && node.contains(target) ? (target === folder ? 'button' : 'link') : null];
          })),
          glyph: glyph ? {width: rect(glyph).width, gap: getComputedStyle(glyph).marginInlineStart} : null,
          insideHost: box.x < ancestor.right && box.x + box.width > ancestor.left,
          hit: node.contains(hit), ...box};
      }),
      hidden: {
        inert: !!measure?.inert, visibility: measure ? getComputedStyle(measure).visibility : null,
        rows: measure ? [...measure.querySelectorAll('[data-hidden-breadcrumb]')].map(node => ({
          key: key(node), label: node.textContent, ...rect(node),
        })) : [],
        folder: measure?.querySelector('button') ? {
          ...rect(measure.querySelector('button')),
          marginStart: getComputedStyle(measure.querySelector('button')).marginInlineStart,
        } : null,
      },
      menu: [...document.querySelectorAll('[role=menuitem]')].filter(node => !node.closest('[data-exiting]')).map(node => ({
        key: node.dataset.key ?? key(node), label: node.textContent,
        disabled: node.getAttribute('aria-disabled') === 'true',
      })),
      focus: document.activeElement === document.body ? 'body'
        : document.activeElement.matches('ol[aria-label="Location"] > li > button') ? 'folder'
          : document.activeElement.dataset.key ?? key(document.activeElement) ?? document.activeElement.getAttribute('aria-label')
          ?? document.activeElement.getAttribute('role') ?? document.activeElement.textContent.trim().slice(0, 90),
      events: window.breadcrumbProbe?.events ?? window.navigationEvents,
    };
  });
}

async function accessible(session) {
  const {root} = await session.send('DOM.getDocument');
  const {nodeId} = await session.send('DOM.querySelector', {nodeId: root.nodeId, selector: 'ol[aria-label="Location"]'});
  const {node: dom} = await session.send('DOM.describeNode', {nodeId});
  const {nodes} = await session.send('Accessibility.getFullAXTree');
  const output = [];
  const trail = nodes.find(node => node.backendDOMNodeId === dom.backendNodeId);
  if (!trail) return output;
  const byId = new Map(nodes.map(node => [node.nodeId, node]));
  function visit(node) {
    if (!node) return;
    if (!node.ignored && ['link', 'button', 'StaticText'].includes(node.role?.value)) {
      output.push({role: node.role.value, name: node.name?.value});
    }
    node.childIds?.forEach(id => visit(byId.get(id)));
  }
  visit(trail);
  return output;
}

async function resize(page, width) {
  await page.locator('#app').evaluate((host, value) => { host.style.width = value + 'px'; }, width);
  await settle(page);
}

async function measurementFonts(session, count) {
  const {root} = await session.send('DOM.getDocument');
  const {nodeIds} = await session.send('DOM.querySelectorAll', {
    nodeId: root.nodeId, selector: 'ol[aria-label="Location"] > [inert] [data-probe-key]',
  });
  assert.equal(nodeIds.length, count, 'one font observation per hidden breadcrumb');
  return Promise.all(nodeIds.map(async nodeId =>
    (await session.send('CSS.getPlatformFontsForNode', {nodeId})).fonts));
}

async function captureRtlFonts(context, chromiumVersion) {
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  const profiles = {};
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    for (const [size, count, lower, upper] of [['M', 4, 214, 230], ['L', 6, 244, 270]]) {
      for (const locale of ['ar', 'en-US']) {
        await page.goto(`${origin}/?size=${size}&rtl&locale=${locale}&count=${count}`);
        await page.locator('ol[aria-label="Location"] > li').first().waitFor();
        await settle(page);
        await resize(page, lower);
        const current = await snapshot(page);
        const fonts = await measurementFonts(session, count);
        const frames = [];
        for (let width = lower; width <= upper; width++) {
          await resize(page, width);
          const {inline} = await snapshot(page);
          frames.push({width, keys: inline.map(row => row.kind === 'folder' ? 'folder' : row.key)});
        }
        const base = `ol[aria-label="Location"] > [inert] [data-hidden-breadcrumb]`;
        const captions = await page.locator(base).evaluateAll(nodes => nodes.map(node => {
          const caption = node.querySelector('[data-probe-key]');
          const text = document.createRange();
          text.selectNodeContents(caption);
          return {font: getComputedStyle(caption).font, width: text.getBoundingClientRect().width};
        }));
        profiles[`${size}-${locale}`] = {direction: current.direction, gap: current.gap, rows: current.hidden.rows,
          folder: current.hidden.folder, captions, fonts, frames};
      }
    }
  } finally {
    await page.close();
  }
  return {upstream: s2, chromium: chromiumVersion, profiles};
}

async function dismiss(page, menu) {
  await settle(page);
  await page.keyboard.press('Escape');
  await settle(page);
  if (await menu.isVisible()) {
    await page.mouse.click(674, 430);
    await menu.waitFor({state: 'hidden', timeout: 3000});
  }
}

async function captureFolderBoundaries(context, chromiumVersion) {
  const profiles = {};
  for (const size of ['M', 'L']) {
    for (const direction of ['ltr', 'rtl']) {
      const page = await context.newPage();
      const query = `size=${size}&${direction}&width=120&folder-keys`;
      const folder = page.locator('ol[aria-label="Location"] > li button');
      const menu = page.getByRole('menu');
      const state = async () => {
        await settle(page);
        const {menu, focus, events} = await snapshot(page);
        return {open: menu.length > 0, focus, events};
      };
      const press = async key => {
        await page.keyboard.press(key);
        return state();
      };
      const begin = async (key, options = '') => {
        await page.goto(`${origin}/?${query}${options}`);
        await folder.waitFor();
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await resize(page, 119);
        await resize(page, 120);
        await folder.focus();
        await page.keyboard.press(key);
        await menu.waitFor({timeout: 2000});
        return state();
      };
      const hold = async key => {
        try {
          const states = [];
          for (let step = 0; step < 3; step++) {
            await page.keyboard.down(key);
            states.push(await state());
          }
          return states;
        } finally {
          await page.keyboard.up(key);
        }
      };
      try {
        const down = [await begin('ArrowDown'), await press('ArrowUp'), await press('ArrowDown')];
        const up = [await begin('ArrowUp'), await press('ArrowDown'), await press('ArrowUp')];
        const heldDown = [await begin('ArrowUp'), ...await hold('ArrowDown')];
        const heldUp = [await begin('ArrowDown'), ...await hold('ArrowUp')];
        const endpoints = [await begin('ArrowDown', '&disabled-keys=k1,k4'), await press('ArrowUp'),
          await press('ArrowDown'), await press('ArrowDown'), await press('Enter')];
        const single = [await begin('ArrowUp', '&disabled-keys=k1,k3,k4'), await press('ArrowDown'),
          await press('ArrowUp'), ...await hold('Enter'), await state()];
        single.push(await press('ArrowDown'));
        const backTab = [await begin('ArrowDown'), await press('Shift+Tab'), await press('Enter')];
        const forwardTab = [await begin('ArrowUp'), await press('Tab'), await press('Enter')];
        const escaped = [await begin('ArrowDown'), await press('ArrowUp')];
        await page.keyboard.press('Escape');
        await folder.and(page.locator(':focus')).waitFor({timeout: 2500});
        escaped.push(await state(), await press('ArrowUp'));
        const removed = [await begin('ArrowDown', '&count=4')];
        await resize(page, 600);
        removed.push(await state(), await press('Enter'));
        profiles[`${size}-${direction}`] = {down, up, heldDown, heldUp, endpoints, single, backTab,
          forwardTab, escaped, removed};
      } finally {
        await page.close();
      }
    }
  }
  return {upstream: s2, chromium: chromiumVersion, profiles};
}

async function captureFolderKeys(context, chromiumVersion) {
  const profiles = {};
  for (const size of ['M', 'L']) {
    for (const direction of ['ltr', 'rtl']) {
      const page = await context.newPage();
      const query = `size=${size}&${direction}&count=6&width=120&folder-keys`;
      const folder = page.locator('ol[aria-label="Location"] > li button');
      const menu = page.getByRole('menu');
      const press = async key => {
        await page.keyboard.press(key);
        await settle(page);
        return snapshot(page);
      };
      const open = async key => {
        await folder.focus();
        await page.keyboard.press(key);
        await menu.waitFor({timeout: 2000});
        await settle(page);
        return snapshot(page);
      };
      const click = async target => {
        const box = await target.boundingBox();
        assert(box, 'The directed pointer target is painted');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await settle(page);
        return snapshot(page);
      };
      try {
        await page.goto(`${origin}/?${query}&disabled-keys=k1,k4`);
        const down = await open('ArrowDown');
        const skipped = await press('ArrowDown');
        const disabledRow = await click(menu.getByRole('menuitem', {name: 'Documents'}));
        await press('Escape');
        await menu.waitFor({state: 'hidden'});
        await page.locator('ol[aria-label="Location"] > li button:focus').waitFor({timeout: 3000});
        const escaped = await snapshot(page);
        const up = await open('ArrowUp');
        await resize(page, 600);
        const resized = await snapshot(page);
        await press('Escape');
        await menu.waitFor({state: 'hidden'});
        await page.locator('ol[aria-label="Location"] > li button:focus').waitFor({timeout: 3000});
        const restored = await snapshot(page);
        const reopened = await press('ArrowDown');
        const activated = await press('Enter');
        await menu.waitFor({state: 'hidden'});
        await page.locator('ol[aria-label="Location"] > li button:focus').waitFor({timeout: 3000});
        const activatedFocus = await snapshot(page);
        await open('ArrowDown');
        const pointerActivation = await click(menu.getByRole('menuitem', {name: 'Shared'}));
        await menu.waitFor({state: 'hidden'});

        await page.goto(`${origin}/?${query}&disabled-keys=k2`);
        const middle = [await open('ArrowDown'), await press('ArrowDown'), await press('ArrowUp')];
        await dismiss(page, menu);

        await page.goto(`${origin}/?${query}&disabled-keys=k1,k2,k3,k4`);
        const allDisabledDown = [await open('ArrowDown'), await press('Enter')];
        await dismiss(page, menu);
        const allDisabledUp = [await open('ArrowUp'), await press('Enter')];
        await dismiss(page, menu);

        await page.goto(`${origin}/?${query}&disabled`);
        await folder.waitFor();
        await page.locator('#before').focus();
        const disabledTab = await press('Tab');
        const disabledClick = await click(folder);
        const disabledArrows = [await press('ArrowDown'), await press('ArrowUp')];
        await resize(page, 600);
        const disabledResize = await snapshot(page);
        profiles[`${size}-${direction}`] = {
          down, skipped, disabledRow, escaped, up, resized, restored, reopened, activated, activatedFocus,
          pointerActivation, middle, allDisabledDown, allDisabledUp, disabledTab, disabledClick, disabledArrows,
          disabledResize,
        };
      } finally {
        await page.close();
      }
    }
  }
  return {upstream: s2, chromium: chromiumVersion, profiles};
}

async function fontFolder(page) {
  const trigger = page.locator('ol[aria-label="Location"] > li button');
  if (!(await trigger.count())) return null;
  const menu = page.getByRole('menu');
  await page.locator('#before').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal((await snapshot(page)).focus, 'folder');
  await page.keyboard.press('ArrowDown');
  await menu.waitFor();
  await settle(page);
  const opened = await snapshot(page);
  await page.keyboard.press('End');
  const last = await snapshot(page);
  await page.keyboard.press('Escape');
  await menu.waitFor({state: 'hidden'});
  await settle(page);
  const escaped = await snapshot(page);
  await page.keyboard.press('ArrowUp');
  await menu.waitFor();
  await settle(page);
  assert.equal((await snapshot(page)).focus, last.focus, 'ArrowUp reopens on the last row');
  const previous = last.events.length;
  await page.keyboard.press('Enter');
  await menu.waitFor({state: 'hidden'});
  await page.waitForFunction(() => document.activeElement ===
    document.querySelector('ol[aria-label="Location"] > li button'), undefined, {timeout: 1500});
  const activated = await snapshot(page);
  return {keys: opened.menu.map(row => row.key), first: opened.focus, last: last.focus,
    escaped: escaped.focus, action: activated.events.slice(previous), restored: activated.focus};
}

async function captureActivationFocus(context, chromiumVersion) {
  const cases = {};
  for (const direction of ['ltr', 'rtl']) {
    for (const close of ['Enter', 'Escape', 'pointer']) {
      for (let repeat = 1; repeat <= 5; repeat++) {
        const page = await context.newPage();
        const params = new URLSearchParams({size: 'M', width: '600', locale: 'en-US', 'folder-keys': ''});
        if (direction === 'rtl') params.set('rtl', '');
        try {
          await page.goto(origin + '/?' + params);
          await settle(page);
          await page.evaluate(() => {
            window.breadcrumbProbe.replaceLabel();
            window.breadcrumbProbe.append();
          });
          await settle(page);
          const trigger = page.locator('ol[aria-label="Location"] > li button');
          await page.locator('#before').focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Tab');
          assert.equal((await snapshot(page)).focus, 'folder');
          await page.keyboard.press('ArrowUp');
          const menu = page.getByRole('menu');
          await menu.waitFor();
          await settle(page);
          await page.evaluate(() => {
            const folder = document.querySelector('ol[aria-label="Location"] > li button');
            const key = node => node === document.body ? 'body' : node === folder ? 'folder' :
              node?.closest('[role=menuitem]')?.dataset.key ?? node?.id ?? null;
            const focus = () => ({focus: key(document.activeElement), folderConnected: folder.isConnected,
              menu: Boolean(document.querySelector('[role=menu]')),
              route: window.breadcrumbProbe.events.map(event => [event.kind, event.value])});
            window.focusSamples = {initial: focus(), events: [], frames: []};
            for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'focusin', 'focusout']) {
              document.addEventListener(type, event => {
                window.focusSamples.events.push({type, target: key(event.target), related: key(event.relatedTarget), ...focus()});
              }, true);
            }
            window.afterActivation = () => new Promise(resolve => {
              const frame = () => {
                window.focusSamples.frames.push(focus());
                if (window.focusSamples.frames.length < 30) requestAnimationFrame(frame);
                else resolve(window.focusSamples);
              };
              requestAnimationFrame(frame);
            });
          });
          if (close === 'pointer') await menu.getByRole('menuitem').last().click();
          else await page.keyboard.press(close);
          const result = await page.evaluate(() => window.afterActivation());
          assert.equal(result.initial.focus, 'k4');
          assert(result.frames.every(frame => frame.folderConnected));
          const final = result.frames.at(-1);
          const action = close === 'Escape' ? [] : [['action', 'k4'], ['route', '#k4']];
          assert.deepEqual(final.route, action);
          assert.equal(final.focus, 'folder');
          assert.equal(final.menu, false);
          cases[[direction, close, repeat].join('/')] = result;
        } finally {
          await page.close();
        }
      }
    }
  }
  return {upstream: s2, chromium: chromiumVersion, cases};
}

async function captureCurrentCaption(context, chromiumVersion) {
  const {PNG} = load('pngjs');
  const cases = {};
  for (const direction of ['ltr', 'rtl']) {
    for (const [layout, width, clip] of [
      ['tight', 200, 'none'], ['tight', 200, 'host'], ['tight', 200, 'outer'],
      ['embedded', 200, 'none'], ['embedded', 200, 'host'], ['embedded', 200, 'outer'],
      ['roomy', 230, 'none'],
    ]) {
      for (const layer of ['back', 'front']) {
        const params = new URLSearchParams({width, 'caption-edge': layout, clip, locale: 'en-US'});
        if (direction === 'rtl') params.set('rtl', '');
        if (layer === 'front') params.set('front', '');
        const name = [direction, layout, clip, layer].join('-');
        const page = await context.newPage();
        try {
          await page.goto(origin + '/?' + params);
          await settle(page);
          await page.evaluate(() => {
            window.breadcrumbProbe.replaceLabel();
            window.breadcrumbProbe.append();
          });
          await settle(page);
          const geometry = await page.evaluate(() => {
            const box = node => {
              const {x, y, width, height} = node.getBoundingClientRect();
              return {x, y, width, height};
            };
            const host = document.getElementById('edge-host');
            const outer = document.getElementById('edge-outer');
            const list = host.querySelector('ol');
            const row = list.querySelector(':scope > li[data-current]');
            const caption = row.querySelector('[data-probe-key]');
            const text = document.createRange();
            text.selectNodeContents(caption);
            const rail = box(host);
            const rtl = getComputedStyle(host).direction === 'rtl';
            const edge = rtl ? rail.x : rail.x + rail.width;
            const captionBox = box(text);
            const probe = {x: edge + (rtl ? -2.5 : 2.5), y: captionBox.y + captionBox.height / 2};
            const hit = document.elementFromPoint(probe.x, probe.y);
            const computed = getComputedStyle(caption.parentElement);
            return {host: rail, outer: box(outer), list: box(list), row: box(row), caption: captionBox,
              probe, hit: hit?.closest('#neighbor') ? 'adjacent' : hit?.closest('li[data-current]') ? 'current' : hit?.nodeName,
              textOverflow: computed.textOverflow, textOverflowX: computed.overflowX,
              hostOverflow: getComputedStyle(host).overflowX, outerOverflow: getComputedStyle(outer).overflowX,
              flexShrink: getComputedStyle(row).flexShrink, currentLink: Boolean(row.querySelector('a,button,[tabindex="0"]'))};
          });
          const raster = PNG.sync.read(await page.screenshot({path: join(output, name + '.png')}));
          const {host: hostBox, caption} = geometry;
          let insideInk = 0;
          let outsideInk = 0;
          for (let y = Math.floor(caption.y); y < Math.ceil(caption.y + caption.height); y++) {
            for (let x = Math.floor(caption.x); x < Math.ceil(caption.x + caption.width); x++) {
              const offset = (y * raster.width + x) * 4;
              if (Math.max(...raster.data.subarray(offset, offset + 3)) >= 190) continue;
              if (x < hostBox.x || x >= hostBox.x + hostBox.width) outsideInk++;
              else insideInk++;
            }
          }
          await page.mouse.click(geometry.probe.x, geometry.probe.y);
          const neighborFocusedOnClick = await page.evaluate(() => document.activeElement?.id === 'neighbor');
          await page.locator('#before').focus();
          const tab = [];
          for (let stop = 0; stop < 6; stop++) {
            await page.keyboard.press('Tab');
            tab.push(await page.evaluate(() => {
              const active = document.activeElement;
              if (active.matches('ol > li > button')) return 'folder';
              return active.querySelector('[data-probe-key]')?.dataset.probeKey ?? active.id;
            }));
            if (tab.at(-1) === 'after') break;
          }
          const events = await page.evaluate(() => window.breadcrumbProbe.events);
          cases[name] = {...geometry, insideInk, outsideInk, neighborFocusedOnClick, tab, events};
        } finally {
          await page.close();
        }
      }
    }
  }
  return {upstream: s2, chromium: chromiumVersion, cases};
}

async function captureFontLifecycle(context, chromiumVersion) {
  const cases = {};
  const profiles = ['M', 'L'].flatMap(size => ['ltr', 'rtl'].flatMap(direction =>
    [200, 600].flatMap(width => ['present-height', 'present-width', 'assigned-before-size',
      'assigned-after-height', 'ready-size'].map(phase => ({size, direction, width, phase, count: 6})))));
  profiles.push(
    {size: 'M', direction: 'ltr', width: 600, phase: 'present-height', count: 2},
    {size: 'M', direction: 'ltr', width: 600, phase: 'present-height', count: 4},
    {size: 'L', direction: 'rtl', width: 360, phase: 'present-height', count: 6},
    {size: 'L', direction: 'rtl', width: 600, phase: 'present-height', count: 9},
    ...[200, 600].flatMap(width => [1, 2].map(first => ({
      size: 'M', direction: 'rtl', width, phase: 'arabic-batch-' + first, count: 6, first,
    }))),
  );
  for (const {size, direction, width, phase, count, first} of profiles) {
    const page = await context.newPage();
    const firstHeld = phase !== 'ready-size';
    const deferred = phase.startsWith('assigned');
    const batches = [1, 2, 3].map(batch => ({batch, ...Promise.withResolvers()}));
    const sample = async () => {
      await page.evaluate(async () => {
        for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
      });
      return snapshot(page);
    };
    const result = {};
    try {
      for (const {batch, promise} of batches) {
        await page.route(new RegExp('/mount-font\\?batch=' + batch + '$'), async route => {
          await promise;
          await route.continue();
        });
      }
      const flags = new URLSearchParams({size, width, count, 'folder-keys': ''});
      if (first) flags.set('font-batch', '');
      else flags.set('locale', 'en-US');
      if (firstHeld) flags.set('held-font', '');
      if (deferred) flags.set('deferred', '');
      if (direction === 'rtl') flags.set('rtl', '');
      if (count === 9) flags.set('long', '');
      await page.goto(origin + '/?' + flags, {waitUntil: 'domcontentloaded'});
      await page.locator('ol[aria-label="Location"]').waitFor({state: 'attached'});
      result.mounted = await sample();
      if (deferred && phase === 'assigned-before-size') {
        await page.evaluate(() => window.breadcrumbProbe.assign());
      }
      result.beforeCompletion = await sample();
      if (first || phase === 'present-height') {
        const session = await context.newCDPSession(page);
        await session.send('DOM.enable');
        await session.send('CSS.enable');
        result.fonts = await measurementFonts(session, count);
        await session.detach();
      }
      if (firstHeld) assert.equal(result.beforeCompletion.fontStatus, 'loading');
      if (first) {
        batches[first - 1].resolve();
        await page.evaluate(index => window.breadcrumbProbe.firstFaces[index], first - 1);
        result.partialCompletion = await sample();
        assert.equal(result.partialCompletion.fontStatus, 'loading');
      }
      batches[0].resolve();
      batches[1].resolve();
      await page.evaluate(() => window.breadcrumbProbe.fontRequested ?? Promise.resolve());
      await settle(page);
      result.afterCompletion = await snapshot(page);
      if (phase === 'assigned-after-height') {
        await page.evaluate(() => window.breadcrumbProbe.assign());
      }
      result.populated = await sample();
      result.firstFolder = await fontFolder(page);
      const secondBatch = async () => {
        await page.evaluate(() => window.breadcrumbProbe.loadAgain());
        result.secondPending = await sample();
        assert.equal(result.secondPending.fontStatus, 'loading');
        batches[2].resolve();
        await page.evaluate(() => window.breadcrumbProbe.secondFont);
        await settle(page);
        result.secondComplete = await snapshot(page);
      };
      if (phase !== 'present-width') await secondBatch();
      if (phase.endsWith('height') || first) {
        await page.locator('ol[aria-label="Location"]').evaluate(node => {
          node.style.minHeight = node.getBoundingClientRect().height + 8 + 'px';
        });
      } else if (phase.endsWith('width')) {
        await resize(page, width + 1);
      } else {
        await page.evaluate(() => window.breadcrumbProbe.replaceLabel());
        result.sameCount = await sample();
        await page.evaluate(() => window.breadcrumbProbe.append());
      }
      result.invalidated = await sample();
      if (phase === 'present-width') await secondBatch();
      result.finalFolder = await fontFolder(page);
      cases[[size, direction, width, phase, count].join('/')] = result;
    } finally {
      for (const batch of batches) batch.resolve();
      await page.close();
    }
  }
  return {upstream: s2, chromium: chromiumVersion, cases};
}

async function captureMounts(context, chromiumVersion) {
  const cases = {};
  for (const size of ['M', 'L']) {
    for (const width of [200, 600]) {
      for (const phase of ['present-ready', 'present-held', 'assigned-before-ready', 'assigned-after-ready']) {
        const page = await context.newPage();
        const session = await context.newCDPSession(page);
        const held = phase !== 'present-ready';
        const deferred = phase.startsWith('assigned');
        let releaseFont;
        const latch = new Promise(resolve => { releaseFont = resolve; });
        const phases = {};
        try {
          if (held) {
            await page.route(/\/mount-font\?batch=1$/, async route => {
              await latch;
              await route.continue();
            });
          }
          await page.addInitScript(() => {
            const timeline = [];
            window.mountBreadcrumbTrace = timeline;
            const observe = () => {
              const trail = document.querySelector('ol[aria-label="Location"]');
              const inline = [...(trail?.querySelectorAll(':scope > li') ?? [])].map(row =>
                row.querySelector(':scope > button') ? 'folder' : row.querySelector('[data-probe-key]')?.dataset.probeKey);
              const last = timeline.at(-1);
              if (last?.fonts === document.fonts.status && String(last.inline) === String(inline)) return;
              timeline.push({time: performance.now(), inline, fonts: document.fonts.status});
            };
            new MutationObserver(observe).observe(document, {subtree: true, childList: true});
            document.fonts.addEventListener('loadingdone', observe);
          });
          const flags = (held ? '&held-font' : '') + (deferred ? '&deferred' : '');
          await page.goto(`${origin}/?size=${size}&width=${width}${flags}`, {waitUntil: 'domcontentloaded'});
          await page.locator('ol[aria-label="Location"]').waitFor({state: 'attached'});
          phases.mount = await snapshot(page);
          if (held) assert.equal(phases.mount.fontStatus, 'loading');
          if (phase === 'assigned-before-ready') {
            await page.evaluate(() => window.breadcrumbProbe.assign());
            await page.locator('ol > li').first().waitFor();
          }
          await page.evaluate(async () => {
            for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          });
          phases.beforeFontRelease = await snapshot(page);
          releaseFont();
          await settle(page);
          phases.afterFontRelease = await snapshot(page);
          if (phase === 'assigned-after-ready') {
            await page.evaluate(() => window.breadcrumbProbe.assign());
            await page.locator('ol > li').first().waitFor();
            phases.afterAssignment = await snapshot(page);
          }
          await settle(page);
          phases.settled = await snapshot(page);
          const ax = await accessible(session);
          const timeline = await page.evaluate(() => window.mountBreadcrumbTrace);
          const folder = page.locator('ol[aria-label="Location"] > li button');
          let folderKeys = [];
          let activation = [];
          if (await folder.count()) {
            await folder.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('menu');
            await menu.waitFor();
            folderKeys = (await snapshot(page)).menu.map(row => row.key);
            if (folderKeys.at(-1) === 'k5') {
              await settle(page);
              await page.keyboard.press('End');
              await page.keyboard.press('Enter');
              await settle(page);
              activation = (await snapshot(page)).events;
            }
            await dismiss(page, menu);
          }
          await page.locator('ol[aria-label="Location"]').evaluate(node => {
            node.style.minHeight = node.getBoundingClientRect().height + 8 + 'px';
          });
          await settle(page);
          phases.afterHeightResize = await snapshot(page);
          await resize(page, width - 1);
          await resize(page, width);
          phases.afterResize = await snapshot(page);
          await folder.focus();
          await page.keyboard.press('Enter');
          const resizedMenu = page.getByRole('menu');
          await resizedMenu.waitFor();
          const afterResizeFolderKeys = (await snapshot(page)).menu.map(row => row.key);
          await dismiss(page, resizedMenu);
          cases[`${size}-${width}-${phase}`] = {
            phases, ax, folderKeys, afterResizeFolderKeys, timeline, activation,
          };
        } finally {
          releaseFont();
          await page.close();
        }
      }
    }
  }
  return {upstream: s2, chromium: chromiumVersion, cases};
}

async function captureWidths(context, chromiumVersion) {
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const report = {upstream: s2, chromium: chromiumVersion, legacy: {}, profiles: {}, interactions: {}};
  for (const size of ['M', 'L']) {
    for (const width of [200, 600]) {
      await page.goto(`${origin}/legacy?width=${width}&size=${size}`);
      await page.locator('ol[aria-label="Location"]').waitFor();
      const early = await snapshot(page);
      await settle(page);
      const dom = await snapshot(page);
      const ax = await accessible(session);
      const folder = page.getByRole('button', {name: 'More items'});
      await folder.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menu').waitFor();
      const {menu} = await snapshot(page);
      report.legacy[`${size}-${width}`] = {early, dom, ax, menu};
    }
  }
  await writeFile(join(output, 'legacy.json'), JSON.stringify(report.legacy, null, 2) + '\n');
  for (const size of ['M', 'L']) {
    for (const direction of ['ltr', 'rtl']) {
      for (const collection of ['0', '1', '2', '4', '6', 'long']) {
        const name = `${size}-${direction}-${collection}`;
        const query = `size=${size}&${direction}&` + (collection === 'long' ? 'long' : 'count=' + collection);
        await page.goto(`${origin}/?${query}`);
        await page.locator('ol[aria-label="Location"]').waitFor({state: 'attached'});
        await settle(page);
        const widths = ['4', '6', 'long'].includes(collection)
          ? [600, 420, 340, 300, 280, 260, 240, 220, 210, 200, 190, 180, 160, 120, 80, 200, 600]
          : [600, 200, 80, 600];
        const frames = [];
        for (const width of widths) {
          await resize(page, width);
          const dom = await snapshot(page);
          frames.push({hostWidth: width, ...dom, ...(width === 200 || width === 600 ? {ax: await accessible(session)} : {})});
        }
        const folders = {};
        const folder = page.locator('ol[aria-label="Location"] > li button');
        for (const width of [120, 200, 600]) {
          await resize(page, width);
          if (await folder.count()) {
            await folder.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('menu');
            await menu.waitFor();
            folders[width] = (await snapshot(page)).menu;
            await dismiss(page, menu);
          }
        }
        report.profiles[name] = {frames, folders};
      }
    }
  }
  await writeFile(join(output, 'profiles.json'), JSON.stringify(report.profiles, null, 2) + '\n');
  for (const size of ['M', 'L']) {
    for (const direction of ['ltr', 'rtl']) {
      const cases = {};
      for (const [name, count, focusKey] of [
        ['within', 6, 'ArrowDown'], ['moves-to-inline', 6, 'End'], ['removes', 4, 'ArrowDown'],
      ]) {
        const query = `size=${size}&${direction}&count=${count}`;
        await page.goto(`${origin}/?${query}&width=120`);
        const folder = page.locator('ol[aria-label="Location"] > li button');
        await folder.focus();
        await page.keyboard.press('Enter');
        const menu = page.getByRole('menu');
        await menu.waitFor();
        await settle(page);
        await page.keyboard.press(focusKey);
        const opened = await snapshot(page);
        await resize(page, 600);
        const resized = await snapshot(page);
        await page.keyboard.press('Enter');
        await settle(page);
        const activated = await snapshot(page);
        await dismiss(page, menu);
        if (await folder.count()) {
          await folder.focus();
          await page.keyboard.press('Enter');
          await menu.waitFor();
          await settle(page);
          await page.keyboard.press('Escape');
          await settle(page);
        }
        const escaped = await snapshot(page);
        await page.goto(`${origin}/?${query}&width=600`);
        const ancestor = page.locator('ol[aria-label="Location"] > li a').first();
        await ancestor.waitFor();
        await settle(page);
        await ancestor.click({timeout: 3500});
        cases[name] = {opened, resized, activated, escaped, inline: await snapshot(page)};
      }
      report.interactions[`${size}-${direction}`] = cases;
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(join(output, 'reference.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Captured pinned Breadcrumbs geometry, folder membership and accessibility in Chromium ${report.chromium}.`);
}

let browser;
try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const context = await browser.newContext({viewport: {width: 680, height: 440}, deviceScaleFactor: 1,
    locale: 'en-US', colorScheme: 'light', reducedMotion: 'reduce'});
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  if (probeCurrentCaption) {
    const captions = await captureCurrentCaption(context, browser.version());
    await writeFile(join(output, 'current-caption.json'), JSON.stringify(captions, null, 2) + '\n');
    console.log(`Captured ${Object.keys(captions.cases).length} Breadcrumbs caption and clipping profiles.`);
  } else if (probeActivationFocus) {
    const focus = await captureActivationFocus(context, browser.version());
    await writeFile(join(output, 'activation-focus.json'), JSON.stringify(focus, null, 2) + '\n');
    console.log(`Captured ${Object.keys(focus.cases).length} Breadcrumbs activation and focus traces.`);
  } else if (probeFontLifecycle) {
    const lifecycle = await captureFontLifecycle(context, browser.version());
    await writeFile(join(output, 'font-lifecycle.json'), JSON.stringify(lifecycle, null, 2) + '\n');
    console.log(`Captured ${Object.keys(lifecycle.cases).length} Breadcrumbs font lifecycle profiles.`);
  } else if (probeMount) {
    const mount = await captureMounts(context, browser.version());
    await writeFile(join(output, 'mount.json'), JSON.stringify(mount, null, 2) + '\n');
    console.log(`Captured ${Object.keys(mount.cases).length} Breadcrumbs mount cases with a real font load.`);
  } else if (probeFolder) {
    const keys = await captureFolderKeys(context, browser.version());
    await writeFile(join(output, 'folder-keys.json'), JSON.stringify(keys, null, 2) + '\n');
    console.log(`Captured Breadcrumbs folder keys in ${Object.keys(keys.profiles).length} profiles.`);
  } else if (probeBoundaries) {
    const boundaries = await captureFolderBoundaries(context, browser.version());
    await writeFile(join(output, 'folder-boundaries.json'), JSON.stringify(boundaries, null, 2) + '\n');
    console.log(`Captured Breadcrumbs folder boundaries in ${Object.keys(boundaries.profiles).length} profiles.`);
  } else if (probeRtlFonts) {
    const rtl = await captureRtlFonts(context, browser.version());
    await writeFile(join(output, 'rtl-fonts.json'), JSON.stringify(rtl, null, 2) + '\n');
    console.log(`Captured Breadcrumbs RTL font metrics in ${Object.keys(rtl.profiles).length} profiles.`);
  } else {
    await captureWidths(context, browser.version());
  }
} finally {
  await browser?.close();
  server.close();
}
