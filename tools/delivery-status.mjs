import {readFileSync, existsSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(resolve(root, path), 'utf8');
const {values} = parseArgs({options: {
  json: {type: 'boolean'}, 'require-all-exports': {type: 'boolean'},
}});
const matrix = JSON.parse(read('research/coverage.json'));
const tasks = JSON.parse(read('project/schedule.json')).tasks;
const owners = new Map(tasks.flatMap(t => (t.controls ?? []).map(name => [name, t])));

// The public entry point is a list of explicit named re-exports. Report aliases by
// their imported name. Fail on new syntax so the count cannot silently omit an API.
const entry = read('ui/chrovelleaf.slint').replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
const exported = new Set();
for (const statement of entry.split(';').map(s => s.trim()).filter(Boolean)) {
  const match = /^export\s*\{([^}]+)\}\s*from\s*"([^"]+)"$/.exec(statement);
  if (!match || !existsSync(resolve(root, 'ui', match[2]))) {
    throw new Error('Unresolved public Slint export: ' + statement);
  }
  for (const field of match[1].split(',').map(s => s.trim()).filter(Boolean)) {
    const name = /^([\w-]+)(?:\s+as\s+([\w-]+))?$/.exec(field);
    if (!name) throw new Error('Unknown export syntax: ' + field);
    const publicName = name[2] ?? name[1];
    if (exported.has(publicName)) throw new Error('Duplicate export: ' + publicName);
    exported.add(publicName);
  }
}

const totals = Object.fromEntries(matrix.targets.map(t => [t, {}]));
const controls = matrix.records.map(({name, verification}) => {
  const task = owners.get(name);
  if (!task) throw new Error('No issue owns ' + name);
  for (const [target, {status, evidence}] of Object.entries(verification)) {
    totals[target][status] = (totals[target][status] ?? 0) + 1;
    if (status !== 'untested' && !exported.has(name)) {
      throw new Error(name + ' has verification evidence but no public export');
    }
    for (const item of evidence) {
      if (/^docs\/[\w./-]+\.md(?:#[\w-]+)?$/.test(item) && !existsSync(resolve(root, item.split('#')[0]))) {
        throw new Error(name + ' refers to a missing evidence file: ' + item);
      }
    }
  }
  return {name, exported: exported.has(name), family: task.id, issue: task.issue, verification};
});
const publicCount = controls.filter(c => c.exported).length;
if (values.json) {
  console.log(JSON.stringify({upstream: matrix.upstream, total: controls.length, publicCount, totals, controls}, null, 2));
} else {
  console.log(publicCount + ' of ' + controls.length + ' upstream components and parts exported by @chrovelleaf');
  console.table(tasks.filter(t => t.controls?.length).map(t => ({
    family: t.id, issue: t.issue, exported: t.controls.filter(n => exported.has(n)).length, scoped: t.controls.length,
  })));
  console.table(totals);
}
if (values['require-all-exports'] && publicCount !== controls.length) process.exitCode = 1;
