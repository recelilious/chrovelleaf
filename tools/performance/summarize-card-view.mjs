import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';

const directories = process.argv.slice(2);
assert(directories.length, 'Usage: node tools/performance/summarize-card-view.mjs REPORT_DIR ...');
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const groups = new Map();
const stats = values => {
  if (!values.length) return {count: 0};
  values.sort((a, b) => a - b);
  const rank = p => values[Math.ceil(values.length * p) - 1];
  return {count: values.length, p50: rank(0.5), p95: rank(0.95), max: values.at(-1)};
};

for (const directory of directories) {
  for (const file of await readdir(directory)) {
    if (!/^(grid|waterfall)-(stock|sparse)-[04](-\d+)?\.json$/.test(file)) continue;
    const path = join(directory, file);
    const r = await read(path);
    assert(r.exact_final_geometry && r.actions.every(action => action.verified), path);
    assert.equal(r.actions.length, r.cycles * 15, path);
    assert.equal(r.process_resources.status, 'ok', path);
    const key = [r.protocol, r.rows, r.layout, r.arm].join('/');
    if (!groups.has(key)) groups.set(key, {trials: [], actions: [], idle: []});
    const group = groups.get(key);
    const host = await read(path.replace(/\.json$/, '.host.json'));
    if (!r.cycles) {
      group.idle.push({host, seconds: r.duration_seconds, redraws: r.redraw_count,
        realized: r.realized, sample: r.process_resources});
      continue;
    }
    const windows = r.protocol === 'Windows';
    const wire = windows ? null : await read(path.replace(/\.json$/, '.frames.json'));
    const frames = new Map();
    for (const frame of windows ? r.desktop.markers : wire.frames) {
      const id = windows ? frame.sequence : frame.id;
      const ticks = windows ? frame.desktop_image_qpc : frame.ticks;
      if (!frames.has(id)) frames.set(id, ticks);
    }
    const usec = (end, start) => (end - start) * 1e6 / r.tick_hz;
    let matched = 0;
    for (const a of r.actions) {
      const frame = frames.get(a.id);
      const observed = frame !== undefined && frame >= a.published;
      if (observed) matched++;
      group.actions.push({phase: a.phase, realized: a.realized, reads: a.reads,
        geometry: usec(a.geometry, a.start), published: usec(a.published, a.start),
        redraw: a.redraw == null ? null : usec(a.redraw, a.start),
        frame: observed ? usec(frame, a.start) : null});
    }
    group.trials.push({host, attempted: r.actions.length, matched,
      endpoint: windows ? 'dxgi-desktop-image' : wire.endpoint, process: r.process_resources});
  }
}

assert(groups.size, 'No CardView reports were found');
const report = {};
for (const [key, group] of groups) {
  const classes = {
    inside: ['grow', 'shrink'], above: ['grow-above', 'shrink-above'], missing: ['remove-above'],
    resize: ['resize'], reorder: ['reorder'], scroll: ['scroll'], jump: ['jump'],
  };
  const phases = {};
  for (const [name, kinds] of Object.entries(classes)) {
    const items = group.actions.filter(a => kinds.includes(a.phase));
    const measure = field => stats(items.map(a => a[field]).filter(x => x !== null));
    const expectedReads = ['inside', 'above', 'missing'].includes(name)
      ? key.endsWith('/sparse') ? 1 : Number(key.split('/')[1])
      : name === 'resize' || name === 'reorder' ? Number(key.split('/')[1]) : 0;
    for (const item of items) {
      assert.equal(item.reads.samples, expectedReads, key + '/' + name);
      assert.equal(item.reads.presented_rows, item.realized, key + '/' + name);
    }
    phases[name] = {actions: items.length, geometry_us: measure('geometry'), published_us: measure('published'),
      redraw_us: measure('redraw'), first_observed_us: measure('frame'),
      indexed_keys: stats(items.map(a => a.reads.indexed_keys)),
      previous_indices: stats(items.map(a => a.reads.previous_indices)),
      samples: stats(items.map(a => a.reads.samples)), realized: measure('realized')};
  }
  report[key] = {trials: group.trials, phases, idle: group.idle};
}
console.log(JSON.stringify(report, null, 2));
