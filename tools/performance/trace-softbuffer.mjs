// SPDX-License-Identifier: Apache-2.0
// Instrument a disposable Windows --performance workspace only. Run at 1x.
import assert from 'node:assert/strict';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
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
const clock = `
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
`;
after('fn render(&self, window: &i_slint_core::api::Window) -> Result<DrawOutcome, PlatformError> {', clock + `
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

const flip = join(root, 'vendor/i-slint-backend-winit-1.19.1/renderer/windows-flip.rs');
if (existsSync(flip) && readFileSync(flip, 'utf8').includes('Ok("flip-dirty")')) {
  source = readFileSync(flip, 'utf8').replaceAll('\r\n', '\n');
  // Only the disposable trace needs the extended process counters.
  const manifest = join(root, 'vendor/i-slint-backend-winit-1.19.1/Cargo.toml');
  const cargo = readFileSync(manifest, 'utf8');
  assert.equal(cargo.split('"Win32_System_Threading",').length, 2);
  writeFileSync(manifest, cargo.replace('"Win32_System_Threading",', '"Win32_System_ProcessStatus",\n    $&'));
  after('impl Surface {', `
    fn sample_memory(stage: &str) {
        use windows::Win32::System::{ProcessStatus::*, Threading::GetCurrentProcess};
        let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let mut counters = PROCESS_MEMORY_COUNTERS_EX { cb: size, ..Default::default() };
        // SAFETY: current process, correctly sized extended counter buffer.
        unsafe {
            GetProcessMemoryInfo(GetCurrentProcess(), (&raw mut counters).cast(), size).unwrap();
        }
        eprintln!("device-memory {stage} {} {}", counters.PrivateUsage, counters.WorkingSetSize);
    }`);
  after('let mut device = None;', `
        let memory = std::env::var_os("CHROVELLEAF_TRACE_DEVICE").is_some();
        if memory { Self::sample_memory("before"); }
        let mut flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
        // This independent probe device is confined to the UI thread.
        if std::env::var_os("CHROVELLEAF_TRACE_SINGLE_THREAD").is_some() {
            flags |= D3D11_CREATE_DEVICE_SINGLETHREADED;
            eprintln!("device-mode single-thread");
        }`);
  assert.equal(source.split('D3D11_CREATE_DEVICE_BGRA_SUPPORT,').length, 2);
  source = source.replace('D3D11_CREATE_DEVICE_BGRA_SUPPORT,', 'flags,');
  after('let device = device.ok_or("missing D3D11 device")?;',
    '        if memory { Self::sample_memory("device"); }');
  after('factory.CreateSwapChainForHwnd(&device, hwnd, &desc, None, None)?\n        };',
    '        if memory { Self::sample_memory("chain"); }');
  after('let pitch = width.checked_mul(4).ok_or("invalid BGRA row size")?;', clock + `
        let entered = traced.then(clock);`);
  after('let surface = self.surface.as_mut().ok_or("missing DXGI surface")?;', `
        let before = traced.then(clock);`);
  after('            self.valid = Some(key);\n        }', `
        if let (Some(start), Some(pre)) = (entered, before) {
            let returned = clock();
            assert_eq!((width, height), (600, 300));
            let marker = self.pixels[44 * 600 + 44].0 & 0xffffff;
            let rects = self.rects.len().max(1);
            let pixels = if self.rects.is_empty() { width * height } else {
                self.rects.iter().map(|r| ((r.right-r.left)*(r.bottom-r.top)) as u32).sum()
            };
            eprintln!("input-paint {marker} {start} {pre} {returned} {returned} {rects} {pixels}");
            if std::env::var_os("CHROVELLEAF_CHECK_FLIP").is_some() {
                use std::hash::{DefaultHasher, Hasher};
                let mut hash = DefaultHasher::new();
                hash.write(bytemuck::cast_slice(&self.pixels));
                eprintln!("input-hash {marker} {}", hash.finish());
                // Reconstruct the next image using only the uploaded boxes.
                thread_local! { static PREVIOUS: std::cell::RefCell<Vec<u32>> = const { std::cell::RefCell::new(Vec::new()) }; }
                PREVIOUS.with_borrow_mut(|frame| {
                    let src: &[u32] = bytemuck::cast_slice(&self.pixels);
                    if self.rects.is_empty() {
                        frame.clear();
                        frame.extend_from_slice(src);
                    } else {
                        for rect in &self.rects {
                            for y in rect.top..rect.bottom {
                                let start = (y * 600 + rect.left) as usize;
                                let end = (y * 600 + rect.right) as usize;
                                frame[start..end].copy_from_slice(&src[start..end]);
                            }
                        }
                        assert!(src == &frame[..], "incomplete frame damage");
                    }
                });
            }
        }`);
  writeFileSync(flip, source);
}
