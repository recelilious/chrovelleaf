export async function captureTransition(page, initialReduced) {
  await page.evaluate(() => {
    const panel = document.querySelector('#panel');
    const title = document.querySelector('.header [aria-expanded]');
    const artwork = title.querySelector('svg');
    const animations = () => {
      panel.getBoundingClientRect();
      getComputedStyle(artwork).rotate;
      return [panel.getAnimations().find(a => a.transitionProperty === 'height'),
        artwork.getAnimations().find(a => a.transitionProperty === 'rotate')];
    };
    window.motionProbe = {
      open: window.fixture.open,
      grow: window.fixture.grow,
      async sample(seek) {
        for (const animation of animations()) {
          if (!animation) continue;
          if (seek >= animation.effect.getTiming().duration) {
            animation.finish();
          } else if (seek !== null) {
            animation.pause();
            await animation.ready;
            animation.currentTime = seek;
          } else if (animation.playState !== 'paused') {
            animation.pause();
            await animation.ready;
            animation.currentTime = 0;
          }
        }
        if (seek >= 180) await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        else await Promise.resolve();
        const [height, rotate] = animations();
        const active = document.activeElement;
        return {
          height: panel.getBoundingClientRect().height,
          angle: Number.parseFloat(getComputedStyle(artwork).rotate) || 0,
          heightDuration: height?.effect.getTiming().duration ?? 0,
          angleDuration: rotate?.effect.getTiming().duration ?? 0,
          expanded: title.getAttribute('aria-expanded') === 'true',
          hidden: panel.hasAttribute('hidden'),
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
          focus: active === title ? 'title' : active.id || 'none',
          counts: window.fixture.counts
        };
      }
    };
  });
  const samples = {};
  const sample = async (key, time = null) => {
    samples[key] = await page.evaluate(time => window.motionProbe.sample(time), time);
  };
  const open = value => page.evaluate(value => window.motionProbe.open(value), value);
  const grow = value => page.evaluate(value => window.motionProbe.grow(value), value);
  const reduce = reduced => page.emulateMedia({reducedMotion: reduced ? 'reduce' : 'no-preference'});
  const focusBefore = () => page.locator('#before').focus();
  const tab = () => page.keyboard.press('Tab');

  await sample('idle', 0);
  if (initialReduced) {
    await open(true);
    await sample('reduced-open-start', 0);
    await sample('reduced-open-45', 45);
    await sample('reduced-open-settled', 180);
    await open(false);
    await sample('reduced-closed', 180);
    return samples;
  }
  await open(true);
  await sample('open-start', 0);
  await sample('open-35', 35);
  await sample('open-65', 65);
  await open(false);
  await sample('close-start', 0);
  await sample('close-25', 25);
  await open(true);
  await sample('reopen-start', 0);
  await sample('reopen-30', 30);
  await open(false);
  await sample('second-close-start', 0);
  await sample('second-close-20', 20);
  await sample('second-closed', 180);

  await open(true);
  await sample('grow-open-45', 45);
  await grow(true);
  await sample('grow-still-45');
  await sample('grow-open-75', 75);
  await sample('grow-settled', 180);
  await grow(false);
  await sample('open-shrunk');

  await open(false);
  await sample('resize-close-45', 45);
  await grow(true);
  await sample('resize-close-still-45');
  await open(true);
  await sample('resize-reopen-start', 0);
  await sample('resize-reopen-45', 45);
  await sample('resize-reopen-settled', 180);
  await grow(false);

  await open(false);
  await sample('reduce-close-45', 45);
  await reduce(true);
  await sample('reduce-during-close');
  await sample('reduce-close-settled', 180);
  await open(true);
  await sample('reduced-open-start', 0);
  await sample('reduced-open-45', 45);
  await sample('reduced-open-settled', 180);
  await open(false);
  await sample('reduced-closed', 180);

  await reduce(false);
  await open(true);
  await sample('reduce-open-45', 45);
  await reduce(true);
  await sample('reduce-during-open');
  await grow(true);
  await sample('reduce-grow');
  await sample('reduce-open-settled', 180);
  await reduce(false);
  await sample('restore-motion');
  await open(false);
  await sample('motion-restored-close', 180);
  await open(true);
  await sample('motion-restored-open-45', 45);
  await sample('motion-restored-open', 180);

  await focusBefore();
  await tab();
  await tab();
  await sample('body-focused');
  await open(false);
  await sample('body-close-45', 45);
  await open(true);
  await sample('body-reopen-35', 35);
  await sample('body-reopened', 180);
  await page.keyboard.press('Space');
  await sample('body-activated');
  await open(false);
  await sample('body-closed', 180);
  await focusBefore();
  await tab();
  await sample('closed-title-tab');
  await tab();
  await sample('closed-after-tab');
  await focusBefore();
  await tab();
  await page.keyboard.press('Enter');
  await sample('title-activated', 180);
  return samples;
}
