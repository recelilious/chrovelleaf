import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const full = 4095;
const profiles = ['stock-nominal', 'stock-reduced', 'extended-nominal', 'extended-reduced'];
const trials = [1, 2, 3];
const steps = [
  ['open', true, [1, 0, 0, 0]],
  ['open-child', true, [1, 0, 1, 0]],
  ['dismiss', false, [1, 1, 1, 0]],
  ['exit-background', false, [1, 1, 1, 1]],
  ['open-again', true, [2, 1, 1, 1]],
  ['dismiss-for-reentry', false, [2, 2, 1, 1]],
  ['reenter', true, [3, 2, 1, 1]],
  ['reentered-child', true, [3, 2, 2, 1]],
  ['settle-close', false, [3, 3, 2, 1]],
];
const settledPhases = [
  [1, [1], full], [3, [3, 4], 0], [5, [5], full], [7, [7], full], [9, [9], 0],
];
const partial = (code) => code > 0 && code < full;
const codeValid = (code) => Number.isInteger(code) && code >= 0 && code <= full;
const nonnegative = (value) => Number.isFinite(value) && value >= 0;
const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const ms = (start, end, frequency) => (end - start) * 1000 / frequency;

function summary(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  const rank = (p) => sorted[Math.ceil(p * sorted.length) - 1] ?? null;
  return { count: sorted.length, min: sorted[0] ?? null, p50: rank(0.5), p95: rank(0.95),
    p99: rank(0.99), max: sorted.at(-1) ?? null };
}

function motion(frames, frequency) {
  return frames.slice(1).flatMap((next, index) => {
    const previous = frames[index];
    if (next.phase !== previous.phase || next.opacity_code === previous.opacity_code ||
        !(partial(next.opacity_code) || partial(previous.opacity_code))) return [];
    return [ms(previous.qpc, next.qpc, frequency)];
  });
}

function validateFrames(frames, name) {
  assert.ok(Array.isArray(frames) && frames.length > 0, `missing ${name} frames`);
  const byPhase = Array.from({ length: steps.length + 1 }, () => []);
  for (const [index, frame] of frames.entries()) {
    assert.ok(Number.isInteger(frame.phase) && byPhase[frame.phase] && codeValid(frame.opacity_code) &&
      positiveInt(frame.qpc), `invalid ${name} frame`);
    if (index) {
      const previous = frames[index - 1];
      assert.ok(frame.phase >= previous.phase && frame.qpc > previous.qpc, `out-of-order ${name} frame`);
    }
    byPhase[frame.phase].push(frame);
  }
  assert.ok(byPhase.every((phase) => phase.length > 0), `missing ${name} phase`);
  assert.equal(frames[0].opacity_code, 0, `invalid ${name} baseline`);
  return byPhase;
}

function validateDesktop(byPhase, runtime, reduced) {
  for (const [phase, , end] of settledPhases) {
    const finalPhase = phase === 3 ? 4 : phase;
    assert.equal(byPhase[finalPhase].at(-1).opacity_code, end, `missing settled desktop endpoint after phase ${phase}`);
  }
  const hasSwatch = (frames, green, validCode) => frames.some(({ swatch: [r, g], opacity_code }) =>
    validCode(opacity_code) && (green ? g - r : r - g) > 16);
  assert.ok(hasSwatch(byPhase[2], false, (code) => code === full) &&
    hasSwatch(byPhase[8], true, (code) => code === full), 'missing open or reopened desktop swatch');
  if (reduced) {
    assert.ok(byPhase.flat().every(({ opacity_code }) => !partial(opacity_code)), 'intermediate reduced-motion desktop image');
    return;
  }
  for (const [frames, direction] of [[byPhase[1], 1], [[...byPhase[3], ...byPhase[4]], -1],
    [byPhase[5], 1], [byPhase[6], -1], [byPhase[7], 1], [byPhase[9], -1]]) {
    const opacity = frames.map((frame) => frame.opacity_code).filter(partial);
    assert.ok(opacity.length > 1 && (opacity.at(-1) - opacity[0]) * direction > 0,
      'nominal transition lacks multiple changing desktop samples');
  }
  assert.ok(hasSwatch(byPhase[4], runtime === 'extended', (code) => code >= Math.floor(full / 3) && code < full),
    'missing expected live or retained swatch during exit');
}

function verifyTrial(report, host, profile) {
  const [runtime, motionProfile] = profile.split('-');
  const reduced = motionProfile === 'reduced';
  assert.equal(report.runtime, runtime, 'unexpected runtime identity');
  assert.equal(report.reduced_motion, reduced, 'unexpected motion profile identity');
  const { actions, redraws, desktop, geometry, idle, qpc_hz: frequency, verification } = report;
  assert.ok(verification?.accepted === true && report.capture_error === null, 'trial was not accepted');
  assert.deepEqual(verification.errors, []);
  assert.ok(host.exit_code === 0 && host.timed_out === false && host.found_fixture_window === true &&
    positiveInt(geometry.hwnd) && geometry.hwnd === host.fixture_window && positiveInt(geometry.pid) &&
    Number.isFinite(Date.parse(host.started_utc)) && host.elapsed_seconds > 0 &&
    Number.isFinite(host.elapsed_seconds) && nonnegative(host.competitor_cpu_seconds), 'invalid host receipt');
  assert.equal(report.backend, 'winit-software');
  assert.equal(report.input, 'directed Slint WindowEvent');
  assert.equal(geometry.protocol, 'Win32');
  assert.deepEqual(geometry.client_px, [640 * geometry.scale, 440 * geometry.scale].map(Math.round));
  assert.ok(positiveInt(frequency) && positiveInt(geometry.dpi) && nonnegative(report.idle_redraws) &&
    geometry.win32_active_mode.length === 3 && geometry.win32_active_mode.every(positiveInt) &&
    desktop.mode.length === 4 && desktop.mode.every(positiveInt), 'invalid timing, idle or display metadata');
  assert.deepEqual(desktop.mode.slice(0, 2), geometry.win32_active_mode.slice(0, 2), 'display dimensions disagree');
  assert.ok(idle.status === 'ok' && nonnegative(idle.cpu_seconds) &&
    [idle.start, idle.end].every((snapshot) => ['working_set_bytes', 'private_commit_bytes'].every(
      (field) => nonnegative(snapshot[field]))), 'invalid process resource snapshot');

  assert.equal(actions.length, steps.length, 'incomplete action sequence');
  for (const [index, action] of actions.entries()) {
    const [name, open, counters] = steps[index];
    const phase = index + 1;
    assert.equal(action.phase, phase, 'unexpected action phase');
    assert.equal(action.name, name, 'unexpected action name');
    assert.deepEqual(action.counters, counters, `incorrect callback counters for phase ${phase}`);
    assert.ok(action.foreground === true && action.verified === true && action.foreground_pid === geometry.pid &&
      action.open === open && action.pointer_interactive === open && action.escaped === counters[1] &&
      positiveInt(action.dispatch_qpc) && positiveInt(action.verified_qpc) && action.verified_qpc >= action.dispatch_qpc &&
      (!index || action.dispatch_qpc > actions[index - 1].verified_qpc), `invalid action state or QPC order at phase ${phase}`);
    const { opacity_before: before, opacity_after: after } = action;
    assert.ok(codeValid(before) && codeValid(after), `invalid action opacity at phase ${phase}`);
    if (phase === 4 || phase === 7) {
      assert.ok(reduced ? before === 0 : partial(before), `missing exit state before phase ${phase}`);
    } else {
      assert.equal(before, phase === 1 || phase === 5 ? 0 : full, `action began before settling at phase ${phase}`);
    }
    if (phase === 4) assert.equal(action.interactive, runtime === 'extended' && !reduced, 'wrong exit interaction boundary');
  }

  validateFrames(redraws, 'client');
  const byPhase = validateFrames(desktop.images, 'desktop');
  for (const image of desktop.images) {
    assert.ok(positiveInt(image.accumulated_frames) && image.swatch.length === 3 && image.swatch.every(
      (channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255), 'invalid desktop swatch or accumulation');
  }
  validateDesktop(byPhase, runtime, reduced);
  for (const field of ['hidden_or_moved_updates', 'inactive_updates', 'unreadable_updates']) {
    assert.equal(desktop[field], 0, `nonzero ${field} in accepted trial`);
  }
  assert.ok(nonnegative(desktop.repeated_images) && nonnegative(desktop.extra_accumulated_updates),
    'invalid desktop coverage counters');
  assert.equal(desktop.desktop_updates, desktop.images.length + desktop.repeated_images, 'desktop coverage does not add up');

  const codeKey = ({ phase, opacity_code }) => phase * (full + 1) + opacity_code;
  const firstDraw = new Map();
  for (const frame of redraws) {
    const key = codeKey(frame);
    if (!firstDraw.has(key)) firstDraw.set(key, frame.qpc);
  }
  const desktopCodes = new Set(desktop.images.map(codeKey));
  const difference = (keys, other) => [...keys].filter((key) => !other.has(key)).sort((a, b) => a - b)
    .map((key) => [Math.floor(key / (full + 1)), key % (full + 1)]);
  assert.deepEqual(verification.unmatched_client_codes, difference(firstDraw.keys(), desktopCodes), 'wrong unmatched client codes');
  assert.deepEqual(verification.unmatched_desktop_codes, difference(desktopCodes, firstDraw), 'wrong unmatched desktop codes');
  assert.equal(verification.client_distinct_codes, firstDraw.size);
  assert.equal(verification.client_repeated_codes, redraws.length - firstDraw.size);
  assert.equal(verification.desktop_distinct_codes, desktopCodes.size);

  const matches = actions.map((action) => {
    const image = byPhase[action.phase].find((frame) => frame.qpc >= action.verified_qpc && firstDraw.get(codeKey(frame)) <= frame.qpc);
    assert.ok(image, `no chronological image match for phase ${action.phase}`);
    return { name: action.name, phase: action.phase, state_ms: ms(action.dispatch_qpc, action.verified_qpc, frequency),
      image_ms: ms(action.dispatch_qpc, image.qpc, frequency) };
  });
  assert.deepEqual(verification.matched_actions, matches, 'reported matches disagree with raw timestamps');
  const clientMotion = motion(redraws, frequency);
  const desktopMotion = motion(desktop.images, frequency);
  assert.deepEqual(verification.client_motion_interval_ms, summary(clientMotion));
  assert.deepEqual(verification.desktop_motion_interval_ms, summary(desktopMotion));
  const settling = settledPhases.map(([phase, eligible, end]) => {
    const action = actions[phase - 1];
    const image = eligible.flatMap((id) => byPhase[id]).find((frame) => frame.opacity_code === end && frame.qpc >= action.verified_qpc);
    assert.ok(image, `no chronological settled image for phase ${phase}`);
    return ms(action.dispatch_qpc, image.qpc, frequency);
  });
  return { report, host, matches, settling, clientMotion, desktopMotion };
}

export function replayPopoverTrials(fileNames, readFile) {
  const identities = profiles.flatMap((profile) => trials.map((trial) => ({ profile, stem: `${profile}-${trial}` })));
  const required = identities.flatMap(({ stem }) => [`${stem}.json`, `${stem}.host.json`]);
  const expected = new Set([...required, ...identities.map(({ stem }) => `${stem}.stderr`)]);
  const present = new Set();
  for (const name of fileNames) {
    assert.ok(expected.has(name), `unexpected trial file ${name}`);
    assert.ok(!present.has(name), `duplicate trial file ${name}`);
    present.add(name);
  }
  for (const name of required) assert.ok(present.has(name), `missing trial file ${name}`);

  const seenClocks = new Set();
  const seenStarts = new Set();
  const results = new Map(profiles.map((profile) => [profile, []]));
  let display;
  let frequency;
  for (const { profile, stem } of identities) {
    try {
      const parse = (name) => JSON.parse(readFile(name).replace(/^\uFEFF/, ''));
      const report = parse(`${stem}.json`);
      const host = parse(`${stem}.host.json`);
      const result = verifyTrial(report, host, profile);
      const clock = `${report.qpc_hz}:${report.actions[0].dispatch_qpc}`;
      const start = Date.parse(host.started_utc);
      assert.ok(!seenClocks.has(clock) && !seenStarts.has(start), 'duplicate captured trial identity');
      seenClocks.add(clock);
      seenStarts.add(start);
      const { client_px, dpi, win32_active_mode, winit_nominal_millihertz } = report.geometry;
      const mode = { client_px, dpi, win32_active_mode, winit_nominal_millihertz, dxgi_mode: report.desktop.mode };
      display ??= mode;
      assert.deepEqual(mode, display, 'measured display changed within the selected trials');
      frequency ??= report.qpc_hz;
      assert.equal(report.qpc_hz, frequency, 'QPC frequency changed within the selected trials');
      results.get(profile).push(result);
    } catch (error) {
      throw new Error(`${stem}: ${error.message}`, { cause: error });
    }
  }

  const total = (values, get) => values.reduce((sum, value) => sum + get(value), 0);
  const range = (values) => [Math.min(...values), Math.max(...values)];
  return { display, qpc_hz: frequency, accepted_trials: identities.length, matched_actions: identities.length * steps.length,
    profiles: Object.fromEntries([...results].map(([profile, runs]) => [profile, {
      trials: runs.length,
      client_motion_interval_ms: summary(runs.flatMap((run) => run.clientMotion)),
      desktop_motion_interval_ms: summary(runs.flatMap((run) => run.desktopMotion)),
      client_distinct_codes: total(runs, ({ report }) => report.verification.client_distinct_codes),
      client_repeated_codes: total(runs, ({ report }) => report.verification.client_repeated_codes),
      unmatched_client_codes: total(runs, ({ report }) => report.verification.unmatched_client_codes.length),
      desktop_distinct_codes: total(runs, ({ report }) => report.verification.desktop_distinct_codes),
      unmatched_desktop_codes: total(runs, ({ report }) => report.verification.unmatched_desktop_codes.length),
      repeated_desktop_observations: total(runs, ({ report }) => report.desktop.repeated_images),
      extra_accumulated_updates: total(runs, ({ report }) => report.desktop.extra_accumulated_updates),
      reentry_opacity_before: range(runs.map(({ report }) => report.actions[6].opacity_before / full)),
      competing_cpu_equivalents: range(runs.map(({ host }) => host.competitor_cpu_seconds / host.elapsed_seconds)),
      idle: runs.map(({ report }) => ({ redraws: report.idle_redraws, ...report.idle })),
      actions: steps.map(([name], i) => ({ name,
        dispatch_to_state_ms: summary(runs.map(({ matches }) => matches[i].state_ms)),
        dispatch_to_desktop_image_ms: summary(runs.map(({ matches }) => matches[i].image_ms)),
      })),
      settled: settledPhases.map(([phase], i) => ({ phase, name: steps[phase - 1][0],
        dispatch_to_settled_desktop_image_ms: summary(runs.map(({ settling }) => settling[i])),
      })),
    }])) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [directory, ...extra] = process.argv.slice(2);
    if (!directory || extra.length) throw new Error('Usage: node replay-popover-windows.mjs TRIAL_DIRECTORY');
    const replay = replayPopoverTrials(readdirSync(directory), (name) => readFileSync(join(directory, name), 'utf8'));
    console.log(JSON.stringify(replay, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
