import assert from 'node:assert/strict';
import test from 'node:test';
import { traceRun } from './replay.mjs';

function fixture() {
  const pid = 15, ui = 20, producer = 21;
  const capture = { pid, qpc_frequency: 1000, observations: [] };
  const app = { qpc_frequency: 1000, measurement_started_qpc: 1000, measurement_ended_qpc: 1300, updates: [] };
  const lines = ['stage\ttick\ttid\tfrom\tto\tfirst_cycle\tlast_cycle\tdetail\textra'];
  const row = (stage, tick, tid, from, to = from, detail = 0, extra = 0, cycles = [0, 0]) =>
    lines.push([stage, tick, tid, from, to, ...cycles, detail, extra].join('\t'));
  row('header', 0, ui, 950, 950, pid, 1000);
  row('message_wait', 0, ui, 1001, 1030);
  for (let tick = 1; tick <= 3; tick++) {
    const start = 1050 + 60 * tick;
    app.updates.push({ tick, post_begin_qpc: start, callback_entry_qpc: start + 20, update_finished_qpc: start + 21 });
    row('draw', tick - 1, ui, start - 4, start + 16, 1, 0, [300, 1500]);
    row('win_post_begin', tick, producer, start + 1);
    row('win_post_return', tick, producer, start + (tick === 2 ? 19 : 2), start + (tick === 2 ? 19 : 2), 1);
    row('post_return', tick, producer, start + (tick === 2 ? 20 : 3));
    row('wake', tick, ui, start + 18);
    row('after_callback_timers', tick, ui, start + 21, start + 22);
    row('acquire', tick, ui, start + 23, start + 24);
    row('canvas', tick, ui, start + 24, start + 26);
    row('submit', tick, ui, start + 26, start + 28);
    row('present_call', tick, ui, start + 28, start + 29);
    row('sample', tick, ui, start + 12, start + 13, 5, 13, [500, 500]);
    row('sample', tick, ui, start + 14, start + 15, 2, 0, [500, 670]);
    if (tick !== 2) capture.observations.push({ tick, desktop_qpc: start + 33 });
  }
  row('dropped', 0, ui, 1320);
  return { lines, app, capture, pid, replay() { return traceRun(lines.join('\n'), app, capture, pid); } };
}

test('splits window wake, callback, rendering and desktop intervals while preserving desktop misses', () => {
  const result = fixture().replay();
  const first = result.long_waits[0];
  assert.equal(first.post_to_callback_ms, 20);
  assert.equal(first.win_post_begin_to_wake_ms, 17);
  assert.equal(first.wake_to_callback_ms, 2);
  assert.equal(first.overlap_ms.draw, 16);
  assert.equal(first.callback_to_model_ms, 1);
  assert.equal(first.present_return_to_desktop_ms, 4);
  assert.deepEqual(first.scheduler_states, [[5, 13], [2, 0]]);
  assert.equal(first.cycle_delta_over_samples, 170);
  assert.equal(result.long_waits[1].win_post_return_to_wake_ms, -1);
  assert.equal(result.long_waits[1].model_to_desktop_ms, null);
  assert.equal(result.missing_markers, 1);
  assert.equal(result.historical_scale_waits, 0);
});

test('rejects a lost, duplicated or wrongly attributed Win32 wake receipt', () => {
  const x = fixture();
  const lost = x.lines.findIndex(line => line.startsWith('wake\t2\t'));
  x.lines.splice(lost, 1);
  assert.throws(() => x.replay(), /wake loss or duplication/);
  x.lines.push(x.lines.find(line => line.startsWith('wake\t1\t')));
  assert.throws(() => x.replay(), /wake duplicate tick/);
  const y = fixture();
  const wake = y.lines.findIndex(line => line.startsWith('wake\t2\t'));
  y.lines[wake] = y.lines[wake].replace('wake\t2\t20\t', 'wake\t2\t21\t');
  assert.throws(() => y.replay(), /wake wrong thread or tick/);
});

test('a same-thread snapshot can fall inside a newer post even if an older post triggered it', () => {
  const input = fixture();
  input.app.updates[0].callback_entry_qpc = 1180;
  input.app.updates[0].update_finished_qpc = 1181;
  input.capture.observations[0].desktop_qpc = 1186;
  input.lines.push('sample\t1\t20\t1176\t1177\t600\t610\t5\t13');
  const second = input.replay().long_waits[1];
  assert.deepEqual(second.scheduler_states, [[5, 13], [5, 13], [2, 0]]);
  assert.equal(second.scheduler_samples_for_oldest_post, 2);
});
