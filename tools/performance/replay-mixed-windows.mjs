import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const outputs = [144, 165];
const scene = {
  number_fields: 8, switches: 8, list_rows: 1_000_000,
  wheel_attempts: 400, wheel_interval_ms: 12, keyboard_attempts: 12,
  warmup_ms: 2000, idle_ms: 3000, active_ms: 5350,
};
const read = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8').replace(/^\uFEFF/, ''));

function increasing(rows, key, name) {
  assert.ok(rows.length && rows.every((row, index) =>
    Number.isSafeInteger(key(row)) && (index === 0 || key(row) > key(rows[index - 1]))), name);
}

function decode(rgb) {
  assert.ok(Array.isArray(rgb) && rgb.length === 3 &&
    rgb.every(value => Number.isInteger(value) && value >= 0 && value <= 255), 'invalid switch RGB');
  const digits = rgb.map(channel => Math.floor(channel / 16));
  assert.ok(rgb.every((channel, i) => Math.abs(channel - 12 - 16 * digits[i]) <= 2),
    'unreadable switch marker');
  return digits[0] + digits[1] * 16 + digits[2] * 256;
}

export function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = p => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return { n: sorted.length, p50: quantile(.50), p95: quantile(.95), p99: quantile(.99), max: sorted.at(-1) ?? null };
}

export function matchActionImage(images, control, expected, commit, next) {
  return images.find((image, i) => image.qpc >= commit && image.qpc < next
    && image[control] === expected && i > 0 && images[i - 1][control] !== expected);
}

function resources(data, minimumMs, ms) {
  const { start_qpc: start, end_qpc: end, process, system_start: begin, system_end: finish } = data?.Ok ?? {};
  assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && ms(end - start) >= minimumMs - 25,
    'missing or truncated process measurement');
  assert.equal(process.status, 'ok');
  assert.ok([begin.idle, begin.total, finish.idle, finish.total].every(Number.isSafeInteger));
  const available = finish.total - begin.total;
  const busy = available - (finish.idle - begin.idle);
  assert.ok(available > 0 && busy >= 0 && busy <= available);
  const app = process.end.cpu_100ns - process.start.cpu_100ns;
  assert.ok(Number.isSafeInteger(app) && app >= 0 && app <= available);
  assert.ok([process.start, process.end].every(row =>
    Number.isSafeInteger(row.working_set_bytes) && row.working_set_bytes > 0 &&
    Number.isSafeInteger(row.private_commit_bytes) && row.private_commit_bytes > 0));
  return {
    start, end, elapsed_ms: ms(end - start), process_cpu_percent_of_one_core: app / 100 / ms(end - start),
    host_busy_percent: 100 * busy / available,
    other_cpu_percent_of_host: 100 * Math.max(0, busy - app) / available,
    working_set_bytes: [process.start.working_set_bytes, process.end.working_set_bytes],
    private_commit_bytes: [process.start.private_commit_bytes, process.end.private_commit_bytes],
  };
}

export function verifyRun(app, driver, build, refresh, repeat) {
  assert.ok(outputs.includes(refresh));
  assert.equal(driver.refresh, refresh);
  assert.equal(driver.repeat, repeat);
  assert.equal(driver.exit_code, 0);
  assert.equal(driver.timeout, false);
  assert.equal(driver.previous_foreground_restored, true);
  assert.equal(driver.pointer_unchanged, true);
  for (const key of ['build_processes_before', 'build_processes_after']) {
    assert.ok(Array.isArray(driver[key]) && driver[key].every(({ Name, Count }) =>
      ['cargo', 'rustc', 'cl', 'link'].includes(Name) && Number.isInteger(Count) && Count > 0),
    'missing compiler-process census');
  }
  for (const field of ['archive_sha256', 'executable_sha256']) {
    assert.match(build[field], /^[0-9a-f]{64}$/);
    assert.equal(driver[field], build[field]);
  }
  assert.match(build.source_revision, /^[0-9a-f]{40}$/);
  assert.equal(build.executable, 'chrovelleaf-performance.exe');
  assert.ok(Date.parse(driver.ended_utc) > Date.parse(driver.started_utc));
  assert.equal(app.schema, 1);
  assert.equal(app.fixture, 'mixed-window');
  assert.equal(app.renderer, 'winit/software');
  assert.equal(app.requested_refresh_hz, refresh);
  assert.deepEqual(app.scene, scene);
  assert.deepEqual(app.positioned, app.ending, 'fixture moved or changed modes during sampling');
  assert.deepEqual(app.idle_geometry, app.positioned, 'fixture moved or changed modes during idle');
  const { positioned, startup } = app;
  assert.ok(startup && Number.isSafeInteger(positioned.hwnd) && startup.hwnd === positioned.hwnd
    && typeof startup.display === 'string');
  assert.deepEqual(positioned.client, [1000, 680]);
  assert.equal(positioned.dpi, 96);
  assert.equal(positioned.scale, 1);
  assert.match(positioned.display, /^\\\\\.\\DISPLAY\d+$/);
  const [width, height, win32] = positioned.win32_mode;
  assert.ok(Math.abs(win32 - refresh) <= 1);
  assert.ok(Number.isInteger(positioned.winit_millihertz)
    && Math.abs(positioned.winit_millihertz / 1000 - refresh) < 1);
  const desktop = app.desktop?.Ok;
  assert.ok(desktop, 'DXGI strip is missing');
  assert.deepEqual(desktop.mode.slice(0, 2), [width, height]);
  const [num, den] = desktop.mode.slice(2);
  assert.ok(Number.isInteger(num) && Number.isInteger(den) && den > 0 && Math.abs(num / den - refresh) < 1);
  assert.equal(desktop.hidden_or_moved_updates, 0);
  assert.equal(desktop.inactive_updates, 0);
  assert.equal(desktop.unreadable_updates, 0);
  assert.equal(desktop.desktop_updates, desktop.images.length + desktop.repeated_images);

  assert.ok(Number.isSafeInteger(app.qpc_frequency) && app.qpc_frequency > 0);
  const ms = delta => delta * 1000 / app.qpc_frequency;
  const idle = resources(app.idle, scene.idle_ms, ms);
  const active = resources(app.active, scene.active_ms, ms);
  assert.ok(active.start > idle.end);
  const inActive = t => t >= active.start && t <= active.end;
  const { posts, native_wheel_qpc: wheels, actions, commits, scroll, redraw, native_key_presses: keys } = app;
  assert.equal(posts.length, scene.wheel_attempts);
  assert.equal(wheels.length, posts.length);
  increasing(posts, row => row.dispatch, 'wheel post order');
  increasing(wheels, value => value, 'native wheel order');
  const wheelToWinit = posts.map((row, index) => {
    assert.equal(row.sequence, index + 1);
    assert.ok(row.accepted && inActive(row.dispatch) && row.returned >= row.dispatch);
    assert.ok(inActive(wheels[index]) && wheels[index] >= row.dispatch, 'native wheel precedes its post');
    return ms(wheels[index] - row.dispatch);
  });
  assert.ok(ms(posts.at(-1).dispatch - posts[0].dispatch) >= 4700, 'wheel workload is too short');
  increasing(scroll, row => row.qpc, 'scroll state order');
  assert.ok(scroll.length >= 100 && scroll.length < 4095, 'missing scroll movement or marker range exhausted');
  for (const [index, row] of scroll.entries()) {
    assert.equal(row.sequence, index + 1);
    assert.ok(inActive(row.qpc) && row.realized > 0 && row.realized <= 32);
    assert.ok(Number.isFinite(row.offset) && row.offset > (scroll[index - 1]?.offset ?? 0));
    assert.ok(Number.isInteger(row.first_realized) && row.first_realized >= 0);
  }
  assert.ok(app.active_model_reads > 0 && app.active_model_reads < scene.list_rows);
  assert.ok(app.final_state.scroll >= scroll.at(-1).offset && app.final_state.first_realized > 100);
  // The pinned winit adapter turns one wheel line into 60 logical pixels.
  assert.ok(Math.abs(app.final_state.scroll - posts.length * 60) <= 1, 'final scroll distance differs from the wheel sequence');
  assert.ok(Number.isInteger(app.idle_redraws) && app.idle_redraws >= 0);

  increasing(redraw, row => row.qpc, 'redraw order');
  assert.ok(redraw.every(row => inActive(row.qpc) && Number.isInteger(row.scroll)
    && row.scroll >= 0 && row.scroll <= scroll.length && (!row.scroll || row.qpc >= scroll[row.scroll - 1].qpc)));
  const images = desktop.images.map(row => ({
    qpc: row.qpc, scroll: row.phase, number: row.opacity_code, switch: decode(row.swatch),
  }));
  increasing(images, row => row.qpc, 'desktop images out of order');
  assert.deepEqual([images[0].scroll, images[0].number, images[0].switch], [0, 0, 0]);
  for (const [i, image] of images.entries()) {
    assert.ok(Number.isInteger(image.scroll) && image.scroll >= (images[i - 1]?.scroll ?? 0) && image.scroll <= scroll.length);
    assert.ok(Number.isInteger(image.number) && image.number >= 0 && image.number <= 6);
    assert.ok(image.switch === 0 || image.switch === 1);
    assert.ok(!image.scroll || image.qpc >= scroll[image.scroll - 1].qpc);
  }
  const scrollImages = images.filter((row, index) => row.scroll > (images[index - 1]?.scroll ?? 0));
  assert.ok(scrollImages.length > 50 && images.at(-1).scroll === scroll.at(-1).sequence, 'desktop scroll endpoints missing');

  assert.equal(actions.length, scene.keyboard_attempts);
  assert.equal(commits.length, actions.length);
  assert.equal(keys.length, 18);
  increasing(keys, row => row[0], 'native key order');
  increasing(actions, row => row.dispatch, 'action order');
  increasing(commits, row => row.qpc, 'commit order');
  const changes = actions.map((action, index) => {
    const number = index % 2 === 0;
    const control = number ? 'number' : 'switch';
    const expected = number ? index / 2 + 1 : Number(index % 4 === 1);
    const commit = commits[index];
    const next = actions[index + 1]?.dispatch ?? active.end;
    assert.equal(action.sequence, index + 1);
    assert.equal(action.control, control);
    assert.equal(action.expected, expected);
    assert.ok(action.foreground && action.focused && action.injected === (number ? 4 : 2));
    assert.ok(action.dispatch >= posts[0].dispatch && action.returned >= action.dispatch
      && action.returned < next && action.dispatch <= posts.at(-1).dispatch, 'keyboard outside active scrolling');
    assert.equal(commit.control, control);
    assert.equal(commit.value, expected);
    assert.equal(commit.draft, number ? String(expected) : null);
    assert.ok(commit.qpc >= action.dispatch && commit.qpc < next);
    const delivered = keys.filter(([qpc]) => qpc >= action.dispatch && qpc <= commit.qpc);
    assert.deepEqual(delivered.map(([, name]) => name), number ? [`Code(Digit${expected})`, 'Code(Enter)'] : ['Code(Space)']);
    const matched = matchActionImage(images, control, expected, commit.qpc, next);
    assert.ok(matched, `missing correctly matched desktop image for ${control} action ${index + 1}`);
    return {
      sequence: index + 1, control, dispatch: action.dispatch, entry: delivered.at(-1)[0], commit: commit.qpc,
      desktop: matched.qpc, to_winit_ms: ms(delivered.at(-1)[0] - action.dispatch),
      to_commit_ms: ms(commit.qpc - action.dispatch), to_desktop_ms: ms(matched.qpc - action.dispatch),
    };
  });
  assert.equal(images.filter((row, i) => i && row.number !== images[i - 1].number).length, 6);
  assert.equal(images.filter((row, i) => i && row.switch !== images[i - 1].switch).length, 6);
  assert.deepEqual([app.final_state.number, app.final_state.draft, app.final_state.switch], [6, '6', false]);

  const intervals = values => values.slice(1).map((qpc, i) => ms(qpc - values[i]));
  const redrawMarks = new Set(redraw.map(row => row.scroll).filter(Boolean));
  const desktopMarks = new Set(scrollImages.map(row => row.scroll));
  return {
    refresh, repeat, started_utc: driver.started_utc, ended_utc: driver.ended_utc, monitor: positioned.display,
    output: desktop.mode, winit_millihertz: positioned.winit_millihertz, dpi: positioned.dpi,
    startup_move: startup.display !== positioned.display,
    startup_scale_move: startup.dpi !== positioned.dpi || startup.scale !== positioned.scale,
    idle, active, observed_quiet: !driver.build_processes_before.length && !driver.build_processes_after.length
      && Math.max(idle.other_cpu_percent_of_host, active.other_cpu_percent_of_host) <= 20,
    build_processes: [driver.build_processes_before, driver.build_processes_after],
    idle_redraws: app.idle_redraws, model_reads: app.active_model_reads,
    scroll_distance: app.final_state.scroll, peak_realized: Math.max(...scroll.map(row => row.realized)),
    wheel_to_winit_ms: summary(wheelToWinit),
    redraw_interval_ms: summary(intervals(redraw.map(row => row.qpc))),
    desktop_mixed_interval_ms: summary(intervals(images.filter(row => inActive(row.qpc)).map(row => row.qpc))),
    desktop_scroll_interval_ms: summary(intervals(scrollImages.map(row => row.qpc))),
    scroll_change_count: scroll.length, seen_scroll_marks: scrollImages.length,
    scroll_versions_without_redraw_entry: scroll.length - redrawMarks.size,
    redraw_scroll_versions_without_desktop_image: [...redrawMarks].filter(mark => !desktopMarks.has(mark)).length,
    missing_scroll_marks: scroll.length - scrollImages.length,
    other_desktop_updates: {
      repeated: desktop.repeated_images, pointer_only: desktop.pointer_only_updates,
      accumulated_extra: desktop.extra_accumulated_updates,
    },
    changes,
  };
}

export function expectedRuns(repetitions) {
  assert.ok(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 6, 'expected 1 to 6 repetitions');
  return outputs.flatMap(refresh => Array.from({ length: repetitions }, (_, index) => `${refresh}-${index + 1}`));
}

export function replay(root, repetitions) {
  const found = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  assert.deepEqual(found, expectedRuns(repetitions).sort(), 'incomplete or unexpected trial set');
  const build = read(root, 'build.json');
  const runs = found.map(name => {
    const [refresh, repeat] = name.split('-').map(Number);
    const directory = join(root, name);
    try { return verifyRun(read(directory, 'app.json'), read(directory, 'driver.json'), build, refresh, repeat); }
    catch (error) { throw new Error(`${name}: ${error.message}`, { cause: error }); }
  });
  const ordered = [...runs].sort((a, b) => Date.parse(a.started_utc) - Date.parse(b.started_utc));
  const planned = Array.from({ length: repetitions }, (_, i) => {
    const rates = i % 2 === 0 ? [165, 144] : [144, 165];
    return rates.map(refresh => `${refresh}-${i + 1}`);
  }).flat();
  assert.deepEqual(ordered.map(run => `${run.refresh}-${run.repeat}`), planned, 'trial order differs from the mixed plan');
  assert.ok(ordered.every((run, i) => !i || Date.parse(run.started_utc) >= Date.parse(ordered[i - 1].ended_utc)),
    'foreground trials overlapped');
  assert.ok(['monitor', 'output'].every(key => new Set(runs.filter(run => run.refresh === 144)
    .map(run => JSON.stringify(run[key]))).size === 1 && new Set(runs.filter(run => run.refresh === 165)
    .map(run => JSON.stringify(run[key]))).size === 1), 'display identity changed within an arm');
  assert.notEqual(runs[0].monitor, runs.at(-1).monitor);
  return {
    build, runs, profiles: Object.fromEntries(outputs.map(refresh => {
      const group = runs.filter(run => run.refresh === refresh);
      const actionSummary = (control, key) => summary(group.flatMap(run =>
        run.changes.filter(row => row.control === control).map(row => row[key])));
      return [refresh, Object.fromEntries(['number', 'switch'].map(control => [
        control, Object.fromEntries(['to_winit_ms', 'to_commit_ms', 'to_desktop_ms']
          .map(key => [key, actionSummary(control, key)])),
      ]))];
    })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [directory, count = '3', ...extra] = process.argv.slice(2);
  assert.ok(directory && !extra.length, 'usage: replay-mixed-windows.mjs RESULTS_DIRECTORY [REPETITIONS=3]');
  console.log(JSON.stringify(replay(directory, Number(count)), null, 2));
}
