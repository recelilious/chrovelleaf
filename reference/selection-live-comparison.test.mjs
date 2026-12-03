import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {switchSchedule, switchScheduleTsv, validateSwitchSchedule} from './selection-live-schedule.mjs';

const comparator = fileURLToPath(new URL('./selection-live-comparison.mjs', import.meta.url));

function rejectCapture(t, schedule, expected, nativeSchedule) {
  const directory = mkdtempSync(join(tmpdir(), 'switch-comparison-'));
  const manifest = join(directory, 'schedule.json');
  const native = join(directory, 'native');
  const replay = join(native, 'schedule.tsv');
  writeFileSync(manifest, JSON.stringify(schedule));
  if (nativeSchedule !== undefined) {
    mkdirSync(native);
    writeFileSync(replay, nativeSchedule);
  }
  t.after(() => {
    if (nativeSchedule !== undefined) {
      unlinkSync(replay);
      rmdirSync(native);
    }
    unlinkSync(manifest);
    rmdirSync(directory);
  });
  const result = spawnSync(process.execPath, [comparator, directory, '--verify'], {encoding: 'utf8'});
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, expected);
  assert.doesNotMatch(result.stdout, /Compared/);
}

test('accepts the original Windows and current projected display schedules', () => {
  for (const wait of [15, 70]) {
    validateSwitchSchedule(switchSchedule(wait));
  }
});

test('rejects empty and partial profile matrices before looking for image data', t => {
  const schedule = switchSchedule();
  for (const count of [0, 15]) {
    rejectCapture(t, {...schedule, cases: schedule.cases.slice(0, count)}, /exactly 16 profiles/);
  }
});

test('rejects a duplicate profile that retains the expected case count and step ranges', t => {
  const schedule = switchSchedule();
  schedule.cases[1].kind = schedule.cases[0].kind;
  rejectCapture(t, schedule, /Unexpected Switch profile or step range at case 2/);
});

test('rejects missing steps and overlapping case ranges', t => {
  const short = switchSchedule();
  short.steps.pop();
  rejectCapture(t, short, /exactly 128 steps/);

  const overlap = switchSchedule();
  overlap.cases[1].first = overlap.cases[0].last;
  rejectCapture(t, overlap, /Unexpected Switch profile or step range at case 2/);
});

test('rejects an unexpected phase or profile identity on a scheduled step', t => {
  const wrongAction = switchSchedule();
  wrongAction.steps[2].action = 'enter';
  rejectCapture(t, wrongAction, /Unexpected Switch phase or timing at step 3/);

  const wrongDirection = switchSchedule();
  wrongDirection.steps[2].rtl = true;
  rejectCapture(t, wrongDirection, /Unexpected Switch phase or timing at step 3/);
});

test('rejects a mixture of the two reduced-motion schedules', t => {
  const schedule = switchSchedule();
  schedule.steps.find(step => step.action === 'up-outside' && step.wait === 70).wait = 15;
  rejectCapture(t, schedule, /Unexpected Switch phase or timing at step/);
});

test('rejects a native replay schedule that disagrees with the validated manifest', t => {
  const schedule = switchSchedule();
  rejectCapture(t, schedule, /The native replay schedule does not match schedule.json/,
    switchScheduleTsv(switchSchedule(15).steps));
});
