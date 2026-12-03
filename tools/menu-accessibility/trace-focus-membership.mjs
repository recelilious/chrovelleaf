// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [prepared, ...extra] = process.argv.slice(2);
if (prepared === '--report') {
  assert.equal(extra.length, 1, 'Pass a focus trace file');
  const entries = readFileSync(extra[0], 'utf8').trim().split(/\r?\n/).map(line => line.split(','));
  function timings(values) {
    const sorted = values.toSorted((a, b) => a - b);
    if (!sorted.length) return null;
    const percentile = p => sorted[Math.ceil(p * sorted.length) - 1] / 1000;
    return {medianUs: percentile(0.5), p95Us: percentile(0.95), maxUs: percentile(1)};
  }
  function focus(source) {
    const rows = entries.filter(row => row[0] === 'focus' && row[1] === source);
    const count = name => rows.filter(row => row[3] === name).length;
    const scans = rows.filter(row => row[3] === 'hit' || row[3] === 'miss');
    const sizes = scans.map(row => Number(row[2]));
    return {hits: count('hit'), misses: count('miss'), unregistered: count('unregistered'), root: count('root'),
      cachedNodes: sizes.length ? [Math.min(...sizes), Math.max(...sizes)] : null,
      lookup: timings(scans.map(row => Number(row[4])))};
  }
  const tree = entries.filter(row => row[0] === 'tree');
  const misses = source => entries.filter(row => row[0] === 'rebuild' && row[1] === source + '-miss').length;
  console.log(JSON.stringify({
    focusOnly: focus('focus-only'), dirty: focus('dirty'), full: focus('full'),
    fullBuilds: tree.length, focusOnlyMissBuilds: misses('focus-only'), dirtyMissBuilds: misses('dirty'),
    buildAfterInstantiation: timings(tree.map(row => Number(row[2]))),
  }, null, 2));
  process.exit(0);
}
assert(prepared && !extra.length, 'Pass a disposable prepared workspace source directory');
const path = join(prepared, 'vendor/i-slint-backend-winit-1.19.1/accesskit.rs');
let source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
function replace(before, after) {
  assert.equal(source.split(before).length, 2, 'Expected one focus instrumentation anchor');
  source = source.replace(before, after);
}

for (const kind of ['focus-only', 'dirty']) {
  const call = '            let Some(focus) = self.nodes.focus_node(&self.window_adapter_weak) else {\n';
  const index = source.indexOf(call);
  assert(index >= 0, 'Missing ' + kind + ' focus path');
  source = source.slice(0, index) +
    `            let Some(focus) = self.nodes.focus_node(&self.window_adapter_weak, "${kind}") else {
                focus_trace(format_args!("rebuild,${kind}-miss"));
` + source.slice(index + call.length);
}
replace('    fn focus_node(&self, window_adapter_weak: &Weak<WinitWindowAdapter>) -> Option<NodeId> {',
  `    fn focus_node(&self, window_adapter_weak: &Weak<WinitWindowAdapter>, source: &str) -> Option<NodeId> {`);
replace(`        let Some(target) = target else { return Some(self.root_node_id) };
        self.registered_item_node_id(&nearest_accessible_item(target))
            .filter(|id| self.all_nodes.iter().any(|node| node.id == *id))`,
  `        let Some(target) = target else {
            focus_trace(format_args!("focus,{source},{},root,0", self.all_nodes.len()));
            return Some(self.root_node_id);
        };
        let registered = self.registered_item_node_id(&nearest_accessible_item(target));
        let started = std::time::Instant::now();
        let found = registered.filter(|id| self.all_nodes.iter().any(|node| node.id == *id));
        let elapsed = started.elapsed().as_nanos();
        let result = if found.is_some() { "hit" } else if registered.is_some() { "miss" } else { "unregistered" };
        focus_trace(format_args!("focus,{source},{},{result},{elapsed}", self.all_nodes.len()));
        found`);
replace('        let root_item = ItemRc::new_root(component);', `        let started = std::time::Instant::now();
        let root_item = ItemRc::new_root(component);`);
replace('            focus: self.focus_node(window_adapter_weak).unwrap_or(root_id),',
  '            focus: self.focus_node(window_adapter_weak, "full").unwrap_or(root_id),');
replace('        self.forget_destroyed_components();',
  `        self.forget_destroyed_components();
        focus_trace(format_args!("tree,{},{}", self.all_nodes.len(), started.elapsed().as_nanos()));`);
source += `
fn focus_trace(args: std::fmt::Arguments<'_>) {
    use std::io::Write;
    thread_local! {
        static TRACE: std::cell::RefCell<Option<std::fs::File>> = std::cell::RefCell::new(
            std::env::var_os("CHROVELLEAF_FOCUS_TRACE").map(|p| {
                std::fs::OpenOptions::new().create_new(true).write(true).open(p).expect("open trace")
            })
        );
    }
    TRACE.with(|file| {
        if let Some(file) = file.borrow_mut().as_mut() {
            writeln!(file, "{args}").expect("write focus trace");
        }
    });
}
`;
writeFileSync(path, source);
