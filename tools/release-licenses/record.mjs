import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const {values, positionals} = parseArgs({allowPositionals: true, options: {output: {type: 'string'}}});
assert(values.output && positionals.length,
  'Usage: node tools/release-licenses/record.mjs --output NEW_FILE INVENTORY_JSON...');

const builds = new Map();
const packages = new Map();
const toolchains = new Map();
const withoutLocalPaths = files => files.map(({evidencePath, ...file}) => file);
for (const path of positionals) {
  const report = JSON.parse(readFileSync(path, 'utf8'));
  const {files: toolchainFiles, ...toolchain} = report.toolchain;
  const toolchainRecord = {...toolchain, files: withoutLocalPaths(toolchainFiles)};
  const toolchainId = toolchain.target + ':' + toolchain.compiler;
  if (toolchains.has(toolchainId)) assert.deepEqual(toolchains.get(toolchainId), toolchainRecord);
  toolchains.set(toolchainId, toolchainRecord);
  for (const {packages: used, ...build} of report.builds) {
    const id = [build.archive.sourceRevision, build.target, build.profile, build.backend, build.buildProfile].join('/');
    assert(!builds.has(id), 'Duplicate build: ' + id);
    const index = builds.size;
    builds.set(id, {index, ...build});
    const sources = new Map(report.packages.map(pkg => [pkg.key, pkg]));
    for (const {key, roles} of used) {
      const source = sources.get(key);
      assert(source, 'Missing source for ' + key);
      const {files, ...fields} = source;
      const description = {...fields, files: withoutLocalPaths(files)};
      // Registry sources can occur in several candidate or platform reports. Local sources are candidate-specific.
      const sourceId = source.archiveSha256 ?? source.revision;
      const catalogKey = key + ':' + sourceId;
      const entry = packages.get(catalogKey) ?? {description, builds: []};
      assert.deepEqual(entry.description, description, 'Inconsistent source evidence for ' + catalogKey);
      entry.builds.push({index, roles});
      packages.set(catalogKey, entry);
    }
  }
}

const rows = [...packages.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  .map(([, entry]) => ({...entry.description, builds: entry.builds}));
const lines = rows => rows.map(row => '    ' + JSON.stringify(row)).join(',\n');
const record = '{\n  "builds": [\n' + lines([...builds.values()]) + '\n  ],\n' +
  '  "toolchains": [\n' + lines([...toolchains.values()]) + '\n  ],\n' +
  '  "packages": [\n' + lines(rows) + '\n  ]\n}\n';
writeFileSync(values.output, record, {flag: 'wx'});
