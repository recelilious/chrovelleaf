// SPDX-License-Identifier: Apache-2.0
// Join the first paint for each marker to the winit and desktop QPC samples.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const [report, trace] = process.argv.slice(2);
const input = JSON.parse(readFileSync(report, 'utf8'));
const desktop = input.dxgi_desktop_duplication;
assert(input.document && input.key_stream_matched && desktop.marker_zero_seen);
assert.equal(input.handled.length, input.requested_keys);
assert.equal(desktop.unobserved_handled_keys, 0);
const times = new Map();
for (const line of readFileSync(trace, 'utf8').split(/\r?\n/)) {
  if (!line.startsWith('input-paint ')) continue;
  const [,color,start,submit,returned] = line.split(' ').map(Number);
  if (!times.has(color)) times.set(color, {start,submit,returned});
}
const ms = ticks => ticks * 1000 / input.qpc_frequency_hz;
const rows = input.handled.map(({sequence: id, model_updated_qpc: model, winit_qpc: received}, i) => {
  const post = input.posted[i].post_qpc;
  const color = ((16 + (id & 15) * 14) << 16) | ((16 + (id >> 4) * 14) << 8) | (id % 2 ? 221 : 32);
  const {start,submit,returned} = times.get(color);
  const image = desktop.capture.markers.find(m => m.sequence === id).desktop_image_qpc;
  assert(post <= received && received <= model && model <= start && start <= submit && submit <= returned);
  return {id, dispatch: ms(received-post), write: ms(model-received), wait: ms(start-model),
    render: ms(submit-start), present: ms(returned-submit), after: ms(image-returned), total: ms(image-post)};
});
const stats = samples => Object.fromEntries(Object.keys(samples[0]).slice(1).map(k => {
  const values = samples.map(row => row[k]).sort((a,b) => a-b);
  return [k, [0.5, 0.95].map(p => values[Math.ceil(p * values.length)-1])];
}));
rows.sort((a,b) => b.total-a.total);
console.log(JSON.stringify({count: rows.length, p50_p95: stats(rows), tail: rows.slice(0, Math.ceil(rows.length / 20) + 1)}));
