import {readFileSync, writeFileSync, statSync} from 'node:fs';
import {posix, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isMain} from './is-main.mjs';
import {parseArgs} from 'node:util';
import {parseNamedExports, readDeliveryStatus, readPublicExports, stripSlintComments} from './delivery-status.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = 'docs/components.md';
const repository = 'https://github.com/recelilious/chrovelleaf';
const targetNames = {
  'windows-winit': 'Windows',
  'macos-winit': 'macOS',
  'linux-wslg-wayland': 'WSLg Wayland',
  'linux-wslg-xwayland': 'WSLg XWayland',
  'linux-native-wayland': 'Native Linux Wayland',
  'linux-native-x11': 'Native Linux X11',
};
const statusNames = {
  untested: 'Untested',
  compiled: 'Compiled',
  launched: 'Launched',
  'behavior-tested': 'Behavior tested',
  compared: 'Compared',
};
const read = (root, path) => readFileSync(resolve(root, path), 'utf8');
const quoted = name => '`' + name + '`';

function slintKind(root, {file, sourceName}, seen = new Set()) {
  const key = file + ':' + sourceName;
  if (seen.has(key)) throw new Error('Cyclic Slint re-export: ' + key);
  seen.add(key);

  const source = stripSlintComments(read(root, file));
  const declaration = new RegExp('^\\s*(?:export\\s+)?(component|enum|struct|global)\\s+' + sourceName + '(?![\\w-])', 'm');
  const match = declaration.exec(source);
  if (match) return match[1];

  for (const [, fields, path] of source.matchAll(/^\s*(?:export|import)\s*\{([^}]+)\}\s*from\s*"([^"]+)"/gm)) {
    const member = parseNamedExports(fields).find(({name}) => name === sourceName);
    if (member) return slintKind(root, {...member, file: posix.join(posix.dirname(file), path)}, seen);
  }
  throw new Error('Missing Slint declaration for ' + key);
}

export function headingId(heading) {
  return heading.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-');
}

function projectLinks(root, packageFiles, revision) {
  return (ref, label) => {
    const [path, anchor] = ref.split('#');
    const target = statSync(resolve(root, path), {throwIfNoEntry: false});
    if (!target?.isFile() && !target?.isDirectory()) throw new Error('Missing component index link: ' + ref);
    if (anchor) {
      const text = read(root, path);
      const headings = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map(match => headingId(match[1]));
      if (!headings.includes(anchor)) throw new Error('Missing component index link anchor: ' + ref);
    }
    const url = Object.hasOwn(packageFiles, path)
      ? posix.relative(posix.dirname(destination), path)
      : repository + (target.isDirectory() ? '/tree/' : '/blob/') + revision + '/' + path;
    return '[' + label + '](' + url + (anchor ? '#' + anchor : '') + ')';
  };
}

function collectFamilies(root, config, exported, controls) {
  const families = new Map();
  function getFamily(id) {
    if (!Object.hasOwn(config.families, id)) throw new Error('Missing consumer index metadata for family: ' + id);
    if (!families.has(id)) {
      families.set(id, {...config.families[id], controls: [], additional: []});
    }
    return families.get(id);
  }
  const familyByModule = new Map();
  const known = new Set(controls.map(({name}) => name));
  for (const control of controls.filter(item => item.exported)) {
    const field = exported.get(control.name);
    const kind = slintKind(root, field);
    if (kind !== 'component' && kind !== 'struct') {
      throw new Error('Unsupported Slint API kind for ' + control.name + ': ' + kind);
    }
    getFamily(control.family).controls.push({...control, kind});
    const {file} = field;
    if (!familyByModule.has(file)) familyByModule.set(file, new Set());
    familyByModule.get(file).add(control.family);
  }
  for (const field of exported.values()) {
    if (known.has(field.name) || slintKind(root, field) !== 'component') continue;
    const owners = familyByModule.get(field.file);
    const id = config.additionalModules[field.file] ?? (owners?.size === 1 ? [...owners][0] : null);
    if (!id) throw new Error('Missing consumer index family for public component: ' + field.name);
    getFamily(id).additional.push(field.name);
  }
  return [...families.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}

function renderFamily(root, link, id, family, targets) {
  const {title, api, verification, differences, example, controls, additional} = family;
  const dir = 'examples/' + example.fixture;
  const manifest = dir + '/Cargo.toml';
  const args = example.args ?? [];
  const exampleTarget = args.indexOf('--example');
  const exampleSource = exampleTarget >= 0 ? dir + '/examples/' + args[exampleTarget + 1] + '.rs' : dir;
  const docs = (ref, label) => link('docs/' + ref, label);
  const lines = [
    '## ' + title,
    '',
    ...(controls.length ? [controls.map(control => quoted(control.name)).join(', '), ''] : []),
    docs(api, 'Family API') + ' · ' + docs(verification, 'Verification guide') + ' · ' +
      docs(differences, 'Known differences') + ' · ' + link(exampleSource, 'Example source'),
    '',
    '```sh',
    ['cargo', 'run', '--locked', '--manifest-path', manifest, ...args].join(' '),
    '```',
    '',
  ];
  if (!statSync(resolve(root, manifest), {throwIfNoEntry: false})?.isFile()) {
    throw new Error('Missing runnable Cargo example for family ' + id + ': ' + manifest);
  }
  if (controls.length) {
    lines.push('<details>', '<summary>Platform evidence for ' + title + '</summary>', '',
      '| Import | Slint API | ' + targets.map(target => targetNames[target]).join(' | ') + ' |',
      '| --- | --- |' + ' --- |'.repeat(targets.length));
    for (const {name, kind, verification: checks} of controls) {
      const cells = targets.map(target => {
        const status = checks[target]?.status;
        if (!Object.hasOwn(statusNames, status)) throw new Error('Missing or unknown platform status for ' + name + ' on ' + target);
        return statusNames[status];
      });
      lines.push('| ' + [quoted(name), kind === 'component' ? 'Component' : 'Model (struct)', ...cells].join(' | ') + ' |');
    }
    lines.push('', '</details>', '');
  }
  if (additional.length) {
    const label = additional.length === 1 ? 'Additional native support component' : 'Additional native support components';
    lines.push('**' + label + '** ' + additional.map(quoted).join(', ') + '.', '');
  }
  return lines;
}

export function generateComponentIndex(root) {
  const json = path => JSON.parse(read(root, path));
  const config = json('project/component-index.json');
  const packageFiles = json('distribution-inventory.json').files;
  const link = projectLinks(root, packageFiles, config.sourceRevision);
  const exported = readPublicExports(root);
  const {status} = readDeliveryStatus(root, exported);
  const {controls, publicCount, total, totals} = status;
  const targets = Object.keys(totals);
  for (const target of targets) {
    if (!Object.hasOwn(targetNames, target)) throw new Error('Unknown component index target: ' + target);
  }
  const families = collectFamilies(root, config, exported, controls);
  const titles = new Map(families.map(([id, family]) => [id, family.title]));
  const directory = [];
  for (const [task, ids] of Object.entries(config.directory)) {
    const links = [];
    for (const id of ids) {
      if (!titles.has(id)) continue;
      const title = titles.get(id);
      links.push('[' + title + '](#' + headingId(title) + ')');
      titles.delete(id);
    }
    if (links.length) directory.push('| ' + task + ' | ' + links.join(' · ') + ' |');
  }
  if (titles.size) throw new Error('Missing component directory entries for ' + [...titles.keys()].join(', '));
  const components = families.flatMap(([, family]) => family.controls).filter(control => control.kind === 'component').length;
  const models = publicCount - components;
  const counts = components + ' components' + (models ? ' and ' + models + (models === 1 ? ' model struct' : ' model structs') : '');
  const lines = [
    '<!-- Generated by node tools/component-index.mjs. -->',
    '# Component index',
    '',
    'Import the names below from ' + quoted('@chrovelleaf') + '. The named Slint entry point covers ' +
      publicCount + ' of ' + total + ' pinned upstream entries through ' + counts + '. ' + link('docs/build.md', 'Build a consumer'),
    '',
    'All family API links open packaged Markdown. The family commands below run from the matching source checkout. External evidence and reference links require a connection.',
    '',
    link('docs/two-files/README.md', 'Build the packaged two-file editor') + ' · ' +
      link('docs/splitter.md', 'Resize a pane with Splitter') + ' · ' +
      link('docs/editor-integration.md', 'Coordinate the tree, tabs and edit target'),
    '',
    link('docs/two-files/updates.md', 'Keep progress and text updates independent') + ' · ' +
      link('docs/two-files/choices.md', 'Choose controls for views and permissions'),
    '',
    link('docs/editor-c03-c05.md', 'Highlight search hits, mask input and show scroll position') + ' · ' +
      link('docs/scroll-indicator.md', 'ScrollIndicator geometry and usage'),
    '',
    '| I want to… | Component families |', '| --- | --- |', ...directory,
    '',
    '**Platform evidence.** Chrovelleaf 0.1.0 supports Windows 11 x64. Linux is Beta, with stock and extended runs on WSLg Wayland and XWayland. ' +
      'Earlier builds ran on private Weston and Xvfb. macOS is unsupported, with earlier Intel and Apple Silicon compile checks only. ' +
      link('docs/build.md', 'Quick start and platform support'),
    '',
    '<details>', '<summary>How to read the platform evidence in each family</summary>', '',
    'Each cell gives the strongest evidence recorded for that import. The verification guide identifies the conditions and scope.', '',
    '| Evidence | What was checked |', '| --- | --- |',
    '| Compared | Compared with the pinned S2 reference under the recorded conditions. |',
    '| Behavior tested | Targeted behavior checks passed. |',
    '| Launched | A native window opened. |',
    '| Compiled | The example compiled for the target. |',
    '| Untested | The coverage matrix has no result for this import on that target. |', '',
    link('docs/platform-gaps.md', 'Platform observations'), '', '</details>',
    '',
  ];
  for (const [id, family] of families) lines.push(...renderFamily(root, link, id, family, targets));
  return lines.join('\n');
}

function main() {
  const {values} = parseArgs({options: {check: {type: 'boolean'}}});
  const output = generateComponentIndex(root);
  if (values.check) {
    if (read(root, destination).replace(/\r\n/g, '\n') !== output) {
      throw new Error(destination + ' is stale. Run node tools/component-index.mjs.');
    }
  } else {
    writeFileSync(resolve(root, destination), output);
  }
  console.log((values.check ? 'Validated ' : 'Generated ') + destination);
}

if (isMain(import.meta)) main();
