import assert from 'node:assert/strict';

export async function captureProgressLifecycle(browser, origin) {
  const context = await browser.newContext({viewport: {width: 500, height: 400}, locale: 'en-US',
    deviceScaleFactor: 1, reducedMotion: 'no-preference'});
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(`${origin}/?lifecycle`);
    await page.getByRole('progressbar', {name: 'Loading circle'}).waitFor();
    await page.evaluate(() => { window.progressAnimations = new WeakMap(); window.nextAnimation = 0; });
    const stages = [];
    async function record(stage, operation) {
      const sample = await page.evaluate(operation => {
        const app = document.querySelector('#app');
        if (operation === 'display-off') app.style.display = 'none';
        if (operation === 'display-on') app.style.display = '';
        if (operation === 'visibility-off') app.style.visibility = 'hidden';
        if (operation === 'visibility-on') app.style.visibility = '';
        if (operation === 'determinate') window.setProgressIndeterminate(false);
        if (operation === 'indeterminate') window.setProgressIndeterminate(true);
        return {
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
          controls: [...app.querySelectorAll('[role=progressbar]')].map(element => {
            const circle = element.querySelector('svg circle:last-child');
            const fill = circle ?? element.lastElementChild.firstElementChild;
            const style = getComputedStyle(fill);
            const animations = fill.getAnimations().map(animation => {
              if (!window.progressAnimations.has(animation)) window.progressAnimations.set(animation, ++window.nextAnimation);
              return {id: window.progressAnimations.get(animation), time: animation.currentTime,
                duration: animation.effect.getTiming().duration, state: animation.playState};
            });
            return {animations, bounds: [element.getAttribute('aria-valuemin'), element.getAttribute('aria-valuemax')],
              value: element.getAttribute('aria-valuenow'), text: element.getAttribute('aria-valuetext'),
              transform: style.transform, dashOffset: style.strokeDashoffset};
          })
        };
      }, operation);
      sample.exposedProgressNodes = await page.getByRole('progressbar').count();
      stages.push({stage, ...sample});
      return sample;
    }
    const ticks = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await ticks();
    const initial = await record('active');
    assert.deepEqual(initial.controls.map(c => c.animations.length), [1, 1, 2]);
    // Seek the active animations into the middle, then let real frames advance.
    await page.evaluate(() => { for (const animation of document.getAnimations()) animation.currentTime = 350; });
    await ticks();
    const before = await record('before-toggle');
    await page.emulateMedia({reducedMotion: 'reduce'});
    await ticks();
    const reduced = await record('system-reduce');
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await ticks();
    const full = await record('system-full');
    assert.equal(reduced.reduced, true);
    assert.equal(full.reduced, false);
    const visibilityHidden = await record('visibility-hidden', 'visibility-off');
    await ticks();
    const visibilityShown = await record('visibility-shown', 'visibility-on');
    const animations = step => step.controls.flatMap(c => c.animations);
    for (const pair of [[before, reduced], [reduced, full], [visibilityHidden, visibilityShown]]) {
      assert.deepEqual(animations(pair[1]).map(a => a.id), animations(pair[0]).map(a => a.id));
      animations(pair[1]).forEach((a, index) => assert(a.time > animations(pair[0])[index].time));
    }
    assert.equal(visibilityHidden.exposedProgressNodes, 0);
    const displayHidden = await record('display-none', 'display-off');
    assert.equal(displayHidden.exposedProgressNodes, 0);
    assert.equal(animations(displayHidden).length, 0);
    const displayShown = await record('display-restored', 'display-on');
    const determinate = await record('determinate', 'determinate');
    assert.equal(animations(determinate).length, 0);
    assert.deepEqual(determinate.controls.map(c => [c.value, c.text]), [['42', '42%'], ['42', '42%'], ['42', '42%']]);
    const restarted = await record('indeterminate-restored', 'indeterminate');
    for (const [sample, previous] of [[displayShown, full], [restarted, displayShown]]) {
      assert.equal(sample.exposedProgressNodes, 3);
      assert.equal(animations(sample).length, 4);
      for (const a of animations(sample)) {
        assert(!animations(previous).some(old => old.id === a.id));
        // The new CSS animations are pending or at their initial timeline time.
        assert(a.time === null || a.time === 0);
        assert.equal(a.duration, 1000);
      }
    }
    for (const row of stages.filter(row => row.stage !== 'determinate')) {
      for (const control of row.controls) assert.deepEqual([control.bounds, control.value, control.text], [['0', '100'], null, null]);
    }
    return {stages};
  } finally {
    await context.close();
  }
}
