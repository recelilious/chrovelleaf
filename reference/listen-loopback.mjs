// SPDX-License-Identifier: Apache-2.0
import {randomInt} from 'node:crypto';

const host = '127.0.0.1';
const firstPort = 49152;
const lastPort = 65535;
const portCount = lastPort - firstPort + 1;
const maxAttempts = 32;
// An odd stride visits distinct ports and skips over contiguous OS reservations.
const portStride = 1021;

function bind(server, port) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      server.off('listening', ready);
      server.off('error', failed);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const failed = error => {
      cleanup();
      reject(error);
    };
    server.once('listening', ready);
    server.once('error', failed);
    try {
      server.listen({host, port, exclusive: true});
    } catch (error) {
      failed(error);
    }
  });
}

// The caller owns the server and closes it after the browser exits.
export async function listenLoopback(server, {startPort = randomInt(firstPort, lastPort + 1)} = {}) {
  if (!Number.isInteger(startPort) || startPort < firstPort || startPort > lastPort) {
    throw new RangeError('Reference fixture startup requires a dynamic port (49152–65535)');
  }

  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const port = firstPort + (startPort - firstPort + attempt * portStride) % portCount;
    try {
      // Hold the successful bind on the actual HTTP server throughout the fixture.
      await bind(server, port);
      return 'http://' + host + ':' + port;
    } catch (error) {
      // Windows can return EACCES for a reserved port.
      if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
      lastError = error;
    }
  }
  throw new Error('Could not listen on ' + host + ' in the dynamic port range after '
    + maxAttempts + ' attempts', {cause: lastError});
}
