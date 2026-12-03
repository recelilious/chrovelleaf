import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export const pollIntervalMs = 60_000;
const maxGateAgeMs = 3 * pollIntervalMs;
const thresholds = [80, 60];
const resetJitterMs = 30_000;
const sharingBudgetMs = 1_000;
const sharingErrors = new Set(['EPERM', 'EACCES', 'EBUSY']);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const gateBlockFile = local => join(local, 'quota', 'gate-write-block.json');

export function accountWindows(result) {
  const buckets = Object.entries(result.rateLimitsByLimitId ?? {});
  const snapshots = buckets.length ? buckets : [[result.rateLimits?.limitId ?? 'account', result.rateLimits]];
  const windows = snapshots.flatMap(([id, snapshot]) => ['primary', 'secondary'].flatMap(slot => {
    const window = snapshot?.[slot];
    if (!Number.isSafeInteger(window?.usedPercent) || window.usedPercent < 0) return [];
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
  if (!windows.length) throw new Error('No valid app-server quota windows');
  const accountKey = typeof result.accountId === 'string' && result.accountId
    ? digest(['account', result.accountId]) : null;
  return { accountKey, windows, ordinaryUsageAllowed: result.ordinaryUsageAllowed ?? null };
}

function highestWindow(windows) {
  return windows.reduce((best, window) => {
    if (!best || window.usedPercent > best.usedPercent) return window;
    if (window.usedPercent < best.usedPercent) return best;
    if (window.id < best.id || (window.id === best.id && window.slot < best.slot)) return window;
    return best;
  }, null);
}

function gateFor(previous, reading, winner, checkedAt) {
  const maxUsedPercent = winner?.usedPercent ?? null;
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
  // An unreadable account cannot clear an earlier threshold or backend decision.
  const blockingReason = reason === 'unavailable'
    ? previous?.blockingReason ?? (['threshold', 'backend'].includes(previous?.reason) ? previous.reason : null)
    : reason;
  return { paused: reason !== null, checkedAt, reason, maxUsedPercent, pauseSince, recoveredAt, quotaPause, quotaRecovery, blockingReason };
}

function withinResetWindow(observedReset, savedReset, now) {
  if (!savedReset) return true;
  const anchor = Date.parse(savedReset);
  return observedReset ? Math.abs(Date.parse(observedReset) - anchor) <= resetJitterMs
    : anchor >= now.getTime() - resetJitterMs;
}

function savedReset(stored) {
  if (!stored || typeof stored !== 'object') return stored;
  return stored.windowKey ? stored.windowResetAt : stored.resetAt;
}

function windowScope(accountKey, window, threshold) {
  return { accountKey, windowKey: digest([window.id, window.slot, threshold]) };
}

function matchesScope(tag, stored, window, threshold, scope) {
  if (stored?.windowKey) {
    return stored.windowKey === scope.windowKey && (stored.accountKey == null || stored.accountKey === scope.accountKey);
  }
  // Legacy delivered entries only contain the reset timestamp (or null). Check each
  // key against its own saved reset and the candidate identity before claiming it.
  return tag === digest([window.id, window.slot, savedReset(stored), threshold]).slice(0, 16);
}

function matchingEntries(entries, window, threshold, scope, now) {
  return Object.entries(entries).flatMap(([tag, stored]) => {
    const anchor = savedReset(stored);
    if (!matchesScope(tag, stored, window, threshold, scope) || !withinResetWindow(window.resetAt, anchor, now)) return [];
    return [[tag, { ...scope, windowResetAt: anchor ?? window.resetAt }]];
  });
}

function expirePending(ledger, windows, winner, now) {
  for (const [tag, alert] of Object.entries({ ...ledger.held, ...ledger.pending })) {
    const { threshold } = alert;
    const window = windows.find(candidate => matchesScope(tag, alert, candidate, threshold,
      windowScope(ledger.accountKey, candidate, threshold)));
    const anchor = savedReset(alert);
    const expired = window ? !withinResetWindow(window.resetAt, anchor, now)
      : winner.usedPercent <= threshold || Date.parse(anchor) < now.getTime() - resetJitterMs;
    if (expired || (alert.accountKey != null && alert.accountKey !== ledger.accountKey)) {
      delete ledger.pending[tag];
      delete ledger.held[tag];
    } else if (window?.usedPercent <= threshold) {
      // A later breach in this same cycle can reuse the tag if Windows already saw it.
      ledger.held[tag] = alert;
      delete ledger.pending[tag];
    }
  }
}

function stageWindowAlerts(ledger, accountKey, window, now) {
  const { id, slot, minutes, usedPercent, resetAt } = window;
  const activeReceipts = new Set();
  const eligible = [];
  for (const threshold of thresholds) {
    const scope = windowScope(accountKey, window, threshold);
    const delivered = matchingEntries(ledger.delivered, window, threshold, scope, now);
    const pending = matchingEntries({ ...ledger.pending, ...ledger.held }, window, threshold, scope, now);
    for (const [tag, record] of delivered) {
      ledger.delivered[tag] = record;
      activeReceipts.add(tag);
    }

    if (!delivered.length && usedPercent <= threshold) continue;
    if (!delivered.length) {
      // Keep the first persisted tag, which Windows may have received before a crash.
      const [savedTag, identity] = pending.shift() ?? [];
      const prior = savedTag ? ledger.pending[savedTag] ?? ledger.held[savedTag] : null;
      let tag = savedTag;
      let salt = 0;
      while (!tag) {
        tag = digest([accountKey, scope.windowKey, resetAt, salt++]).slice(0, 16);
        if (Object.hasOwn(ledger.pending, tag) || Object.hasOwn(ledger.delivered, tag)
            || Object.hasOwn(ledger.held, tag)) tag = null;
      }
      const duration = minutes == null ? `${slot} window` : `${slot} window (${minutes} min)`;
      ledger.pending[tag] = { tag, threshold, usedPercent, window: `${id} ${duration}`,
        resetAt: prior?.resetAt ?? resetAt, ...scope, windowResetAt: identity?.windowResetAt ?? resetAt };
      delete ledger.held[tag];
      eligible.push(tag);
    }
    for (const [tag] of pending) {
      delete ledger.pending[tag];
      delete ledger.held[tag];
    }
  }
  return { activeReceipts, eligible };
}

export async function readJson(file) {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export function isSharingConflict(error) {
  return process.platform === 'win32' && (sharingErrors.has(error?.code) ||
    (error instanceof AggregateError && error.errors.length > 0 && error.errors.every(isSharingConflict)));
}

async function retrySharing(operation, onFirstConflict) {
  let deadline;
  let backoff = 25;
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (!isSharingConflict(error)) throw error;
      if (deadline === undefined) {
        deadline = performance.now() + sharingBudgetMs;
        await onFirstConflict?.();
      }
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw error;
      await delay(Math.min(backoff, remaining));
      if (performance.now() >= deadline) throw error;
      backoff = Math.min(200, backoff * 2);
    }
  }
}

async function atomicWrite(file, content, onFirstConflict) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: 'wx', flush: true });
    await retrySharing(() => rename(temporary, file), onFirstConflict);
  } catch (error) {
    await retrySharing(() => rm(temporary, { force: true })).catch(() => {});
    throw error;
  }
}

export function writeJson(file, value, onFirstConflict) {
  return atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`, onFirstConflict);
}

async function blockGate(local, gate, error) {
  try {
    await writeJson(gateBlockFile(local), { ...gate, paused: true, reason: gate.reason ?? 'unavailable',
      pauseSince: gate.pauseSince ?? gate.checkedAt });
  } catch (blockError) {
    if (!error) throw blockError;
    throw new AggregateError([error, blockError], 'Could not publish or close the project quota gate');
  }
}

async function writeGate(local, gate) {
  const marker = gateBlockFile(local);
  let blocked = false;
  async function keepClosed() {
    await blockGate(local, gate);
    blocked = true;
  }

  try {
    await writeJson(join(local, 'quota', 'gate.json'), gate, keepClosed);
  } catch (error) {
    if (!blocked) await blockGate(local, gate, error);
    throw error;
  }
  await retrySharing(() => rm(marker, { force: true }));
}

export async function checkGate(local, now = new Date()) {
  const block = await readJson(gateBlockFile(local));
  if (block) return { ...block, paused: true };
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
  const winner = reading ? highestWindow(reading.windows) : null;
  let previous;
  try {
    previous = await readJson(gateBlockFile(local)) ?? await readJson(gateFile);
  } catch (error) {
    await blockGate(local, gateFor(null, reading, winner, checkedAt), error);
    throw error;
  }
  const gate = gateFor(previous, reading, winner, checkedAt);
  await writeGate(local, gate);

  if (gate.paused || gate.recoveredAt) {
    const state = gate.paused
      ? `Dispatch closed since ${gate.pauseSince} (${gate.reason}).`
      : `Dispatch reopened at ${gate.recoveredAt}.`;
    await atomicWrite(join(local, 'checkpoints', 'quota-supervisor.md'),
      `# Project quota checkpoint\n\n${state}\n\nResume each project chat from its checkpoint in this directory.\n`);
  }

  if (!winner) return gate;
  const ledger = await readJson(alertsFile) ?? { delivered: {}, pending: {} };
  ledger.held ??= {};
  ledger.accountKey = reading.accountKey ?? ledger.accountKey ?? null;
  expirePending(ledger, reading.windows, winner, now);
  const { activeReceipts, eligible } = stageWindowAlerts(ledger, ledger.accountKey, winner, now);
  const retentionCutoff = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  for (const [tag, record] of Object.entries(ledger.delivered)) {
    if (Date.parse(savedReset(record)) < retentionCutoff && !activeReceipts.has(tag)) delete ledger.delivered[tag];
  }
  await writeJson(alertsFile, ledger);
  for (const tag of eligible) {
    const alert = ledger.pending[tag];
    try {
      await notify(alert);
    } catch {
      // Retain the tag for the next qualifying reading of this window.
      continue;
    }
    const { accountKey, windowKey, windowResetAt } = alert;
    ledger.delivered[tag] = { accountKey, windowKey, windowResetAt };
    delete ledger.pending[tag];
    await writeJson(alertsFile, ledger);
  }
  return gate;
}
