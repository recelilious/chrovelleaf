import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const pollIntervalMs = 60_000;
const maxGateAgeMs = 3 * pollIntervalMs;
const thresholds = [80, 60];

export function accountWindows(result) {
  const buckets = Object.entries(result.rateLimitsByLimitId ?? {});
  const snapshots = buckets.length ? buckets : [[result.rateLimits?.limitId ?? 'account', result.rateLimits]];
  const windows = snapshots.flatMap(([id, snapshot]) => ['primary', 'secondary'].flatMap(slot => {
    const window = snapshot?.[slot];
    if (window == null) return [];
    if (!Number.isInteger(window.usedPercent) || window.usedPercent < 0) {
      throw new Error('Invalid app-server quota window');
    }
    const resetMs = window.resetsAt * 1000;
    return [{
      id,
      slot,
      usedPercent: window.usedPercent,
      minutes: window.windowDurationMins ?? null,
      resetAt: Number.isInteger(window.resetsAt) && resetMs > 0 && resetMs <= 8.64e15
        ? new Date(resetMs).toISOString() : null,
    }];
  }));
  if (!windows.length) throw new Error('No app-server quota windows');
  return { windows, ordinaryUsageAllowed: result.ordinaryUsageAllowed ?? null };
}

function gateFor(previous, reading, checkedAt) {
  const maxUsedPercent = reading ? Math.max(...reading.windows.map(window => window.usedPercent)) : null;
  const reason = !reading ? 'unavailable'
    : maxUsedPercent > 80 ? 'threshold'
    : reading.ordinaryUsageAllowed === false ? 'backend'
    : null;
  const pauseSince = reason ? previous?.pauseSince ?? checkedAt : null;
  const recoveredAt = !reason && previous?.paused ? checkedAt : previous?.recoveredAt ?? null;
  const quotaPause = reason ? previous?.quotaPause ?? (reason === 'threshold'
    ? { id: randomUUID(), pausedAt: checkedAt } : null) : null;
  const quotaRecovery = !reason && previous?.quotaPause
    ? { ...previous.quotaPause, recoveredAt: checkedAt } : previous?.quotaRecovery ?? null;
  return { paused: reason !== null, checkedAt, reason, maxUsedPercent, pauseSince, recoveredAt, quotaPause, quotaRecovery };
}

function windowAlerts({ id, slot, minutes, usedPercent, resetAt }) {
  const duration = minutes == null ? `${slot} window` : `${slot} window (${minutes} min)`;
  return thresholds.filter(threshold => usedPercent > threshold).map(threshold => {
    const identity = JSON.stringify([id, slot, resetAt, threshold]);
    const tag = createHash('sha256').update(identity).digest('hex').slice(0, 16);
    return { tag, threshold, usedPercent, window: `${id} ${duration}`, resetAt };
  });
}

export async function readJson(file) {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function atomicWrite(file, content) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export function writeJson(file, value) {
  return atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`);
}

export async function checkGate(local, now = new Date()) {
  const gate = await readJson(join(local, 'quota', 'gate.json'));
  const age = now.getTime() - Date.parse(gate?.checkedAt);
  if (gate?.paused === true) return gate;
  if (gate?.paused === false && age >= 0 && age <= maxGateAgeMs) return gate;
  return { paused: true, checkedAt: gate?.checkedAt ?? null, reason: 'no-fresh-reading' };
}

export async function saveCheckpoint(local, alias, notes, now = new Date()) {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(alias) || alias === 'quota-supervisor' || !notes.trim()) {
    throw new Error('A project chat alias and nonempty resume notes are required');
  }
  await atomicWrite(join(local, 'checkpoints', `${alias}.md`),
    `# ${alias} checkpoint\n\nRecorded ${now.toISOString()}\n\n${notes.trim()}\n`);
}

export async function observe(local, reading, notify, now = new Date()) {
  const gateFile = join(local, 'quota', 'gate.json');
  const alertsFile = join(local, 'quota', 'alerts.json');
  const checkedAt = now.toISOString();
  const previous = await readJson(gateFile);
  const gate = gateFor(previous, reading, checkedAt);
  await writeJson(gateFile, gate);

  if (gate.paused || gate.recoveredAt) {
    const state = gate.paused
      ? `Dispatch closed since ${gate.pauseSince} (${gate.reason}).`
      : `Dispatch reopened at ${gate.recoveredAt}.`;
    await atomicWrite(join(local, 'checkpoints', 'quota-supervisor.md'),
      `# Project quota checkpoint\n\n${state}\n\nResume each project chat from its checkpoint in this directory.\n`);
  }

  const savedLedger = await readJson(alertsFile);
  if (!savedLedger && !reading) return gate;
  const ledger = savedLedger ?? { delivered: {}, pending: {} };
  const alerts = reading?.windows.flatMap(windowAlerts) ?? [];
  for (const alert of alerts) {
    if (!Object.hasOwn(ledger.delivered, alert.tag)) ledger.pending[alert.tag] ??= alert;
  }
  const retentionCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  for (const [tag, resetAt] of Object.entries(ledger.delivered)) {
    if (resetAt && resetAt < retentionCutoff && !alerts.some(alert => alert.tag === tag)) delete ledger.delivered[tag];
  }
  await writeJson(alertsFile, ledger);
  for (const [tag, alert] of Object.entries(ledger.pending)) {
    try {
      await notify(alert);
    } catch {
      // Retain the original alert and retry on the next successful quota read.
      continue;
    }
    ledger.delivered[tag] = alert.resetAt;
    delete ledger.pending[tag];
    await writeJson(alertsFile, ledger);
  }
  return gate;
}
