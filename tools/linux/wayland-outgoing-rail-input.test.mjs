// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('the RAIL helper rejects invalid numeric fixture requests and exits on EOF', { skip: process.platform !== 'win32' }, () => {
    const numericWindow = /Expected the live numeric RAIL fixture window/;
    const handle = /Expected an integer window handle/;
    const coordinate = /Expected an integer physical screen coordinate/;
    const cases = [
        [{ op: 'cursor', hwnd: 0 }, numericWindow],
        [{ op: 'cursor', hwnd: '0' }, handle],
        [{ op: 'park-outside', hwnd: 0 }, numericWindow],
        [{ op: 'park-outside', hwnd: 0.5 }, handle],
        [{ op: 'numeric-front', hwnd: 0 }, numericWindow],
        [{ op: 'numeric-front' }, handle],
        [{ op: 'numeric-press', hwnd: 0, x: -100, y: 100 }, numericWindow],
        [{ op: 'numeric-press', hwnd: '0', x: 100, y: 100 }, handle],
        [{ op: 'numeric-press', hwnd: 0, x: 100.5, y: 100 }, coordinate],
        [{ op: 'numeric-press', hwnd: 0, x: 100, y: 2147483648 }, coordinate],
        [{ op: 'numeric-press', hwnd: 0, x: 100 }, coordinate],
        [{ op: 'arrow-left', source: 0, down: true }, numericWindow],
        [{ op: 'arrow-left', source: 0, down: false }, numericWindow],
        [{ op: 'arrow-left', source: '0', down: true }, handle],
        [{ op: 'arrow-left', source: 0, down: 'false' }, /Expected a Boolean Left key edge/],
        [{ op: 'space', source: 0, down: true }, numericWindow],
        [{ op: 'enter', source: 0, down: false }, numericWindow],
        [{ op: 'restore', hwnd: 0 }, numericWindow],
        [{ op: 'move', hwnd: 0, x: 10, y: 10, width: 30, height: 30 }, /Expected the live RAIL test window/],
        [{ op: 'test-unknown' }, /Unknown projected input operation/],
    ];
    const script = fileURLToPath(new URL('./wayland-outgoing-rail-input.ps1', import.meta.url));
    const scriptArguments = ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', script];
    const child = spawnSync('powershell.exe', scriptArguments, {
        input: cases.map(([request]) => JSON.stringify(request)).join('\n') + '\n',
        encoding: 'utf8',
        timeout: 15_000,
        windowsHide: true,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, '');
    const [ready, ...replies] = child.stdout.trim().split(/\r?\n/);
    assert.equal(ready, 'ready');
    assert.equal(replies.length, cases.length);
    for (const [index, [request, expected]] of cases.entries()) {
        assert.match(replies[index], /^error /, JSON.stringify(request));
        assert.match(replies[index], expected, JSON.stringify(request));
    }
});
