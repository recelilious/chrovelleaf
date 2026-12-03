import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

const version = 1;
const runId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = value => createHash('sha256').update(value).digest('hex');
const host = hash(hostname());
const retryWait = new Int32Array(new SharedArrayBuffer(4));

function replaceReceipt(temporary, file) {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(temporary, file);
      return;
    } catch (error) {
      if (attempt === 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      // Windows readers or filesystem scanners can briefly prevent an atomic replacement.
      Atomics.wait(retryWait, 0, 0, 10 * (attempt + 1));
    }
  }
}

function writeAtomic(file, data, initial = false) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, data, { flag: 'wx', mode: 0o600, flush: true });
    if (initial) linkSync(temporary, file);
    else replaceReceipt(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function readKey(file, create) {
  try {
    const key = readFileSync(file);
    if (key.length !== 32) throw new Error('Invalid local CI receipt key');
    return key;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (!create) throw new Error('The local CI receipt key is unavailable');
    try {
      writeAtomic(file, randomBytes(32), true);
    } catch (race) {
      if (race.code !== 'EEXIST') throw race;
    }
    return readKey(file, false);
  }
}

function isAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

export function receiptStore(directory, commit, platform, arch, checks) {
  const dir = join(directory, commit);
  const keyFile = join(directory, 'receipt-key');
  const scope = { version, commit, platform, arch, planHash: hash(JSON.stringify(checks)) };
  const file = id => join(dir, `${id}.json`);
  let key;
  const signature = (value, create = false) => {
    key ??= readKey(keyFile, create);
    return createHmac('sha256', key).update(JSON.stringify(value)).digest();
  };

  function save(evidence, initial = false) {
    const tag = signature(evidence, initial).toString('hex');
    writeAtomic(file(evidence.id), `${JSON.stringify({ ...evidence, signature: tag }, null, 2)}\n`, initial);
  }

  return {
    save,
    start(source, resumable) {
      mkdirSync(dir, { recursive: true });
      const evidence = { ...scope, id: randomUUID(), started: new Date().toISOString(),
        owner: { host, pid: process.pid }, status: 'running', resumable,
        resumedFrom: source?.id ?? null, checks: source?.checks ?? [], active: null };
      save(evidence, true);
      return evidence;
    },
    load(id) {
      if (!runId.test(id)) throw new Error('Expected a local CI run ID');
      let parsed;
      try {
        parsed = JSON.parse(readFileSync(file(id), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') throw new Error('No receipt for this run at the current commit');
        if (error instanceof SyntaxError) throw new Error('Invalid local CI receipt');
        throw error;
      }
      const { signature: tag, ...evidence } = parsed ?? {};
      if (!/^[0-9a-f]{64}$/.test(tag) || !timingSafeEqual(Buffer.from(tag, 'hex'), signature(evidence))) {
        throw new Error('Local CI receipt authentication failed');
      }
      if (evidence.id !== id || Object.entries(scope).some(([key, value]) => evidence[key] !== value)) {
        throw new Error('Local CI receipt does not match the current commit, platform or ordered checks');
      }
      if (evidence.resumable !== true) throw new Error('The original run did not remain on a clean commit');
      if (!['running', 'verified', 'failed', 'paused'].includes(evidence.status)) {
        throw new Error('The local CI run is not resumable');
      }
      if (!Array.isArray(evidence.checks) || evidence.checks.length > checks.length ||
          !evidence.checks.every((record, index) => {
            const check = checks[index];
            if (record?.index !== index || record.name !== check.name) return false;
            if (check.platform && check.platform !== platform) {
              return record.result === 'other-platform' && record.platform === check.platform;
            }
            return record.result === 'passed' && Number.isFinite(record.elapsedMs) && record.elapsedMs >= 0;
          })) throw new Error('Local CI receipt does not contain a complete ordered prefix');
      if (evidence.active !== null) {
        const check = checks[evidence.checks.length];
        if (!check || (check.platform && check.platform !== platform) || evidence.active?.index !== evidence.checks.length ||
            evidence.active.name !== check.name || !['running', 'failed'].includes(evidence.active.result)) {
          throw new Error('Local CI receipt has an incompatible unfinished check');
        }
      }
      if (evidence.status === 'verified' && (evidence.active || evidence.checks.length !== checks.length)) {
        throw new Error('A verified local CI receipt requires the full suite');
      }
      if (['running', 'verified'].includes(evidence.status) && evidence.owner?.host === host &&
          (isAlive(evidence.owner.pid) || isAlive(evidence.active?.pid))) {
        throw new Error('The original run or its unfinished check is still running');
      }
      return evidence;
    },
  };
}
