import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { summary } from '../replay-mixed-windows.mjs';

const arms = ['chrovelleaf-overlay', 'chrovelleaf-queue-off', 'chrovelleaf-queue-trace', 'spectrum-rune'];
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const stages = new Set(['header', 'dropped', 'sample_error', 'sample', 'post_return', 'win_post_begin',
  'win_post_return', 'wake', 'message_wait', 'after_callback_timers', 'draw', 'acquire', 'canvas', 'submit', 'present_call']);

function traceRows(text) {
  const [header, ...lines] = text.trimEnd().split(/\r?\n/);
  assert.equal(header, 'stage\ttick\ttid\tfrom\tto\tfirst_cycle\tlast_cycle\tdetail\textra');
  return lines.map(line => {
    const [stage, ...values] = line.split('\t');
    const [tick, tid, from, to, beginCycles, endCycles, detail, extra] = values.map(Number);
    assert.ok(stages.has(stage) && values.length === 8 && values.every(value => /^-?\d+$/.test(value))
      && values.map(Number).every(Number.isSafeInteger) && tick >= 0 && tid > 0
      && from > 0 && to >= from && beginCycles >= 0 && endCycles >= 0, 'malformed trace row');
    return { stage, tick, tid, from, to, beginCycles, endCycles, detail, extra };
  });
}

function overlap(rows, start, end) {
  const segments = rows.map(row => [Math.max(start, row.from), Math.min(end, row.to)])
    .filter(([a, b]) => a < b).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let last = start;
  for (const [a, b] of segments) {
    total += Math.max(0, b - Math.max(a, last));
    last = Math.max(last, b);
  }
  return total;
}

export function traceRun(text, app, capture, pid) {
  const rows = traceRows(text);
  const stage = name => rows.filter(row => row.stage === name);
  const [header] = stage('header');
  const [dropped] = stage('dropped');
  assert.equal(stage('header').length, 1);
  assert.equal(stage('dropped').length, 1);
  assert.equal(dropped.detail, 0);
  assert.equal(stage('sample_error').length, 0);
  const hz = app.qpc_frequency;
  assert.equal(capture.qpc_frequency, hz);
  assert.equal(capture.pid, pid);
  assert.equal(header.detail, pid);
  assert.equal(header.extra, hz);
  const ui = header.tid;
  const producer = stage('win_post_begin')[0]?.tid;
  assert.ok(producer && producer !== ui);
  const ms = ticks => ticks * 1000 / hz;
  const appTimes = new Set(app.updates.map(update => update.tick));

  const oncePerTick = (name, tid) => {
    const matches = stage(name);
    assert.equal(matches.length, app.updates.length, name + ' loss or duplication');
    const records = new Map(matches.map(row => [row.tick, row]));
    assert.equal(records.size, app.updates.length, name + ' duplicate tick');
    assert.ok(matches.every(row => row.tid === tid && appTimes.has(row.tick)), name + ' wrong thread or tick');
    assert.ok(app.updates.every((row, index) => !index ||
      records.get(row.tick).from > records.get(app.updates[index - 1].tick).from), name + ' order mismatched');
    return records;
  };
  const winBegin = oncePerTick('win_post_begin', producer);
  const winReturn = oncePerTick('win_post_return', producer);
  const postReturn = oncePerTick('post_return', producer);
  const wake = oncePerTick('wake', ui);
  const active = rows.filter(row => row.to >= app.measurement_started_qpc && row.from <= app.measurement_ended_qpc);
  const timeline = Object.fromEntries(['message_wait', 'draw', 'after_callback_timers', 'acquire',
    'canvas', 'submit', 'present_call'].map(name => [name, active.filter(row => row.stage === name)]));
  for (const [name, spans] of Object.entries(timeline)) {
    assert.ok(spans.length && spans.every(row => row.tid === ui && row.tick <= app.updates.length), name + ' missing or on wrong thread');
    spans.sort((a, b) => a.from - b.from);
  }
  const firstImage = new Map();
  for (const image of capture.observations) {
    if (image.tick > 0 && !firstImage.has(image.tick)) firstImage.set(image.tick, image.desktop_qpc);
  }
  const samples = stage('sample').sort((a, b) => a.from - b.from);
  assert.ok(samples.length > 0 && samples.every(row => row.tid === ui && appTimes.has(row.tick)));
  const updates = app.updates.map(write => {
    const { tick, post_begin_qpc: start, callback_entry_qpc: callback, update_finished_qpc: done } = write;
    const sent = winBegin.get(tick);
    const returned = winReturn.get(tick);
    const delivered = wake.get(tick);
    const callEnded = postReturn.get(tick);
    assert.ok(start <= sent.from && sent.from <= returned.from && returned.from <= callEnded.from
      && sent.from <= delivered.from && delivered.from <= callback && callback <= done && returned.detail > 0,
    'Win32 post, wake or callback chronology mismatched at tick ' + tick);
    const present = timeline.present_call.find(row => row.tick === tick && row.from >= done);
    const image = firstImage.get(tick);
    assert.ok(image == null || image >= done, 'desktop marker precedes completed write');
    // The sample's tag identifies the oldest pending post. The thread observation
    // also applies to a newer post whose pending interval contains the full sample.
    const waiting = samples.filter(row => row.from >= start && row.to <= callback);
    const states = waiting.filter(row => row.detail >= 0);
    const ownThreadCycles = waiting.filter(row => row.beginCycles > 0 && row.endCycles >= row.beginCycles);
    const cyclesChanged = ownThreadCycles.length > 1
      ? ownThreadCycles.at(-1).endCycles - ownThreadCycles[0].beginCycles : null;
    return {
      tick, post_to_callback_ms: ms(callback-start), post_call_ms: ms(callEnded.from-start),
      win_post_begin_to_wake_ms: ms(delivered.from-sent.from),
      win_post_return_to_wake_ms: ms(delivered.from-returned.from),
      wake_to_callback_ms: ms(callback-delivered.from), callback_to_model_ms: ms(done-callback),
      model_to_present_call_ms: present ? ms(present.from-done) : null,
      present_return_to_desktop_ms: present && image != null ? ms(image-present.to) : null,
      model_to_desktop_ms: image == null ? null : ms(image-done),
      overlap_ms: Object.fromEntries(Object.entries(timeline).map(([name, spans]) => [name, ms(overlap(spans, start, callback))])),
      previous_timer_spans: timeline.after_callback_timers.filter(row => row.to > start && row.from < callback).length,
      cycle_delta_over_samples: cyclesChanged, cycle_samples: ownThreadCycles.length,
      cycle_sample_bounds_ms: ownThreadCycles.length
        ? [ms(ownThreadCycles[0].from-start), ms(ownThreadCycles.at(-1).to-start)] : null,
      scheduler_states: states.map(row => [row.detail, row.extra]),
      scheduler_samples_for_oldest_post: states.filter(row => row.tick === tick).length,
    };
  });
  const fields = ['post_to_callback_ms', 'post_call_ms', 'win_post_begin_to_wake_ms', 'win_post_return_to_wake_ms',
    'wake_to_callback_ms', 'callback_to_model_ms', 'model_to_present_call_ms', 'present_return_to_desktop_ms', 'model_to_desktop_ms'];
  const waiting = updates.filter(row => row.post_to_callback_ms >= 12);
  return {
    timings: Object.fromEntries(fields.map(field => [field, summary(updates.map(row => row[field]).filter(Number.isFinite))])),
    tail: updates.toSorted((a, b) => b.post_to_callback_ms - a.post_to_callback_ms).slice(0, 6),
    long_waits: waiting, historical_scale_waits: updates.filter(row => row.post_to_callback_ms >= 50).length,
    observed_markers: firstImage.size, missing_markers: app.updates.length - firstImage.size,
    observed_without_matched_present_call: updates.filter(row => row.model_to_desktop_ms != null && row.model_to_present_call_ms == null).length,
    draw_count: timeline.draw.length, draw_without_pending: timeline.draw.filter(row => row.detail === 0).length,
    scheduler_samples: samples.filter(row => row.detail >= 0).length,
    scheduler_samples_inside_pending: updates.reduce((sum, row) => sum + row.scheduler_samples_for_oldest_post, 0),
    scheduler_error_samples: samples.filter(row => row.detail === -2).map(row => row.extra),
    sample_query_ms: summary(samples.filter(row => row.detail !== -1).map(row => ms(row.to-row.from))),
    sampling_spacing_ms: summary(samples.slice(1).map((row, index) => ms(row.from - samples[index].from))),
  };
}

export async function replay(archive, directory) {
  const old = readFileSync(join(archive, 'bench/analysis/analyze.mjs'), 'utf8');
  const boundary = old.indexOf('function pairedMeanInterval');
  assert.ok(boundary > 0);
  const { measure, aggregate } = await import('data:text/javascript;base64,' + Buffer.from(
    old.slice(0, boundary) + '\nexport { measure, aggregate };\n').toString('base64'));
  const plan = read(join(directory, 'plan.json'));
  const logicalCpus = read(join(directory, 'host.json')).process_logical_cpu_count;
  assert.ok(Number.isInteger(logicalCpus) && logicalCpus > 0);
  const entries = read(join(directory, 'summary.json')).runs;
  assert.deepEqual(plan.cases.map(run => run.label).sort(), arms);
  assert.equal(plan.binary_sha256['chrovelleaf-queue-off'], plan.binary_sha256['chrovelleaf-queue-trace']);
  assert.deepEqual(plan.cases.find(run => run.label === arms[2]).env, { CHROVELLEAF_SWITCH_QUEUE_TRACE: '1' });
  const planned = read(join(archive, 'bench/plans', plan.comparison_profile + '.json'));
  assert.deepEqual(plan.workload, planned.workload);
  for (const arm of [arms[0], arms[3], 'observer']) {
    assert.equal(plan.binary_sha256[arm], planned.binary_sha256[arm]);
  }
  assert.equal(entries.length, plan.repeats * arms.length, 'incomplete selected matrix');
  assert.deepEqual(readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory())
    .map(entry => entry.name).sort(), entries.map(run => run.run).sort(), 'unexpected or missing run directory');
  const groups = Map.groupBy(entries, row => row.repeat);
  const runs = [];
  for (let repeat = 1; repeat <= plan.repeats; repeat++) {
    const group = groups.get(repeat);
    assert.deepEqual(group?.map(row => row.label).sort(), arms, 'incomplete or duplicated arms');
    for (const entry of group) {
      const path = join(directory, entry.run);
      const metrics = measure(path, entry, plan);
      assert.equal(metrics.valid, true, entry.run + ': ' + metrics.invalid.join(', '));
      assert.deepEqual(metrics.display, [2560, 1440]);
      assert.deepEqual(metrics.refresh, [164999, 1000]);
      const meta = read(join(path, 'meta.json'));
      const trace = join(path, 'app.queue.tsv');
      const traced = entry.label === 'chrovelleaf-queue-trace';
      assert.equal(existsSync(trace), traced, 'trace mode disagrees with the plan');
      const app = read(join(path, 'app.json'));
      const dxgi = read(join(path, 'dxgi.json'));
      const competing = entry.resource_measurement?.background_host_logical_core_equivalents;
      assert.ok(Number.isFinite(competing) && competing >= 0);
      const postToCallback = app.updates?.map(row => (row.callback_entry_qpc - row.post_begin_qpc) * 1000 / app.qpc_frequency);
      if (postToCallback) assert.ok(postToCallback.every(value => Number.isFinite(value) && value >= 0));
      runs.push({ ...metrics, competing_cpu_cores: competing, competing_cpu_percent: 100 * competing / logicalCpus,
        post_to_callback_ms: postToCallback ? summary(postToCallback) : null,
        historical_scale_waits: postToCallback?.filter(ms => ms >= 50).length ?? null,
        trace: traced ? traceRun(readFileSync(trace, 'utf8'), app, dxgi, meta.pid) : null,
      });
    }
  }
  return {
    workload: plan.workload, logical_cpus: logicalCpus,
    scorer_sha256: createHash('sha256').update(old).digest('hex'), runs,
    profile: Object.fromEntries(arms.map(arm => [arm, aggregate(runs.filter(row => row.label === arm))])),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [archive, directory, ...extra] = process.argv.slice(2);
  assert.ok(archive && directory && !extra.length, 'usage: replay.mjs ARCHIVED_339_ROOT RESULTS_DIRECTORY');
  console.log(JSON.stringify(await replay(resolve(archive), resolve(directory)), null, 2));
}
