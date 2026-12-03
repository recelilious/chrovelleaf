import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const report = fileURLToPath(new URL('./report.mjs', import.meta.url));

function verifyReceipt({completionDelay = 15, liveRename = false} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'button-reader-test-'));
  const files = new Map();
  try {
    const phase = 'native';
    const name = 'Archive samples';
    const role = 'BUTTON';
    const runtimeId = [1, 2];
    const providerRole = 'ControlType.Button';
    const states = [];
    const provider = [];
    const speech = [
      {event: 'ready', ms: 0, synth: 'espeak', volume: 0, language: 'en-US'},
      {event: 'uia-ready', ms: 1},
      {event: 'focus', ms: 2, phase, name, role, runtimeId},
      {event: 'synth-submit', ms: 3, phase, text: [name, 'button']},
    ];
    let ms = 1000;
    for (const [interval, duration] of [['cancel', 400], ['sustain', 2400], ['repeat-a', 1700], ['repeat-b', 1700]]) {
      states.push({event: 'pending-on', interval, ms, focused: true});
      provider.push(`${ms + 5},${providerRole},${name}`);
      speech.push({event: 'synth-submit', phase, ms: ms + 38, text: [name]});
      ms += duration;
      states.push({event: 'pending-off', interval, ms, focused: true});
      provider.push(`${ms + 5},${providerRole},${name}`);
      if (interval !== 'cancel') {
        const delay = interval === 'sustain' ? completionDelay : 15;
        speech.push({event: 'synth-submit', phase, ms: ms + delay, text: [name]});
      }
      ms += 1500;
    }
    const finalCompletion = ms - 1500;
    for (const [interval, delay, label] of [['near-completion', 80, 'Review samples'], ['idle', 650, 'Save samples']]) {
      states.push({event: 'rename', interval, ms: finalCompletion + delay, focused: true});
      speech.push({event: 'focus', phase, ms: finalCompletion + delay + 25, name: label, role, runtimeId});
    }
    if (liveRename) provider.push(`${finalCompletion + 655},${providerRole},Save samples`);
    states.push({event: 'done', interval: '', ms, focused: true});
    files.set('native.jsonl', states.map(value => JSON.stringify(value)).join('\n'));
    files.set('nvda-speech.jsonl', speech.map(value => JSON.stringify(value)).join('\n'));
    files.set('native-uia-ready', '');
    files.set('native-uia.csv', provider.join('\n'));
    for (const [path, contents] of files) writeFileSync(join(directory, path), contents);
    return spawnSync(process.execPath, [report, directory, '--verify-native', 'native'], {encoding: 'utf8'});
  } finally {
    for (const path of files.keys()) unlinkSync(join(directory, path));
    rmdirSync(directory);
  }
}

test('accepts on-time pending speech and ordinary focused-name edits', () => {
  const result = verifyReceipt();
  assert.equal(result.status, 0, result.stderr);
});

test('rejects moving a genuine completion submission from 15 to 1,400 ms', () => {
  const result = verifyReceipt({completionDelay: 1400});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /NVDA did not submit the name once within 100 ms at sustain\/pending-off/);
});

test('rejects a live event from an unrelated idle rename', () => {
  const result = verifyReceipt({liveRename: true});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unexpected Button live event for idle rename/);
});
