import assert from 'node:assert/strict';
import test from 'node:test';
import { replayPopoverTrials } from './replay-popover-windows.mjs';

const names = ['open', 'open-child', 'dismiss', 'exit-background', 'open-again', 'dismiss-for-reentry',
  'reenter', 'reentered-child', 'settle-close'];
const counters = [[1, 0, 0, 0], [1, 0, 1, 0], [1, 1, 1, 0], [1, 1, 1, 1], [2, 1, 1, 1],
  [2, 2, 1, 1], [3, 2, 1, 1], [3, 2, 2, 1], [3, 3, 2, 1]];
const full = 4095;
const red = [239, 48, 32];
const green = [22, 236, 85];
const fullMotion = [[0], [0, 1200, 2400, full], [full], [full, 3400, 2900], [2600, 1500, 0],
  [0, 1200, 2400, full], [full, 3800, 3000], [3100, 3800, full], [full], [full, 2500, 1500, 0]];
const snap = [[0], [full], [full], [0], [0], [full], [0], [full], [full], [0]];

function makeTrial(runtime, reduced, id) {
  const base = 100_000 * id;
  const actions = names.map((name, index) => {
    const phase = index + 1;
    const open = [1, 2, 5, 7, 8].includes(phase);
    const before = [0, full, full, reduced ? 0 : 3200, 0, full, reduced ? 0 : 3200, full, full][index];
    const dispatch = base + 10_000 * phase;
    return { name, phase, open, pointer_interactive: open, foreground: true, foreground_pid: 9,
      interactive: open || (phase === 4 && runtime === 'extended' && !reduced), verified: true,
      counters: counters[index], escaped: counters[index][1], opacity_before: before, opacity_after: before,
      dispatch_qpc: dispatch, verified_qpc: dispatch + 10 };
  });
  const motion = reduced ? snap : fullMotion;
  const redraws = motion.flatMap((codes, phase) => codes.map((opacity_code, i) =>
    ({ phase, opacity_code, qpc: base + 10_000 * phase + 100 + i * 100 })));
  const images = redraws.map((frame) => ({ ...frame, qpc: frame.qpc + 10, accumulated_frames: 1,
    swatch: frame.phase <= 3 || (frame.phase === 4 && runtime === 'stock') ? red : green }));
  const matchingIntervals = reduced ? 0 : motion.reduce((sum, codes) => sum + codes.length - 1, 0);
  const interval = reduced ? null : 0.1;
  const intervalSummary = { count: matchingIntervals, min: interval, p50: interval,
    p95: interval, p99: interval, max: interval };
  const resource = { working_set_bytes: 100, private_commit_bytes: 200 };
  return {
    report: {
      runtime, reduced_motion: reduced, actions, redraws, qpc_hz: 1_000_000,
      backend: 'winit-software', input: 'directed Slint WindowEvent', capture_error: null,
      geometry: { client_px: [640, 440], dpi: 96, hwnd: 7, pid: 9, scale: 1, protocol: 'Win32',
        win32_active_mode: [2560, 1440, 165], winit_nominal_millihertz: 165000 },
      idle: { status: 'ok', start: resource, end: resource, cpu_seconds: 0 }, idle_redraws: 0,
      desktop: { images, mode: [2560, 1440, 164999, 1000], desktop_updates: images.length,
        repeated_images: 0, extra_accumulated_updates: 0, inactive_updates: 0, hidden_or_moved_updates: 0,
        unreadable_updates: 0 },
      verification: { accepted: true, errors: [], client_distinct_codes: redraws.length,
        desktop_distinct_codes: images.length, client_repeated_codes: 0, unmatched_client_codes: [],
        unmatched_desktop_codes: [], client_motion_interval_ms: intervalSummary, desktop_motion_interval_ms: intervalSummary,
        matched_actions: actions.map(({ name, phase }) => ({ name, phase, state_ms: 0.01, image_ms: 0.11 })) },
    },
    host: { fixture_window: 7, found_fixture_window: true, exit_code: 0, timed_out: false,
      started_utc: new Date(Date.UTC(2026, 0, 1, 0, 0, id)).toISOString(),
      elapsed_seconds: 7, competitor_cpu_seconds: 8 },
  };
}

function selection() {
  const files = new Map();
  let id = 0;
  for (const runtime of ['stock', 'extended']) {
    for (const profile of ['nominal', 'reduced']) {
      for (const trial of [1, 2, 3]) {
        const { report, host } = makeTrial(runtime, profile === 'reduced', ++id);
        files.set(`${runtime}-${profile}-${trial}.json`, report);
        files.set(`${runtime}-${profile}-${trial}.host.json`, host);
      }
    }
  }
  return files;
}

function replay(files, fileNames = [...files.keys()]) {
  return replayPopoverTrials(fileNames, (name) => JSON.stringify(files.get(name)));
}

test('replays all twelve trials and retains independent display endpoints', () => {
  const result = replay(selection());
  assert.equal(result.accepted_trials, 12);
  assert.equal(result.matched_actions, 108);
  assert.equal(result.profiles['stock-reduced'].desktop_motion_interval_ms.count, 0);
  assert.ok(result.profiles['extended-nominal'].desktop_motion_interval_ms.count > 0);
  assert.equal(result.display.win32_active_mode[2], 165);
  assert.deepEqual(result.display.dxgi_mode.slice(2), [164999, 1000]);
});

test('rejects missing reports or host receipts', () => {
  for (const file of ['stock-nominal-2.json', 'extended-reduced-3.host.json']) {
    const files = selection();
    files.delete(file);
    assert.throws(() => replay(files), /missing trial file/);
  }
});

test('rejects extra and duplicate file identities', () => {
  const files = selection();
  assert.throws(() => replay(files, [...files.keys(), 'stock-nominal-4.json']), /unexpected trial file/);
  assert.throws(() => replay(files, [...files.keys(), 'stock-nominal-1.json']), /duplicate trial file/);
});

test('rejects a copied capture under another valid filename', () => {
  const files = selection();
  files.set('stock-nominal-2.json', files.get('stock-nominal-1.json'));
  assert.throws(() => replay(files), /duplicate captured trial identity/);
});

test('rejects a rejected pilot or the wrong runtime in the selected set', () => {
  const files = selection();
  const report = files.get('stock-nominal-1.json');
  report.verification.accepted = false;
  assert.throws(() => replay(files), /trial was not accepted/);
  report.verification.accepted = true;
  report.runtime = 'extended';
  assert.throws(() => replay(files), /unexpected runtime identity/);
});

test('rejects an accepted report missing a desktop phase or with forged match timing', () => {
  const files = selection();
  const report = files.get('extended-nominal-2.json');
  const images = report.desktop.images;
  report.desktop.images = images.filter((image) => image.phase !== 4);
  assert.throws(() => replay(files), /missing desktop phase/);
  report.desktop.images = images;
  report.verification.matched_actions[0].image_ms += 1;
  assert.throws(() => replay(files), /reported matches disagree with raw timestamps/);
});
