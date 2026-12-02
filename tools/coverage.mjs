import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {entries} from '../research/coverage-sources.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const inventory = JSON.parse(readFileSync(join(project, 'research', 'exports.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(project, 'research', 'upstreams.json'), 'utf8'));
const targets = ['windows-winit', 'macos-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland', 'linux-native-wayland', 'linux-native-x11'];
const fields = ['size', 'options', 'states', 'interaction', 'uses', 'delegates', 'inherits', 'theme', 'parent', 'kind', 'verification'];
const verificationStatuses = ['compiled', 'launched', 'behavior-tested', 'compared'];

export function matchInventory(inventory, entries) {
  const surfaces = inventory.filter(({kind}) => kind === 'component-or-part');
  const expected = new Set(surfaces.map(({name}) => name));
  if (expected.size !== surfaces.length) throw new Error('Duplicate component or part in export inventory');
  const supplied = new Map();
  for (const [name, record] of entries) {
    if (supplied.has(name)) throw new Error('Duplicate coverage entry: ' + name);
    supplied.set(name, record);
  }
  const missing = [...expected].filter(name => !supplied.has(name));
  const extra = [...supplied.keys()].filter(name => !expected.has(name));
  if (missing.length || extra.length) {
    throw new Error('Coverage inventory mismatch. Missing: ' + missing.join(', ') + '. Extra: ' + extra.join(', '));
  }
  return surfaces.map(surface => [surface, supplied.get(surface.name)]);
}

function sourceReader(packageDir) {
  const cache = new Map();
  return file => {
    if (!cache.has(file)) {
      cache.set(file, readFileSync(join(packageDir, file), 'utf8').split(/\r?\n/));
    }
    return cache.get(file);
  };
}

function reference(file, lines, match, anchor, start = 0, end = lines.length) {
  const index = lines.findIndex((line, i) => i >= start && i < end && match(line));
  if (index < 0) throw new Error('Missing source anchor ' + JSON.stringify(anchor) + ' in ' + file);
  return {file, line: index + 1, anchor};
}

function literal(value) {
  if (/^(['"]).*\1$/.test(value)) return value.slice(1, -1);
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (value === 'true' || value === 'false') return value === 'true';
  return undefined;
}

function property(spec, defaultFile, readSource) {
  const pieces = spec.split(':');
  const file = pieces.length === 2 ? 'src/' + pieces[0] + '.tsx' : defaultFile;
  const [owner, name] = pieces.at(-1).split('.');
  const lines = readSource(file);
  const definition = reference(file, lines, line => new RegExp('^(?:export )?(?:interface|type) ' + owner + '\\b').test(line), owner);
  const start = definition.line - 1;
  const end = lines.findIndex((line, i) => i > start && /^\}/.test(line));
  const prop = reference(
    file, lines, line => new RegExp('^\\s+' + name + '\\??:').test(line), owner + '.' + name, start, end
  );
  const line = prop.line - 1;
  const type = lines.slice(line, end).join('\n').split(';', 1)[0].replace(/^[^:]+:/, '').trim().replace(/\s+/g, ' ');
  const options = type.replace(/^\|\s*/, '').split(/\s*\|\s*/);
  const values = type === 'boolean' ? [false, true] : options.map(literal).filter(value => value !== undefined);
  const result = {name, type, source: prop};
  if (values.length) result.values = values;
  const comment = lines.slice(start + 1, line).join('\n').match(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*$/);
  const documented = comment?.[1].match(/@default\s+([^\n*]+)/)?.[1].trim();
  if (documented !== undefined) result.documentedDefault = literal(documented) ?? documented;
  return result;
}

function declaration(file, lines, name) {
  const declared = new RegExp('^export (?:const|function|class) ' + name + '\\b');
  const listed = new RegExp('^export \\{[^}]*\\b' + name + '\\b[^}]*\\}');
  return reference(file, lines, line => declared.test(line) || listed.test(line), name);
}

function findAnchor(spec, defaultFile, readSource) {
  if (!spec) throw new Error('Empty source anchor');
  const [file, token] = Array.isArray(spec) ? spec : [defaultFile, spec];
  let match = line => line.includes(token);
  if (token.startsWith('#')) {
    const identifier = new RegExp('\\b' + token.slice(1) + '\\b');
    match = line => identifier.test(line);
  } else if (/^<[A-Za-z]+$/.test(token)) {
    const tag = new RegExp(token + '(?![\\w])');
    match = line => tag.test(line);
  }
  return reference(file, readSource(file), match, token.replace(/^#/, ''));
}

function makeRecord(surface, data, readSource, packageJson, names) {
  const {name, modules, imports} = surface;
  if (modules.length !== 1) throw new Error('Resolve multiple upstream modules for ' + name);
  for (const key of Object.keys(data)) {
    if (!fields.includes(key)) throw new Error('Unknown coverage field ' + key);
  }
  const [module] = modules;
  const local = module.startsWith('../src/');
  const family = module.split('/').at(-1);
  const entryPoints = imports.map(entry => {
    const file = 'exports/' + (entry === '.' ? 'index' : entry.slice(2)) + '.ts';
    const text = readSource(file).join('\n');
    const namedExport = /\bexport\s+\{([^}]+)\}\s+from\s+'([^']+)'/g;
    const statement = [...text.matchAll(namedExport)].find(([, symbols, from]) =>
      from === module && symbols.split(',').some(item => item.trim().split(/\s+as\s+/).at(-1) === name)
    );
    if (!statement) throw new Error('Missing export of ' + name + ' in ' + file);
    return {entry, file, line: text.slice(0, statement.index).split('\n').length, anchor: name};
  });
  const file = local ? 'src/' + family + '.tsx' : entryPoints[0].file;
  const definition = local ? declaration(file, readSource(file), name) : entryPoints[0];
  const find = spec => findAnchor(spec, file, readSource);
  const props = (data.options ?? []).map(spec => property(spec, file, readSource));

  let sizes;
  if (!local) {
    sizes = {status: 'delegated', source: definition};
  } else if (typeof data.size === 'string') {
    sizes = {status: 'documented', ...property(data.size, file, readSource)};
  } else if (data.size) {
    const [status, anchor, detail] = data.size;
    sizes = {status, detail, source: find(anchor)};
  } else {
    sizes = {status: 'no-local-option', source: definition};
  }

  const inheritedBehavior = (data.delegates ?? []).map(([specifier, gap, anchor]) => {
    const packageName = specifier.split('/')[0];
    const packageVersion = packageJson.dependencies[packageName];
    if (!packageVersion || !gap) throw new Error('Missing delegated package version or behavior gap: ' + specifier);
    return {
      status: 'unresolved',
      module: specifier,
      packageVersion,
      behavior: gap,
      sources: [find(Array.isArray(anchor) ? [anchor[0], "'" + specifier + "'"] : "'" + specifier + "'"),
        ...(anchor && !Array.isArray(anchor) ? [find(anchor)] : [])]
    };
  });
  if (!local && !inheritedBehavior.some(entry => entry.module === module)) {
    throw new Error('Direct re-export needs an unresolved behavior entry for ' + module);
  }

  const dependencies = (data.uses ?? []).map(item => {
    const [dependency, anchor] = Array.isArray(item) ? item : [item, '#' + item];
    return {name: dependency, public: names.has(dependency), source: find(anchor)};
  });
  if (data.parent && !dependencies.some(item => item.name === data.parent)) {
    throw new Error('Parent requires a source-backed dependency: ' + data.parent);
  }

  for (const [dependency, detail] of data.inherits ?? []) {
    const link = dependencies.find(item => item.name === dependency && item.public);
    if (!link || !detail) throw new Error('Behavior inherited without a public dependency reference: ' + dependency);
    inheritedBehavior.push({status: 'unresolved', record: dependency, behavior: detail, sources: [link.source]});
  }

  const states = (data.states ?? []).map(item => {
    const [state, anchor] = Array.isArray(item) ? item : [item, '#' + item];
    return {name: state, source: find(anchor)};
  });
  const [action, anchor, detail] = data.interaction ?? [];
  if (!action || !detail) throw new Error('Interaction status and description are required');
  if (action === 'delegated' && !inheritedBehavior.length) {
    throw new Error('Delegated interaction needs an unresolved behavior entry');
  }
  const [themeStatus, themeAnchor, themeDetail] = data.theme ?? [];
  if (!themeStatus || !themeDetail) throw new Error('Theme status and description are required');

  return {
    name,
    kind: data.kind ?? 'control',
    family,
    ...(data.parent ? {parent: data.parent} : {}),
    source: definition,
    entryPoints,
    variants: {status: !local ? 'delegated' : props.length ? 'documented' : 'no-local-option', options: props},
    sizes,
    states: {
      status: !local || (!states.length && action === 'delegated') ? 'delegated' : states.length ? 'documented' : 'no-local-state',
      values: states
    },
    interactions: {status: action, detail, source: anchor ? find(anchor) : definition},
    dependencies,
    inheritedBehavior,
    theme: {
      status: themeStatus,
      schemes: ['spectrum', 'provider', 'inherited'].includes(themeStatus) ? ['light', 'dark'] : [],
      detail: themeDetail,
      source: themeAnchor ? find(themeAnchor) : definition
    },
    verification: platformVerification(data.verification ?? {})
  };
}

export function platformVerification(observations) {
  for (const [target, {status, evidence}] of Object.entries(observations)) {
    if (!targets.includes(target)) throw new Error('Unknown verification target: ' + target);
    if (!verificationStatuses.includes(status) || !Array.isArray(evidence) || !evidence.length ||
      evidence.some(item => typeof item !== 'string' || !item.trim())) {
      throw new Error('Verification requires a supported status and evidence: ' + target);
    }
  }
  return Object.fromEntries(targets.map(target => [target, observations[target] ?? {status: 'untested', evidence: []}]));
}

export function buildCoverage(packageDir) {
  const readSource = sourceReader(packageDir);
  const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  const {name, version, commit} = lock.s2;
  if (packageJson.name !== name || packageJson.version !== version || packageJson.gitHead !== commit) {
    throw new Error('S2 package identity does not match research/upstreams.json');
  }
  const mapped = matchInventory(inventory, entries);
  const names = new Set(mapped.map(([{name}]) => name));
  const errors = [];
  const records = mapped.map(([surface, data]) => {
    try {
      return makeRecord(surface, data, readSource, packageJson, names);
    } catch (error) {
      errors.push(surface.name + ': ' + error.message);
    }
  });
  if (errors.length) throw new Error('Invalid coverage source entries:\n' + errors.join('\n'));
  return {
    schemaVersion: 1,
    upstream: {name, version, commit, path: 'packages/@react-spectrum/s2', lock: 'research/upstreams.json'},
    inventory: {path: 'research/exports.json', kind: 'component-or-part', count: records.length},
    targets,
    themeSources: [
      findAnchor(['src/Provider.tsx', 'export type ColorScheme'], null, readSource),
      findAnchor(['page.css', 'prefers-color-scheme'], null, readSource),
      findAnchor(['src/style-utils.ts', 'export function staticColor'], null, readSource)
    ],
    records
  };
}

// Keep each dimension on one line so changes to individual records are visible in a diff.
export function serializeCoverage(matrix) {
  const {records, ...header} = matrix;
  const body = records.map(record =>
    '    {\n' + Object.entries(record).map(([key, value]) => '      ' + JSON.stringify(key) + ': ' + JSON.stringify(value)).join(',\n') + '\n    }'
  ).join(',\n');
  return JSON.stringify(header, null, 2).slice(0, -2) + ',\n  "records": [\n' + body + '\n  ]\n}\n';
}

function main() {
  const {values} = parseArgs({options: {check: {type: 'boolean'}, 's2-dir': {type: 'string'}}});
  const packageDir = values['s2-dir'] ? resolve(values['s2-dir']) : join(project, '.project-local', 's2', 'package');
  const matrix = buildCoverage(packageDir);
  const output = serializeCoverage(matrix);
  const destination = join(project, 'research', 'coverage.json');
  if (values.check) {
    if (readFileSync(destination, 'utf8').replace(/\r\n/g, '\n') !== output) {
      throw new Error('research/coverage.json is stale. Run node tools/coverage.mjs to regenerate it.');
    }
  } else {
    writeFileSync(destination, output);
  }
  console.log((values.check ? 'Validated ' : 'Recorded ') + matrix.inventory.count + ' public components and parts.');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
