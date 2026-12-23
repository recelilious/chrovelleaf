// SPDX-License-Identifier: Apache-2.0
//! Fixed offscreen workload. Only the optional benchmark uses this allocator.
use crate::{metrics::summary, BenchmarkWindow, InputProbeWindow};
use slint::platform::software_renderer::{
    MinimalSoftwareWindow, PremultipliedRgbaColor, RepaintBufferType,
};
use slint::{ComponentHandle, PhysicalSize};
use std::{
    alloc::{GlobalAlloc, Layout, System},
    cell::Cell,
    error::Error,
    rc::Rc,
    time::Instant,
};
use windows_sys::Win32::{
    Foundation::FILETIME,
    System::{
        Threading::{GetCurrentThread, GetThreadTimes},
        WindowsProgramming::QueryThreadCycleTime,
    },
};

struct Counted;
#[global_allocator]
static ALLOCATOR: Counted = Counted;
thread_local! { static CALLS: Cell<u64> = const { Cell::new(0) }; }
fn record(p: *mut u8) -> *mut u8 {
    if !p.is_null() {
        let _ = CALLS.try_with(|n| n.set(n.get().wrapping_add(1)));
    }
    p
}
// SAFETY: all sizes, alignments, pointers and results pass unchanged to/from
// System. The counter uses constant, destructor-free TLS and never allocates.
unsafe impl GlobalAlloc for Counted {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        record(unsafe { System.alloc(layout) })
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        record(unsafe { System.alloc_zeroed(layout) })
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        record(unsafe { System.realloc(ptr, layout, size) })
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
}

fn cpu_ticks() -> u64 {
    let [mut created, mut exit, mut kernel, mut user] = [FILETIME::default(); 4];
    let ticks = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    // SAFETY: the calling thread is live and each output is distinct.
    assert_ne!(
        unsafe {
            GetThreadTimes(
                GetCurrentThread(),
                &mut created,
                &mut exit,
                &mut kernel,
                &mut user,
            )
        },
        0
    );
    ticks(kernel) + ticks(user)
}

fn cycles() -> u64 {
    let mut value = 0;
    // SAFETY: live thread and writable cycle count.
    assert_ne!(
        unsafe { QueryThreadCycleTime(GetCurrentThread(), &mut value) },
        0
    );
    value
}

struct Platform(Rc<MinimalSoftwareWindow>);
impl slint::platform::Platform for Platform {
    fn create_window_adapter(
        &self,
    ) -> Result<Rc<dyn slint::platform::WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let mode = std::env::args().nth(2).ok_or("hot population|document")?;
    let capture = std::env::args_os().nth(3).map(std::path::PathBuf::from);
    let full = mode.ends_with("-full");
    let adapter = MinimalSoftwareWindow::new(if full {
        RepaintBufferType::NewBuffer
    } else {
        RepaintBufferType::ReusedBuffer
    });
    slint::platform::set_platform(Box::new(Platform(adapter.clone())))?;
    let (width, height, update): (usize, usize, Box<dyn Fn(usize)>) =
        match mode.trim_end_matches("-full") {
            "population" => {
                let ui = BenchmarkWindow::new()?;
                ui.set_population_count(8192);
                ui.show()?;
                ui.window().set_size(PhysicalSize::new(1000, 640));
                (1000, 640, Box::new(move |i| ui.set_phase(i % 2 == 1)))
            }
            "document" => {
                let ui = InputProbeWindow::new()?;
                ui.show()?;
                ui.window().set_size(PhysicalSize::new(600, 300));
                let seed = crate::interactive::document();
                (
                    600,
                    300,
                    Box::new(move |i| ui.set_document(format!("{i:03} {seed}").into())),
                )
            }
            _ => return Err("unknown workload".into()),
        };
    let mut pixels = vec![PremultipliedRgbaColor::default(); width * height];
    const WARM: usize = 8;
    let count = if capture.is_some() { 8 } else { 192 };
    let mut rows = Vec::with_capacity(count);
    let mut cpu_start = 0;
    for i in 0..WARM + count {
        if i == WARM {
            cpu_start = cpu_ticks();
        }
        let start_cycles = cycles();
        let a = CALLS.get();
        let start = Instant::now();
        update(i);
        let draw = Instant::now();
        let b = CALLS.get();
        let mut region = None;
        assert!(adapter.draw_if_needed(|r| {
            region = Some(r.render(&mut pixels, width));
        }));
        let end = Instant::now();
        let c = CALLS.get();
        let elapsed_cycles = cycles() - start_cycles;
        if i < WARM {
            continue;
        }
        let damage: u64 = region
            .unwrap()
            .iter()
            .map(|(_, s)| u64::from(s.width) * u64::from(s.height))
            .sum();
        rows.push([
            (draw - start).as_secs_f64() * 1000.,
            (end - draw).as_secs_f64() * 1000.,
            (end - start).as_secs_f64() * 1000.,
            (b - a) as f64,
            (c - b) as f64,
            (c - a) as f64,
            elapsed_cycles as f64,
            damage as f64,
        ]);
        if let Some(dir) = &capture {
            std::fs::create_dir_all(dir)?;
            let bytes: Vec<_> = pixels
                .iter()
                .flat_map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect();
            std::fs::write(dir.join(format!("{i}.rgba")), bytes)?;
        }
    }
    let ticks = cpu_ticks() - cpu_start;
    let metric = |n: usize| summary(rows.iter().map(|r| r[n]));
    let mean = |n: usize| rows.iter().map(|r| r[n]).sum::<f64>() / count as f64;
    println!(
        "{}",
        serde_json::json!({
            "mode":mode, "capture":capture.is_some(), "cpu_ms_per_frame": ticks as f64 / 10000. / count as f64,
            "update_ms":metric(0),"draw_ms":metric(1),"total_ms":metric(2),
            "update_alloc":mean(3),"draw_alloc":mean(4),"alloc":mean(5),"cycles":metric(6),"damage":metric(7)
        })
    );
    Ok(())
}
