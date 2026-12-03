import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { readAccountLimits } from './app-server.mjs';
import { accountWindows, checkGate, isSharingConflict, observe, pollIntervalMs, saveCheckpoint } from './policy.mjs';
import { publishRootRecovery, waitForRootRecovery } from './recovery.mjs';

const exec = promisify(execFile);
const toastScript = fileURLToPath(new URL('./toast.ps1', import.meta.url));
const powershell = 'powershell.exe';
const psArgs = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];

async function showToast(alert) {
  await exec(powershell, [...psArgs, '-File', toastScript], {
    windowsHide: true,
    timeout: 10_000,
    env: { ...process.env, CHROVELLEAF_QUOTA_TOAST: JSON.stringify(alert) },
  });
}

async function findCodex(fallback) {
  const { stdout } = await exec(powershell, [...psArgs, '-Command',
    "$package = Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1; " +
    "if ($package) { Join-Path $package.InstallLocation 'app\\resources\\codex.exe' }",
  ], { windowsHide: true, timeout: 10_000 });
  return stdout.trim() || fallback;
}

async function monitor(project, local, codexPath) {
  const projectId = createHash('sha256').update(project.toLowerCase()).digest('hex').slice(0, 24);
  const guard = createServer(socket => socket.destroy());
  await new Promise((ready, reject) => {
    guard.once('error', reject);
    guard.listen(`\\\\.\\pipe\\chrovelleaf-quota-${projectId}`, ready);
  });
  guard.unref();
  for (;;) {
    const startedAt = performance.now();
    let reading;
    try {
      if (!existsSync(codexPath)) codexPath = await findCodex(codexPath);
      reading = accountWindows(await readAccountLimits(codexPath, project));
    } catch {
      // Publish unavailability without retaining credentials or backend error payloads.
    }
    let gate;
    try {
      gate = await observe(local, reading, showToast);
    } catch (error) {
      if (!isSharingConflict(error)) throw error;
      console.error('Quota state is locked. Retrying on the next poll.');
    }
    if (gate) {
      try {
        await publishRootRecovery(project, local, gate);
      } catch {
        // The recovery event remains in the gate for the next delivery attempt.
      }
    }
    await delay(Math.max(0, pollIntervalMs - (performance.now() - startedAt)));
  }
}

async function main() {
  const [command, root, ...args] = process.argv.slice(2);
  if (!root) throw new Error('Usage: node quota.mjs <gate|checkpoint|wait-root|monitor> <project-root> [arguments]');
  const project = resolve(root);
  const local = join(project, '.project-local');
  if (command === 'gate' && args.length === 0) {
    const gate = await checkGate(local);
    console.log(JSON.stringify(gate));
    if (gate.paused) process.exitCode = 75;
  } else if ((command === 'checkpoint' || command === 'wait-root') && args.length === 1) {
    process.stdin.setEncoding('utf8');
    let notes = '';
    for await (const chunk of process.stdin) notes += chunk;
    if (command === 'checkpoint') await saveCheckpoint(local, args[0], notes);
    else console.log(JSON.stringify(await waitForRootRecovery(project, local, args[0], notes)));
  } else if (command === 'monitor' && args.length === 1 && process.platform === 'win32') {
    await monitor(project, local, args[0]);
  } else {
    throw new Error('Invalid quota supervisor command');
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
