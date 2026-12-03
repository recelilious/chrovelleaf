import assert from 'node:assert/strict';

export function switchSchedule(reducedExitWait = 70) {
  const steps = [];
  const cases = [];
  for (const rtl of [false, true]) {
    for (const checked of [false, true]) {
      for (const kind of ['fast', 'slow', 'reduced', 'commit']) {
        const span = kind === 'fast' ? 50 : kind === 'slow' ? 100 : 75;
        const caseSteps = [[90, 'reset'], [180, 'enter'], [50, 'down']];
        if (kind === 'commit') {
          caseSteps.push([span, 'up-inside']);
        } else if (kind === 'reduced') {
          // Leave enough time for the projected desktop to show the marker.
          caseSteps.push([span, 'reduce'], [55, 'exit'], [reducedExitWait, 'up-outside']);
        } else {
          caseSteps.push([span, 'exit'], [kind === 'fast' ? 90 : 85, 'enter'],
            [185, 'exit'], [190, 'up-outside']);
        }
        caseSteps.push([230, 'observe'], [30, 'exit']);
        const first = steps.length + 1;
        steps.push(...caseSteps.map(([wait, action]) => ({wait, action, rtl, checked})));
        cases.push({rtl, checked, kind, first, last: steps.length});
      }
    }
  }
  return {steps, cases};
}

export function validateSwitchSchedule({steps, cases}) {
  const expected = switchSchedule();
  assert(Array.isArray(cases) && cases.length === expected.cases.length,
    'The live Switch schedule must contain exactly 16 profiles');
  assert(Array.isArray(steps) && steps.length === expected.steps.length,
    `The live Switch schedule must contain exactly ${expected.steps.length} steps`);
  for (const [index, profile] of expected.cases.entries()) {
    assert.deepEqual(cases[index], profile, `Unexpected Switch profile or step range at case ${index + 1}`);
  }

  // The earlier Windows capture used a 15 ms reduced-motion drag exit.
  // A capture must use the same schedule variant for all four reduced cases.
  const firstReducedRelease = expected.steps.findIndex(({action, wait}) => action === 'up-outside' && wait === 70);
  const expectedSteps = steps[firstReducedRelease]?.wait === 15 ? switchSchedule(15).steps : expected.steps;
  for (const [index, expectedStep] of expectedSteps.entries()) {
    assert.deepEqual(steps[index], expectedStep, `Unexpected Switch phase or timing at step ${index + 1}`);
  }
}

export function switchScheduleTsv(steps) {
  return 'wait_ms\taction\trtl\tchecked\n' +
    steps.map(({wait, action, rtl, checked}) => [wait, action, rtl, checked].join('\t')).join('\n') + '\n';
}
