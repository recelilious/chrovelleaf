import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const schedule = JSON.parse(readFileSync(new URL('../project/schedule.json', import.meta.url)));
const projectUrl = new URL(schedule.project);
const [, owner, projectNumber] = /^\/users\/([^/]+)\/projects\/(\d+)(?:\/views\/\d+)?\/?$/.exec(projectUrl.pathname) ?? [];
if (projectUrl.origin !== 'https://github.com' || !owner || schedule.repo.split('/')[0] !== owner) {
  throw new Error('Expected the repository owner’s GitHub user project.');
}
const apply = process.argv.length === 3 && process.argv[2] === '--apply';
if (!apply && process.argv.length !== 2) throw new Error('Usage: node tools/sync-board.mjs [--apply]');
const projectArgs = [projectNumber, '--owner', owner];
const fields = ['Owner chat', 'Issue dependencies', 'Acceptance', 'Implementation PR'];
const byId = new Map(schedule.tasks.map(task => [task.id, task]));
const scheduledIssues = new Set();
for (const {issue} of schedule.tasks) {
  if (scheduledIssues.has(issue)) throw new Error('Multiple tasks would overwrite the same project card for #' + issue);
  scheduledIssues.add(issue);
}

function gh(args, input) {
  return JSON.parse(execFileSync('gh', args, {encoding: 'utf8', input, maxBuffer: 8 * 1024 * 1024}));
}

const project = gh(['project', 'view', ...projectArgs, '--format', 'json']);
const currentFields = gh(['project', 'field-list', ...projectArgs, '--limit', '100', '--format', 'json']).fields;
const fieldIds = new Map(currentFields.map(field => [field.name, field.id]));
const missingFields = fields.filter(field => !fieldIds.has(field));
for (const name of missingFields) {
  if (apply) {
    const field = gh(['project', 'field-create', ...projectArgs, '--name', name, '--data-type', 'TEXT', '--format', 'json']);
    fieldIds.set(name, field.id);
  }
}

const board = gh(['project', 'item-list', ...projectArgs, '--limit', '1000', '--format', 'json']);
if (board.totalCount > board.items.length) throw new Error('The board response is incomplete.');
const items = new Map(board.items.filter(item => item.content.type === 'Issue' && item.content.repository === schedule.repo)
  .map(item => [item.content.number, item]));
const unscheduled = [...items.keys()].filter(number => !scheduledIssues.has(number));
if (unscheduled.length) {
  console.error('Project issues missing from project/schedule.json: ' + unscheduled.map(n => '#' + n).join(', '));
  process.exitCode = 1;
}
const changes = [];
for (const task of schedule.tasks) {
  const item = items.get(task.issue);
  if (!item) throw new Error('Add issue #' + task.issue + ' to the project before syncing its fields.');
  const values = [
    task.owner ?? '',
    task.needs.map(id => {
      const dependency = byId.get(id);
      if (!dependency) throw new Error('Unknown dependency ' + id + ' for ' + task.id);
      return '#' + dependency.issue;
    }).join(', '),
    task.acceptance,
    task.pr ? 'https://github.com/' + schedule.repo + '/pull/' + task.pr : '',
  ];
  const current = new Map(Object.entries(item).map(([key, value]) => [key.toLowerCase(), value]));
  for (const [index, field] of fields.entries()) {
    const value = values[index];
    if ((current.get(field.toLowerCase()) ?? '') !== value) {
      changes.push({itemId: item.id, fieldId: fieldIds.get(field), value});
    }
  }
}
console.log(schedule.tasks.length + ' scheduled issues, ' + missingFields.length + ' missing columns, ' +
  changes.length + ' field changes' + (apply ? ' to apply.' : '.'));
if (!apply && (missingFields.length || changes.length)) process.exitCode = 1;

if (apply) {
  // A bounded batch fits the API limit. A fresh read on retry skips updates already applied.
  for (let start = 0; start < changes.length; start += 4) {
    const variables = {};
    const declarations = [];
    const mutations = [];
    for (const [i, {itemId, fieldId, value}] of changes.slice(start, start + 4).entries()) {
      const operation = value ? 'updateProjectV2ItemFieldValue' : 'clearProjectV2ItemFieldValue';
      const type = value ? 'UpdateProjectV2ItemFieldValueInput' : 'ClearProjectV2ItemFieldValueInput';
      variables['v' + i] = {projectId: project.id, itemId, fieldId, ...(value && {value: {text: value}})};
      declarations.push('$v' + i + ':' + type + '!');
      mutations.push('m' + i + ':' + operation + '(input:$v' + i + '){projectV2Item{id}}');
    }
    const query = 'mutation(' + declarations.join(',') + '){' + mutations.join(' ') + '}';
    for (let attempt = 1; ; attempt++) {
      try {
        gh(['api', 'graphql', '--input', '-'], JSON.stringify({query, variables}));
        break;
      } catch (error) {
        if (attempt === 3 || !/HTTP (502|503|504)/.test(String(error.stderr))) throw error;
        await delay(attempt * 2000);
      }
    }
  }
}
