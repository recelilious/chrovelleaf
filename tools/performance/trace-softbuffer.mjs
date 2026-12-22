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
        static FLUSH: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        let flush = *FLUSH.get_or_init(|| std::env::var("CHROVELLEAF_TRACE_FLUSH").as_deref() == Ok("1"));
        static UNION: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        let union = *UNION.get_or_init(|| std::env::var("CHROVELLEAF_TRACE_UNION").as_deref() == Ok("1"));
        let entered = traced.then(clock);`);
after('        if !damage.is_empty() {', `            let mut damage = damage;
            if union && age == 1 && damage.len() > 1 {
                // Only a retained surface owns the pixels between dirty rectangles.
                let x = damage.iter().map(|r| r.x).min().unwrap();
                let y = damage.iter().map(|r| r.y).min().unwrap();
                let right = damage.iter().map(|r| r.x + r.width.get()).max().unwrap();
                let bottom = damage.iter().map(|r| r.y + r.height.get()).max().unwrap();
                damage.clear();
                damage.push(softbuffer::Rect {
                    x, y, width: NonZeroU32::new(right - x).unwrap(),
                    height: NonZeroU32::new(bottom - y).unwrap(),
                });
            }
            let marker = entered.map(|_| {
                assert_eq!((size.width, size.height), (600, 300));
                target_buffer[44 * 600 + 44] & 0xffffff
            });`);
after('            winit_window.pre_present_notify();', '            let before = traced.then(clock);');
after('                .map_err(|e| format!("Error presenting softbuffer buffer: {e}"))?;', `            let returned = traced.then(clock);
            if flush {
                #[link(name = "gdi32")]
                unsafe extern "system" { fn GdiFlush() -> i32; }
                // SAFETY: no arguments. Run only on this probe's presenting thread.
                assert_ne!(unsafe { GdiFlush() }, 0);
            }
            if let (Some(marker), Some(start), Some(pre), Some(returned)) = (marker, entered, before, returned) {
                let flushed = if flush { clock() } else { returned };
                let rects = damage.len();
                let pixels: u64 = damage.iter().map(|r| u64::from(r.width.get()) * u64::from(r.height.get())).sum();
                eprintln!("input-paint {marker} {start} {pre} {returned} {flushed} {rects} {pixels}");
            }`);
writeFileSync(path, source);
