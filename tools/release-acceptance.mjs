import {execFileSync} from 'node:child_process';
import {readFileSync, statSync, writeFileSync} from 'node:fs';
import {resolve, posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isMain} from './is-main.mjs';
import {parseArgs} from 'node:util';
import {readDeliveryStatus, readPublicExports} from './delivery-status.mjs';
import {headingId} from './component-index.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const outputPath = 'docs/release-acceptance.md';
const repository = 'https://github.com/recelilious/chrovelleaf';
const targets = {
  'windows-winit': 'Windows',
  'linux-wslg-wayland': 'WSLg Wayland',
  'linux-wslg-xwayland': 'WSLg XWayland',
  'macos-winit': 'macOS',
  'linux-native-wayland': 'Native Linux Wayland',
  'linux-native-x11': 'Native Linux X11',
};
const areas = new Set(['visual', 'input', 'accessibility', 'motion', 'performance', 'runtime']);
const labels = {untested: 'Untested', compiled: 'Compiled', launched: 'Launched', 'behavior-tested': 'Behavior tested', compared: 'Compared'};
const isReference = value => /^(?:docs|research|reference|tools)\/[\w./-]+(?:#[\w-]+)?$/.test(value);
const read = (root, path) => readFileSync(resolve(root, path), 'utf8');
const code = text => '`' + text + '`';
const relativeLink = reference => {
  const [path, anchor] = reference.split('#');
  return posix.relative('docs', path) + (anchor ? '#' + anchor : '');
};
const markdownLink = (label, reference) => '[' + label + '](' + relativeLink(reference) + ')';

export function verifyReference(root, reference) {
  if (typeof reference !== 'string') throw new Error('Missing acceptance reference');
  const [path, anchor, extra] = reference.split('#');
  if (extra !== undefined || !isReference(reference) || posix.normalize(path) !== path ||
      !statSync(resolve(root, path), {throwIfNoEntry: false})?.isFile()) {
    throw new Error('Missing or invalid acceptance reference: ' + reference);
  }
  if (anchor) {
    const headings = [...read(root, path).matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, title]) => headingId(title));
    if (!headings.includes(anchor)) throw new Error('Missing acceptance heading: ' + reference);
  }
}

export function buildReleaseAcceptance(root, plan = JSON.parse(read(root, 'research/release-acceptance.json'))) {
  const json = path => JSON.parse(read(root, path));
  const exported = readPublicExports(root);
  const {status: delivery} = readDeliveryStatus(root, exported);
  const seenReferences = new Set();
  function verifyLink(reference) {
    if (!seenReferences.has(reference)) {
      verifyReference(root, reference);
      seenReferences.add(reference);
    }
  }

  const baseline = json('research/exports.json').filter(entry => entry.kind === 'component-or-part');
  const names = baseline.map(entry => entry.name).sort();
  const delivered = delivery.controls.filter(entry => entry.exported).map(entry => entry.name).sort();
  if (new Set(names).size !== names.length || JSON.stringify(names) !== JSON.stringify(delivered) ||
      delivery.total !== names.length) {
    throw new Error('Acceptance index requires an exact match between the upstream inventory, coverage and public exports');
  }
  const matrix = new Map(json('research/coverage.json').records.map(record => [record.name, record]));
  const familyGuides = json('project/component-index.json').families;
  const familyIds = new Set(delivery.controls.map(record => record.family));
  if (familyIds.size !== Object.keys(plan.families).length || [...familyIds].some(id => !Object.hasOwn(plan.families, id))) {
    throw new Error('Acceptance family assignments differ from delivery status');
  }

  const platformIds = Object.keys(delivery.totals);
  if (platformIds.length !== Object.keys(targets).length || platformIds.some(id => !Object.hasOwn(targets, id))) {
    throw new Error('Acceptance targets differ from the coverage matrix');
  }
  const available = new Set(plan.availableTargets);
  if (!available.size || plan.availableTargets.length !== available.size ||
      [...available].some(id => !platformIds.includes(id))) {
    throw new Error('Invalid available host targets');
  }

  const gapIds = new Set();
  const gapHeadings = new Set();
  function checkGap(gap, members, defaultSource, defaultTargets) {
    const {id, title, areas: dimensions, observed, remaining, check, entries = members, targets: platforms = defaultTargets,
      issues = [10], source = defaultSource} = gap;
    if (!/^[a-z0-9-]+$/.test(id) || gapIds.has(id) || !title || gapHeadings.has(headingId(title)) || !remaining || !check ||
        !dimensions?.length || dimensions.some(area => !areas.has(area)) ||
        (observed !== undefined && (typeof observed !== 'string' || !observed.trim()))) {
      throw new Error('Invalid or repeated acceptance gap: ' + id);
    }
    gapIds.add(id);
    gapHeadings.add(headingId(title));
    if (!entries.length || new Set(entries).size !== entries.length || entries.some(name => !members.includes(name))) {
      throw new Error('Invalid public entries for acceptance gap: ' + id);
    }
    if (!platforms.length || platforms.some(target => !platformIds.includes(target)) ||
        new Set(platforms).size !== platforms.length || !issues.length ||
        issues.some(number => !Number.isInteger(number) || !Object.hasOwn(plan.openIssues, number))) {
      throw new Error('Invalid host targets or issue references for acceptance gap: ' + id);
    }
    verifyLink(source);
    return {id, title, areas: dimensions, ...(observed ? {observed} : {}), remaining, check, entries, targets: platforms, issues, source};
  }

  const shared = plan.shared.map(gap => checkGap(gap, names, undefined, []));
  const physical = platformIds.filter(target => !available.has(target));
  const hostClass = gap => gap.targets.every(target => available.has(target)) ? 'available' : 'physical';
  if (shared.some(gap => gap.targets.some(target => available.has(target)) &&
      gap.targets.some(target => !available.has(target))) ||
      physical.some(target => !shared.some(gap => gap.targets.includes(target) && gap.entries.length === names.length))) {
    throw new Error('Keep available-host gaps and physical-host gaps distinct and cover every physical target');
  }

  const families = [...familyIds].sort().map(id => {
    const members = delivery.controls.filter(record => record.family === id);
    const memberNames = members.map(record => record.name);
    const {title, api, verification, differences, example} = familyGuides[id];
    const guides = {api: 'docs/' + api, verification: 'docs/' + verification, differences: 'docs/' + differences};
    Object.values(guides).forEach(verifyLink);
    const manifest = 'examples/' + example.fixture + '/Cargo.toml';
    if (!statSync(resolve(root, manifest), {throwIfNoEntry: false})?.isFile()) throw new Error('Missing family example: ' + manifest);
    const exampleCommand = ['cargo', 'run', '--locked', '--manifest-path', manifest, ...(example.args ?? [])].join(' ');
    const gaps = plan.families[id].map(gap => checkGap(gap, memberNames, guides.differences, plan.availableTargets));
    if (gaps.some(gap => hostClass(gap) !== 'available')) throw new Error('Use the shared physical-host section for ' + id);
    const records = members.map(({name, verification}) => {
      const applicable = gaps.filter(gap => gap.entries.includes(name));
      if (!applicable.length) throw new Error('No remaining family check recorded for ' + name);
      for (const target of platformIds) {
        const cell = verification[target];
        if (!cell || !Object.hasOwn(labels, cell.status) || !Array.isArray(cell.evidence) ||
            cell.evidence.some(item => typeof item !== 'string' || !item.trim())) {
          throw new Error('Invalid scoped evidence for ' + name + ' on ' + target);
        }
        const references = cell.evidence.filter(isReference);
        for (const reference of references) verifyLink(reference);
        if (cell.status !== 'untested' && !references.length) throw new Error('Missing scoped evidence link for ' + name + ' on ' + target);
      }
      return {name, slintSource: exported.get(name), verification,
        inheritedBehavior: matrix.get(name).inheritedBehavior, gaps: applicable.map(gap => gap.id),
        sharedGaps: shared.filter(gap => gap.entries.includes(name)).map(gap => gap.id)};
    });
    return {id, title, issue: members[0].issue, guides, exampleCommand, records, gaps};
  });
  const referenced = new Set([...shared, ...families.flatMap(family => family.gaps)].flatMap(gap => gap.issues));
  for (const number of Object.keys(plan.openIssues)) {
    if (!referenced.has(Number(number))) throw new Error('No acceptance check references issue #' + number);
  }
  return {reviewedOn: plan.reviewedOn, count: names.length, availableTargets: plan.availableTargets, physicalTargets: physical, openIssues: plan.openIssues,
    totals: delivery.totals, families, availableGaps: shared.filter(gap => hostClass(gap) === 'available'),
    physicalGaps: shared.filter(gap => hostClass(gap) === 'physical')};
}

export function renderReleaseAcceptance(index) {
  const formatIssue = number => '[#' + number + '](' + repository + '/issues/' + number + ')';
  const cite = new Map();
  const evidenceLinks = cell => [...new Set(cell.evidence.filter(isReference))].map(ref => {
    if (!cite.has(ref)) cite.set(ref, cite.size + 1);
    const number = cite.get(ref);
    return '[' + number + '][evidence-' + number + ']';
  }).join(' ');
  const gapLink = gap => '[' + gap.title + '](#' + headingId(gap.title) + ')';
  const gapLines = (gap, showEntries) => [
    '### ' + gap.title, '',
    ...(gap.observed ? ['**Recorded evidence** ' + gap.observed, ''] : []),
    gap.remaining, '',
    '**Reproduce** ' + gap.check, '',
    ...(showEntries ? ['**Entries** ' + gap.entries.map(code).join(', ') + '.', ''] : []),
    '**Areas** ' + gap.areas.join(', ') + '. **Targets** ' + gap.targets.map(id => targets[id]).join(', ') + '. ' +
      markdownLink('Source and limits', gap.source) + ' · ' + gap.issues.map(formatIssue).join(' · '), '',
  ];
  const familyCheckCount = index.families.reduce((count, family) => count + family.gaps.length, 0);
  const sharedCheckCount = index.availableGaps.length + index.physicalGaps.length;
  const lines = [
    '<!-- Generated by node tools/release-acceptance.mjs. -->',
    '# Release acceptance index', '',
    'This source checkout guide indexes evidence for ' + index.count + ' pinned import names across ' + index.families.length + ' families. ' +
      'The ' + familyCheckCount + ' family checks and ' + sharedCheckCount + ' shared checks are reused across the applicable import rows. ' +
      'Each platform cell records the strongest result for the states and conditions in its linked evidence.', '',
    'Run ' + code('node tools/release-acceptance.mjs --json') + ' for the original per-target evidence arrays, case notes and inherited behavior research. ' +
      'Run the family example commands from the repository root of a source checkout. Follow the linked verification guides for pinned inputs, targeted checks and receipt collection.', '',
    '[Consumer component index](components.md) · [Candidate archive and full API smoke](release-verification.md) · [Desktop test setup](desktop-tests.md) · [Acceptance index issue](https://github.com/recelilious/chrovelleaf/issues/166)', '',
    '## Runtime evidence by target', '',
    '| Target | Compared | Behavior tested | Launched | Compiled | Untested |', '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...[...index.availableTargets, ...index.physicalTargets].map(id =>
      '| ' + [targets[id], ...['compared', 'behavior-tested', 'launched', 'compiled', 'untested'].map(key => index.totals[id][key] ?? 0)].join(' | ') + ' |'),
    '',
    '## Work on available hosts', '',
    'The Windows and Fedora WSLg columns refer to distinct runtime paths. The family rows attach their remaining checks. ' +
      'Use the Windows desktop lock for foreground input, and the Fedora queue for builds and Wayland/XWayland launches.', '',
    ...index.availableGaps.flatMap(gap => gapLines(gap, false)),
    '## Physical macOS and Linux desktops', '',
    'These checks apply to every import through the packaged consumer and its family fixtures. Run the visual and semantic probes on applicable components. ' +
      'Exercise model structs through their consuming views. Apple target checks, projected WSLg and private Weston/Xvfb have separate receipts.', '',
    ...index.physicalGaps.flatMap(gap => gapLines(gap, false)),
    '## Family acceptance', '',
    ...index.families.map(({title}) => '- [' + title + '](#' + headingId(title) + ')'), '',
  ];
  for (const family of index.families) {
    const {title, issue, guides, records, gaps, exampleCommand} = family;
    lines.push('## ' + title, '', markdownLink('Family API', guides.api) + ' · ' +
      markdownLink('Verification guide', guides.verification) + ' · ' + markdownLink('Known differences', guides.differences) +
      ' · ' + formatIssue(issue) + (Object.hasOwn(index.openIssues, issue) ? ' (open family issue)' : ' (family issue)'), '',
      'Run the example with ' + code(exampleCommand) + '.', '',
      '| Import | ' + index.availableTargets.map(id => targets[id]).join(' | ') + ' | Remaining family checks |',
      '| --- |' + ' --- |'.repeat(index.availableTargets.length + 1));
    for (const record of records) {
      const cells = index.availableTargets.map(id => {
        const cell = record.verification[id];
        return [labels[cell.status], evidenceLinks(cell)].filter(Boolean).join(' ');
      });
      lines.push('| ' + [code(record.name), ...cells, gaps.filter(gap => record.gaps.includes(gap.id)).map(gapLink).join(', ')].join(' | ') + ' |');
    }
    lines.push('', ...gaps.flatMap(gap => gapLines(gap, gap.entries.length !== records.length)));
  }
  lines.push('## Related issues', '',
    ...Object.entries(index.openIssues).map(([number, title]) => '- ' + title + ' ' + formatIssue(number)),
    '', 'Issue links reflect the ' + index.reviewedOn + ' acceptance review. ' +
      'Run `node tools/release-acceptance.mjs --check --github` with an authenticated GitHub CLI to check for changes to scheduled issues.', '');
  for (const [reference, number] of cite) lines.push('[evidence-' + number + ']: ' + relativeLink(reference));
  return lines.join('\n') + '\n';
}

export function checkOpenIssues(index, tasks, githubItems) {
  const listed = new Set(Object.keys(index.openIssues).map(Number));
  const scheduled = new Set(tasks.map(task => task.issue));
  // The repository issues endpoint also returns pull requests.
  const open = new Set(githubItems.filter(item => !item.pull_request && item.state === 'open')
    .map(item => item.number));
  const stale = [...listed].filter(number => !open.has(number));
  const missing = [...open].filter(number => scheduled.has(number) && !listed.has(number));
  if (stale.length || missing.length) {
    throw new Error('Review acceptance issues. No longer open: ' + (stale.join(', ') || 'none') +
      '. Missing scheduled issues: ' + (missing.join(', ') || 'none'));
  }
}

function main() {
  const {values} = parseArgs({options: {check: {type: 'boolean'}, json: {type: 'boolean'}, github: {type: 'boolean'}}});
  if (values.check && values.json) throw new Error('Choose --check or --json');
  if (values.github && !values.check) throw new Error('Use --github with --check');
  const index = buildReleaseAcceptance(checkout);
  if (values.json) {
    console.log(JSON.stringify(index, null, 2));
    return;
  }
  const output = renderReleaseAcceptance(index);
  if (values.check) {
    if (read(checkout, outputPath).replace(/\r\n/g, '\n') !== output) {
      throw new Error(outputPath + ' is stale. Run node tools/release-acceptance.mjs.');
    }
    if (values.github) {
      const pages = JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp',
        'repos' + new URL(repository).pathname + '/issues?state=open&per_page=100'], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024}));
      checkOpenIssues(index, JSON.parse(read(checkout, 'project/schedule.json')).tasks, pages.flat());
      console.log('Verified ' + Object.keys(index.openIssues).length + ' open issues on GitHub.');
    }
  } else {
    writeFileSync(resolve(checkout, outputPath), output);
  }
  console.log((values.check ? 'Validated ' : 'Generated ') + index.count + ' release acceptance records.');
}

if (isMain(import.meta)) main();
