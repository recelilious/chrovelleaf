// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {listenLoopback} from './listen-loopback.mjs';

function reply(body) {
  return createServer((request, response) => response.end(body));
}

test('simultaneous servers retry a real collision and retain their own loopback origins', async t => {
  const owner = reply('owner');
  const servers = [owner, reply('first'), reply('second'), reply('third')];
  const originalListeners = servers.map(server => [server.listeners('listening'), server.listeners('error')]);
  t.after(() => Promise.all(servers.filter(server => server.listening)
    .map(async server => {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      assert.equal(server.address(), null);
    })));

  const origin = await listenLoopback(owner);
  const startPort = Number(new URL(origin).port);
  const expected = ['owner', 'first', 'second', 'third'];
  const contenders = await Promise.all(servers.slice(1).map(server => listenLoopback(server, {startPort})));
  const origins = [origin, ...contenders];
  assert.equal(new Set(origins).size, servers.length);
  for (const [index, server] of servers.entries()) {
    const {address, family, port} = server.address();
    assert.equal(address, '127.0.0.1');
    assert.equal(family, 'IPv4');
    assert.ok(port >= 49152 && port <= 65535);
    assert.equal(origins[index], 'http://' + address + ':' + port);
    assert.deepEqual([server.listeners('listening'), server.listeners('error')], originalListeners[index]);
  }
  const bodies = await Promise.all(origins.map(async url => (await fetch(url)).text()));
  assert.deepEqual(bodies, expected);
});

function failingServer(code, synchronous = false) {
  const server = new EventEmitter();
  const ports = [];
  server.listen = ({port}) => {
    ports.push(port);
    const error = Object.assign(new Error('fixture bind failed'), {code, port});
    if (synchronous) throw error;
    queueMicrotask(() => server.emit('error', error));
  };
  return {server, ports};
}

test('bounds retries for reserved ports, wraps within the dynamic range and removes startup listeners', async () => {
  const {server, ports} = failingServer('EACCES');
  await assert.rejects(listenLoopback(server, {startPort: 65535}), error => {
    assert.match(error.message, /127\.0\.0\.1.*after 32 attempts/);
    assert.equal(error.cause.code, 'EACCES');
    assert.equal(error.cause.port, ports.at(-1));
    return true;
  });
  assert.equal(ports.length, 32);
  assert.equal(ports[0], 65535);
  assert.equal(new Set(ports).size, ports.length);
  assert.ok(ports.every(port => port >= 49152 && port <= 65535));
  assert.equal(server.listenerCount('error'), 0);
  assert.equal(server.listenerCount('listening'), 0);
});

test('keeps non-retryable errors and skips restricted starting ports', async () => {
  const {server, ports} = failingServer('EMFILE', true);
  await assert.rejects(listenLoopback(server, {startPort: 1720}), RangeError);
  assert.deepEqual(ports, []);
  await assert.rejects(listenLoopback(server, {startPort: 49152}), {code: 'EMFILE', port: 49152});
  assert.deepEqual(ports, [49152]);
  assert.equal(server.listenerCount('error'), 0);
  assert.equal(server.listenerCount('listening'), 0);
});
