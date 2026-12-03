import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function linuxBootId() {
  try {
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch {
    return undefined;
  }
}

const bootId = process.platform === 'linux' ? linuxBootId() : undefined;

function linuxBirth(pid) {
  if (!bootId) return undefined;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    // The command in field 2 may contain whitespace or parentheses. Field 22 is the start time.
    const [state, ...fields] = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/);
    if (state === 'Z' || state === 'X') return null;
    const startTicks = fields[18];
    return /^\d+$/.test(startTicks) ? `linux:${bootId}:${startTicks}` : undefined;
  } catch (error) {
    return ['ENOENT', 'ESRCH'].includes(error.code) ? null : undefined;
  }
}

function windowsBirth(pid) {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const query = `
    try { $process = Get-Process -Id ${pid} -ErrorAction Stop }
    catch { if ($_.FullyQualifiedErrorId -like 'NoProcessFoundForGivenId,*') { 'gone' }; return }
    $start = $process.StartTime
    if ($start) { $start.ToUniversalTime().Ticks }
  `;
  try {
    const result = execFileSync(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(query, 'utf16le').toString('base64')], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000, windowsHide: true,
    }).trim();
    if (result === 'gone') return null;
    return /^\d+$/.test(result) ? `win32:${result}` : undefined;
  } catch {
    return undefined;
  }
}

function processBirth(pid) {
  switch (process.platform) {
    case 'linux': return linuxBirth(pid);
    case 'win32': return windowsBirth(pid);
    default: return undefined;
  }
}

export function recordProcess(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Invalid local CI process ID');
  return { pid, birth: processBirth(pid) };
}

export function recordedProcessIsLive(record) {
  const { pid, birth } = record ?? {};
  if (!Number.isSafeInteger(pid) || pid <= 0 || birth === null) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code === 'ESRCH') return false;
  }
  const current = processBirth(pid);
  return current !== null && (birth === undefined || current === undefined || birth === current);
}
