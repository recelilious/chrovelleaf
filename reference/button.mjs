import assert from 'node:assert/strict';

const pressTimesMs = [0, 37.5, 75, 150];

// Force a style read before finding the transition. Timed samples use the
// transition's own timeline, so browser scheduling cannot shift sample times.
const animationHelpers = {
  settle: subject => {
    void getComputedStyle(subject).transform;
    for (const animation of subject.getAnimations()) animation.finish();
  },
  pressFrames: async (subject, times) => {
    const readTransform = () => {
      const transform = getComputedStyle(subject).transform;
      const {width, height} = subject.getBoundingClientRect();
      return {transform, width, height};
    };
    readTransform();
    const transition = subject.getAnimations().find(animation => animation.transitionProperty === 'transform');
    if (!transition) throw new Error('Expected an active S2 transform transition');
    const {duration} = transition.effect.getTiming();
    transition.pause();
    transition.currentTime = times[0];
    await transition.ready;
    return {duration, frames: times.map(time => {
      transition.currentTime = time;
      return {time, ...readTransform()};
    })};
  }
};

export async function captureButton(page, origin, output) {
  await page.addInitScript(() => {
    window.referenceDomEvents = [];
    for (const type of ['focusin', 'focusout', 'pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup', 'click']) {
      document.addEventListener(type, event => {
        window.referenceDomEvents.push({
          type,
          target: event.target.id || event.target.tagName.toLowerCase(),
          trusted: event.isTrusted,
          ...(event.key && {key: event.key, repeat: event.repeat}),
          ...(event.pointerType && {pointerType: event.pointerType, x: event.clientX, y: event.clientY})
        });
      }, {capture: true});
    }
  });
  await page.goto(origin + '/button');
  const subject = page.getByRole('button', {name: 'Reference button', exact: true});
  const cdp = await page.context().newCDPSession(page);
  await subject.waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const {root} = await cdp.send('DOM.getDocument');
  const {nodeId: labelId} = await cdp.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '#subject [data-rsp-slot=text]'
  });
  const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId: labelId});
  assert(fonts.length > 0, 'Chromium did not report a rendered font');

  const trace = [];
  const settled = async (step, {screenshot = false, settle = true} = {}) => {
    if (settle) await subject.evaluate(animationHelpers.settle);
    trace.push(await subject.evaluate((element, step) => {
      const style = getComputedStyle(element);
      const {width, height} = element.getBoundingClientRect();
      return {
        step,
        focus: document.activeElement.id || document.activeElement.tagName.toLowerCase(),
        focusVisible: element.hasAttribute('data-focus-visible'),
        hovered: element.hasAttribute('data-hovered'),
        pressed: element.hasAttribute('data-pressed'),
        disabled: element.disabled,
        width, height,
        transform: style.transform,
        inlineTransform: element.style.transform,
        background: style.backgroundColor,
        outline: {style: style.outlineStyle, width: style.outlineWidth,
          offset: style.outlineOffset, color: style.outlineColor},
        font: {family: style.fontFamily, weight: style.fontWeight, size: style.fontSize},
        transition: {properties: style.transitionProperty, duration: style.transitionDuration,
          easing: style.transitionTimingFunction},
        callbacks: window.referenceEvents.splice(0),
        input: window.referenceDomEvents.splice(0)
      };
    }, step));
    if (screenshot) await page.screenshot({path: output + `/button-${step}.png`});
  };

  const {x, y, width, height} = await subject.boundingBox();
  const center = [x + width / 2, y + height / 2];
  const exit = [x + width + 140, y + height + 40];
  await settled('idle', {screenshot: true});
  await page.mouse.move(...center);
  await settled('hover');
  await page.mouse.down();
  // The settle operation is deferred until after the animated samples.
  const press = await subject.evaluate(animationHelpers.pressFrames, pressTimesMs);
  await settled('mouse-down', {screenshot: true});
  await page.mouse.up();
  await settled('mouse-up-inside');

  await page.mouse.down();
  const interrupted = await subject.evaluate(animationHelpers.pressFrames, [50]);
  await settled('interrupt-down-at-50ms', {settle: false, screenshot: true});
  await page.mouse.up();
  const reversal = await subject.evaluate(animationHelpers.pressFrames, [0]);
  await settled('interrupt-up', {settle: false, screenshot: true});
  await settled('interrupt-settled');

  await page.mouse.down();
  await settled('drag-down');
  await page.mouse.move(...exit);
  await settled('drag-exit');
  await page.mouse.up();
  await settled('drag-up-outside');

  await page.keyboard.press('Shift+Tab');
  await settled('shift-tab-before');
  await page.keyboard.press('Tab');
  await settled('tab-focus', {screenshot: true});
  await page.keyboard.down('Space');
  await settled('space-down');
  await page.keyboard.down('Space');
  await settled('space-repeat');
  await page.keyboard.up('Space');
  await settled('space-up');
  await page.keyboard.down('Enter');
  await settled('enter-down');
  await page.keyboard.up('Enter');
  await settled('enter-up');
  await page.keyboard.press('Tab');
  await settled('tab-after');

  await page.mouse.move(...center);
  await page.mouse.down();
  await settled('disable-down');
  await page.evaluate(() => window.referenceDisableButton());
  await page.waitForFunction(() => document.getElementById('subject').disabled);
  await settled('disable-while-pressed');
  await page.mouse.up();
  await settled('disable-up');
  await cdp.detach();

  // Validate the physics separately from the fixture's event and pixel baseline.
  const perspective = Math.max(height, width / 3, 24);
  const pressedScale = perspective / (perspective + 2);
  const widths = press.frames.map(frame => frame.width);
  assert.equal(press.duration, 150);
  assert.equal(widths[0], width);
  assert(Math.abs(widths.at(-1) - width * pressedScale) < 0.001);
  assert(widths.slice(1).every((value, index) => value < widths[index]));
  assert(interrupted.frames[0].width < width && interrupted.frames[0].width > widths.at(-1));
  assert(Math.abs(interrupted.frames[0].width - reversal.frames[0].width) < 0.02);
  assert(reversal.duration > 0 && reversal.duration < press.duration);
  assert.equal(trace.find(state => state.step === 'interrupt-settled').transform, 'none');
  assert(trace.every(state => state.input.every(event => event.trusted)));
  assert.deepEqual(trace.find(state => state.step === 'space-repeat').input, [
    {type: 'keydown', target: 'subject', trusted: true, key: ' ', repeat: true}
  ]);

  const states = trace.map(({
    step, focus, focusVisible, hovered, pressed, disabled, callbacks, background, outline
  }) => ({step, focus, focusVisible, hovered, pressed, disabled, callbacks, background, outline}));
  const round = value => Number(value.toFixed(3));
  const frameSizes = frames => frames.map(({time, width, height}) => [time, round(width), round(height)]);
  return {
    fonts,
    baseline: {
      idleSize: [width, height],
      font: trace[0].font,
      transition: trace[0].transition,
      animation: {
        pressDurationMs: press.duration,
        pressFrames: frameSizes(press.frames),
        interruptedFrames: frameSizes(interrupted.frames),
        reversalDurationMs: round(reversal.duration),
        reversalFrames: frameSizes(reversal.frames)
      },
      states
    },
    trace,
    animation: {perspective, pressedScale, press, interrupted, reversal}
  };
}
