import {readFileSync, existsSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {posix, resolve} from 'node:path';

const checkout = fileURLToPath(new URL('../', import.meta.url));

export const stripSlintComments = source => source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');

export function parseNamedExports(fields) {
  return fields.split(',').map(field => field.trim()).filter(Boolean).map(field => {
    const match = /^([\w-]+)(?:\s+as\s+([\w-]+))?$/.exec(field);
    if (!match) throw new Error('Unknown export syntax: ' + field);
    return {sourceName: match[1], name: match[2] ?? match[1]};
  });
}

export function readPublicExports(root) {
  // Fail on new syntax so the count cannot silently omit an API.
  const entry = stripSlintComments(readFileSync(resolve(root, 'ui/chrovelleaf.slint'), 'utf8'));
  const exported = new Map();
  for (const statement of entry.split(';').map(s => s.trim()).filter(Boolean)) {
    const match = /^export\s*\{([^}]+)\}\s*from\s*"([^"]+)"$/.exec(statement);
    if (!match || !existsSync(resolve(root, 'ui', match[2]))) {
      throw new Error('Unresolved public Slint export: ' + statement);
    }
    const file = posix.join('ui', match[2]);
    for (const field of parseNamedExports(match[1])) {
      if (exported.has(field.name)) throw new Error('Duplicate export: ' + field.name);
      exported.set(field.name, {...field, file});
    }
  }
  return exported;
}

export function readDeliveryStatus(root, exported = readPublicExports(root)) {
  const json = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
  const matrix = json('research/coverage.json');
  const tasks = json('project/schedule.json').tasks;
  const owners = new Map(tasks.flatMap(t => (t.controls ?? []).map(name => [name, t])));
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

  const publicCount = controls.filter(control => control.exported).length;
  return {status: {upstream: matrix.upstream, total: controls.length, publicCount, totals, controls}, tasks};
}

function main() {
  const {values} = parseArgs({options: {json: {type: 'boolean'}, 'require-all-exports': {type: 'boolean'}}});
  const {status, tasks} = readDeliveryStatus(checkout);
  const {publicCount, total, controls, totals} = status;
  if (values.json) {
    console.log(JSON.stringify(status, null, 2));
  } else {
    console.log(publicCount + ' of ' + total + ' upstream components and parts exported by @chrovelleaf');
    const publicNames = new Set(controls.filter(control => control.exported).map(control => control.name));
    console.table(tasks.filter(t => t.controls?.length).map(t => ({
      family: t.id, issue: t.issue, exported: t.controls.filter(name => publicNames.has(name)).length, scoped: t.controls.length,
    })));
    console.table(totals);
  }
  if (values['require-all-exports'] && publicCount !== total) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
