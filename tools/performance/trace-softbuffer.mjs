// SPDX-License-Identifier: Apache-2.0
// Instrument a disposable Windows --performance workspace only. Run at 1x.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const root = process.argv[2];
assert.match(readFileSync(join(root, 'consumer/Cargo.toml'), 'utf8'), /name = "chrovelleaf-performance"/);
const path = join(root, 'vendor/i-slint-backend-winit-1.19.1/renderer/sw.rs');
let source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
assert(!source.includes('CHROVELLEAF_TRACE_INPUT'));
function after(anchor, lines) {
  assert.equal(source.split(anchor).length, 2);
  source = source.replace(anchor, '$&\n' + lines);
}
after('fn render(&self, window: &i_slint_core::api::Window) -> Result<DrawOutcome, PlatformError> {', `
        fn clock() -> i64 {
            #[link(name = "kernel32")]
            unsafe extern "system" { fn QueryPerformanceCounter(t: *mut i64) -> i32; }
            let mut value = 0;
            // SAFETY: Windows writes a single LARGE_INTEGER to this aligned local.
            assert_ne!(unsafe { QueryPerformanceCounter(&mut value) }, 0);
            value
        }
        static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        let traced = *ENABLED.get_or_init(|| std::env::var("CHROVELLEAF_TRACE_INPUT").as_deref() == Ok("1"));
        let entered = traced.then(clock);`);
after('        if !damage.is_empty() {', `            let marker = entered.map(|_| {
                assert_eq!((size.width, size.height), (600, 300));
                target_buffer[44 * 600 + 44] & 0xffffff
            });`);
after('            winit_window.pre_present_notify();', '            let before = traced.then(clock);');
after('                .map_err(|e| format!("Error presenting softbuffer buffer: {e}"))?;', `            if let (Some(marker), Some(start), Some(pre)) = (marker, entered, before) {
                let returned = clock();
                eprintln!("input-paint {marker} {start} {pre} {returned}");
            }`);
writeFileSync(path, source);
