import { link } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkGate, readJson, saveCheckpoint, writeJson } from './policy.mjs';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const checkpoint = '.project-local/checkpoints/root.md';

function paths(local, id) {
  if (!uuid.test(id)) throw new Error('Invalid quota pause identifier');
  const directory = join(local, 'quota', 'recovery', id);
  return { request: join(directory, 'root-wait.json'), inbox: join(directory, 'root-inbox.json'),
    receipt: join(directory, 'root-claimed.json') };
}

async function activeRoot(project, local, taskId) {
  const [map, schedule] = await Promise.all([
    readJson(join(local, 'chat-map.json')),
    readJson(join(project, 'project', 'schedule.json')),
  ]);
  if (!uuid.test(map?.root) || !schedule?.chats?.some(chat => chat.alias === 'root')) return null;
  return schedule.tasks?.some(task => task.id === taskId && task.owner === 'root'
    && ['in-progress', 'paused'].includes(task.status)) ? map.root : null;
}

export async function publishRootRecovery(project, local, gate) {
  if (gate.paused || !gate.quotaRecovery) return;
  const { request, inbox } = paths(local, gate.quotaRecovery.id);
  if (await readJson(inbox)) return;
  const wait = await readJson(request);
  if (!wait || wait.root !== await activeRoot(project, local, wait.task)) return;
  await writeJson(inbox, { ...gate.quotaRecovery, task: wait.task, checkpoint });
}

export async function waitForRootRecovery(project, local, task, notes, interval = 2_000) {
  const root = await activeRoot(project, local, task);
  if (!root) throw new Error('Recovery requires a registered root and an active root-owned task');
  const initial = await checkGate(local);
  const event = initial.quotaPause ?? initial.quotaRecovery;
  if (!event) throw new Error('There is no quota pause available to wait on');
  const { request, inbox, receipt } = paths(local, event.id);
  if (await readJson(receipt)) throw new Error('This recovery was already claimed');
  const existing = await readJson(request);
  if (existing && (existing.root !== root || existing.task !== task)) {
    throw new Error('A different root wait owns this pause');
  }
  if (!existing) {
    if (!initial.paused || !initial.quotaPause) throw new Error('This quota pause has already ended');
    await saveCheckpoint(local, 'root', notes);
    await writeJson(request, { root, task });
  }

  for (;;) {
    if (root !== await activeRoot(project, local, task)) throw new Error('The root wait is no longer eligible');
    const gate = await checkGate(local);
    const observed = gate.quotaPause ?? gate.quotaRecovery;
    if (observed && observed.id !== event.id) throw new Error('A newer quota pause superseded this wait');
    const message = await readJson(inbox);
    if (message && !gate.paused && gate.quotaRecovery?.id === event.id) {
      try {
        await link(inbox, receipt);
      } catch (error) {
        if (error.code === 'EEXIST') throw new Error('This recovery was already claimed');
        throw error;
      }
      return message;
    }
    await delay(interval);
  }
}
