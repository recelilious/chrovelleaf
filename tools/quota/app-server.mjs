import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export function readAccountLimits(command, project, { args = ['app-server'], timeoutMs = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    const server = spawn(command, args, {
      cwd: project,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const lines = createInterface({ input: server.stdout });
    const timeout = setTimeout(() => finish(new Error('App-server quota read timed out')), timeoutMs);
    let outcome;
    let initialized = false;

    function finish(error, result) {
      if (outcome) return;
      outcome = { error, result };
      clearTimeout(timeout);
      lines.close();
      server.stdin.destroy();
      server.kill();
    }

    function send(message) {
      server.stdin.write(`${JSON.stringify(message)}\n`);
    }

    server.on('error', () => finish(new Error('Could not start app-server')));
    server.on('close', () => {
      clearTimeout(timeout);
      if (outcome?.result) resolve(outcome.result);
      else reject(outcome?.error ?? new Error('App-server exited before returning quota'));
    });
    server.stdin.on('error', () => finish(new Error('Could not write to app-server')));
    lines.on('line', line => {
      try {
        const message = JSON.parse(line);
        if ((message.id === 1 || message.id === 2) && message.error) {
          finish(new Error('App-server rejected quota read'));
        } else if (message.id === 1 && !initialized && message.result) {
          initialized = true;
          send({ method: 'initialized' });
          send({ id: 2, method: 'account/rateLimits/read' });
        } else if (message.id === 2 && initialized && message.result) {
          finish(null, message.result);
        }
      } catch {
        finish(new Error('Invalid app-server response'));
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'chrovelleaf-quota', version: '1.0.0' } } });
  });
}
