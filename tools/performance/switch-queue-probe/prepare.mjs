import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const [archiveArg, winitArg, outputArg, ...extra] = process.argv.slice(2);
assert.ok(archiveArg && winitArg && outputArg && !extra.length,
  'usage: prepare.mjs ARCHIVED_339_ROOT WINIT_0.30.13_SOURCE NEW_BUILD_DIRECTORY');
const archive = resolve(archiveArg);
const winit = resolve(winitArg);
const output = resolve(outputArg);
const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
const fixture = join(archive, 'bench/fixture');
const vendor = join(archive, 'prepared-v2/vendor');
const lock = join(archive, 'bench/bin/chrovelleaf-overlay-final-v2-Cargo.lock');
const localDependency = '\n[dependencies.switch-queue-probe]\npath = ';
const quote = path => JSON.stringify(path.replaceAll('\\', '/'));
const staged = new Set(['i-slint-backend-winit-1.19.1', 'i-slint-renderer-skia-1.19.1']);
assert.equal(basename(winit), 'winit-0.30.13');
assert.match(read(lock), /name = "winit"\nversion = "0\.30\.13"\nsource = [^\n]+\nchecksum = "a6755fa58a9f8350bd1e472d4c3fcc25f824ec358933bba33306d0b63df5978d"/);
assert.match(read(join(winit, 'Cargo.toml')), /\nname = "winit"\nversion = "0\.30\.13"\n/);

mkdirSync(output);
cpSync(join(fixture, 'src'), join(output, 'src'), { recursive: true });
cpSync(join(fixture, 'build.rs'), join(output, 'build.rs'));
cpSync(lock, join(output, 'Cargo.lock'));
mkdirSync(join(output, 'probe'));
cpSync(join(import.meta.dirname, 'probe.rs'), join(output, 'probe/lib.rs'));
writeFileSync(join(output, 'probe/Cargo.toml'), '[package]\nname = "switch-queue-probe"\nversion = "0.1.0"\nedition = "2024"\n[lib]\npath = "lib.rs"\n');
const dependency = localDependency + quote(join(output, 'probe')) + '\n';

const patches = [];
for (const { name } of readdirSync(vendor, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
  let path = join(vendor, name);
  if (staged.has(name)) {
    const destination = join(output, name);
    cpSync(path, destination, { recursive: true });
    path = destination;
    appendFileSync(join(path, 'Cargo.toml'), dependency);
  }
  const pkg = /^name = "([^"]+)"$/m.exec(read(join(path, 'Cargo.toml')))?.[1];
  assert.ok(pkg, path);
  patches.push(pkg + ' = { path = ' + quote(path) + ' }');
}
cpSync(winit, join(output, 'winit'), { recursive: true });
appendFileSync(join(output, 'winit/Cargo.toml'), '\n[target.\'cfg(target_os = "windows")\'.dependencies.switch-queue-probe]\npath = ' + quote(join(output, 'probe')) + '\n');
patches.push('winit = { path = ' + quote(join(output, 'winit')) + ' }');
writeFileSync(join(output, 'Cargo.toml'), read(join(fixture, 'stock.Cargo.toml'))
  .replace('path = "vendor"', 'path = '+quote(join(archive, 'prepared-v2/chrovelleaf-0.1.0')))
  + dependency + '\n[patch.crates-io]\n' + patches.join('\n') + '\n');

function amend(file, edits) {
  const name = join(output, file);
  let source = read(name);
  for (const [anchor, replacement] of edits) {
    assert.equal(source.split(anchor).length, 2, file + ' expected a unique anchor ' + anchor);
    source = source.replace(anchor, replacement);
  }
  writeFileSync(name, source);
}

amend('src/main.rs', [
  ['    let cfg = Arc::new(Config::parse()?);', '    let cfg = Arc::new(Config::parse()?);\n    let probe = switch_queue_probe::start()?;'],
  ['                let post_begin_qpc = qpc();', '                let post_begin_qpc = qpc();\n                switch_queue_probe::before_post(tick, post_begin_qpc);'],
  ['                    let callback_entry_qpc = qpc();', '                    let callback_entry_qpc = qpc();\n                    switch_queue_probe::callback(tick);'],
  ['                    let finish_qpc = qpc();', '                    let finish_qpc = qpc();\n                    switch_queue_probe::committed(tick);'],
  ['                }).expect("queue benchmark event");', '                }).expect("queue benchmark event");\n                switch_queue_probe::after_post(tick);'],
  ['    slint::run_event_loop()?;', '    let event_loop = slint::run_event_loop();\n    switch_queue_probe::finish(probe, &cfg.output)?;\n    event_loop?;'],
]);
amend('winit/src/platform_impl/windows/event_loop.rs', [
  ['                unsafe { PostMessageW(self.target_window, USER_EVENT_MSG_ID.get(), 0, 0) };',
    '                let tick = switch_queue_probe::tag();\n' +
    '                if tick != 0 { switch_queue_probe::mark("win_post_begin", tick, 0, 0); }\n' +
    '                let posted = unsafe { PostMessageW(self.target_window, USER_EVENT_MSG_ID.get(), tick, 0) };\n' +
    '                if tick != 0 { switch_queue_probe::mark("win_post_return", tick, i64::from(posted), 0); }'],
  ['        _ if msg == USER_EVENT_MSG_ID.get() => {',
    '        _ if msg == USER_EVENT_MSG_ID.get() => {\n' +
    '            if wparam != 0 { switch_queue_probe::mark("wake", wparam, 0, 0); }'],
  ['        let result = MsgWaitForMultipleObjectsEx(\n',
    '        let wait_span = switch_queue_probe::span("message_wait", 0);\n        let result = MsgWaitForMultipleObjectsEx(\n'],
  ['        if result == WAIT_FAILED {', '        drop(wait_span);\n        if result == WAIT_FAILED {'],
]);
amend('i-slint-backend-winit-1.19.1/winitwindowadapter.rs', [
  ['        self.pending_redraw.set(false);\n\n        // `Occluded(false)`',
    '        let _draw = switch_queue_probe::span("draw", i64::from(self.pending_redraw.get()));\n' +
    '        self.pending_redraw.set(false);\n\n        // `Occluded(false)`'],
]);
amend('i-slint-backend-winit-1.19.1/event_loop.rs', [
  ['                user_callback();\n', '                user_callback();\n                let _timers = switch_queue_probe::span("after_callback_timers", 0);\n'],
]);
for (const [version, present] of [[29, 'frame.present();'], [30, 'self.wgpu.queue.present(frame);']]) {
  amend('i-slint-renderer-skia-1.19.1/wgpu_' + version + '_surface.rs', [
    ['        let frame = match surface.get_current_texture() {',
      '        let acquired = { let _span = switch_queue_probe::span("acquire", 0); surface.get_current_texture() };\n        let frame = match acquired {'],
    ['        callback(skia_surface.canvas(), Some(gr_context), 0)?;',
      '        { let _span = switch_queue_probe::span("canvas", 0); callback(skia_surface.canvas(), Some(gr_context), 0)?; }'],
    ['        self.flush_and_submit(gr_context)?;',
      '        { let _span = switch_queue_probe::span("submit", 0); self.flush_and_submit(gr_context)?; }'],
    ['        ' + present, '        { let _span = switch_queue_probe::span("present_call", 0); ' + present + ' }'],
  ]);
}
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
writeFileSync(join(output, 'preparation.json'), JSON.stringify({
  fixture: sha(join(fixture, 'src/main.rs')), approved_lock: sha(lock),
  original_winit_windows_loop: sha(join(winit, 'src/platform_impl/windows/event_loop.rs')),
  probe: sha(join(output, 'probe/lib.rs')),
}, null, 2) + '\n');
