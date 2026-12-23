// SPDX-License-Identifier: Apache-2.0

//! Fixed updates, without a redraw timer, compositor or capture thread.
use crate::{listview::Rows, metrics::summary, BenchmarkWindow, Collection, ListViewProbeWindow};
use serde_json::json;
use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, PremultipliedRgbaColor, RepaintBufferType},
        Platform, WindowAdapter,
    },
    ComponentHandle, PhysicalSize,
};
use std::{error::Error, fs, path::PathBuf, rc::Rc, time::Instant};

struct PlatformWindow(Rc<MinimalSoftwareWindow>);
pub(crate) fn install_offscreen() -> Result<(), Box<dyn Error>> {
    slint::platform::set_platform(Box::new(PlatformWindow(MinimalSoftwareWindow::new(
        RepaintBufferType::NewBuffer,
    ))))?;
    Ok(())
}

impl Platform for PlatformWindow {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(2);
    let mode = args.next().ok_or("expected population or listview")?;
    let count: usize = args
        .next()
        .ok_or("expected count")?
        .to_string_lossy()
        .parse()?;
    let capture = args.next().map(PathBuf::from);
    if args.next().is_some() {
        return Err("unexpected argument".into());
    }
    let full = mode == "population-full" || mode == "listview-full";
    let adapter = MinimalSoftwareWindow::new(if full {
        RepaintBufferType::NewBuffer
    } else {
        RepaintBufferType::ReusedBuffer
    });
    slint::platform::set_platform(Box::new(PlatformWindow(adapter.clone())))?;
    let mut reads = None;
    let mut mounted = None;
    let mut start = None;
    let mut end = None;
    // Run one workload per process since the Slint platform is installed once.
    let (width, update): (usize, Box<dyn Fn(usize)>) = if (mode == "population"
        || mode == "population-full")
        && matches!(count, 128 | 1024 | 8192)
    {
        let ui = BenchmarkWindow::new()?;
        ui.set_population_count(count as i32);
        ui.show()?;
        ui.window().set_size(PhysicalSize::new(1000, 640));
        (1000, Box::new(move |i| ui.set_phase(i % 2 == 1)))
    } else if (mode == "listview" || mode == "listview-full") && matches!(count, 128 | 1_000_000) {
        let ui = ListViewProbeWindow::new()?;
        let rows = Rc::new(Rows::new(count));
        ui.set_collection(Collection {
            rows: rows.clone().into(),
        });
        ui.on_is_selected(|_, _| false);
        ui.show()?;
        ui.window().set_size(PhysicalSize::new(800, 640));
        let weak = ui.as_weak();
        reads = Some(rows);
        mounted = Some(move || {
            let ui = weak.unwrap();
            (ui.get_first_realized(), ui.get_realized_count())
        });
        // Start near the middle. Each successive reveal advances by
        // one logical row, even for the 128-row materialized fixture.
        (
            800,
            Box::new(move |i| ui.invoke_prepare_scroll((count / 2 + i - 26) as i32)),
        )
    } else {
        return Err(
            "paint population[-full] 128|1024|8192 or paint listview[-full] 128|1000000".into(),
        );
    };
    let mut buffer = vec![PremultipliedRgbaColor::default(); width * 640];
    let mut invalidation = Vec::with_capacity(48);
    let mut render = Vec::with_capacity(48);
    let mut total = Vec::with_capacity(48);
    let mut row_reads = 0;
    let mut damage = Vec::with_capacity(48);
    for i in 0..56 {
        let before = reads.as_ref().map_or(0, |rows| rows.reads());
        let now = Instant::now();
        update(i);
        let draw = Instant::now();
        let mut region = None;
        assert!(adapter.draw_if_needed(|renderer| {
            region = Some(renderer.render(&mut buffer, width));
        }));
        let done = Instant::now();
        if i < 8 {
            continue;
        }
        invalidation.push((draw - now).as_secs_f64() * 1000.);
        render.push((done - draw).as_secs_f64() * 1000.);
        total.push((done - now).as_secs_f64() * 1000.);
        let pixels: u64 = region
            .unwrap()
            .iter()
            .map(|(_, size)| u64::from(size.width) * u64::from(size.height))
            .sum();
        damage.push(pixels as f64 * 100.0 / (width * 640) as f64);
        if let Some(viewport) = &mounted {
            let (first, count) = viewport();
            assert_eq!(count, 16);
            if let Some(last) = end {
                assert_eq!(first, last + 1)
            }
            start.get_or_insert(first);
            end = Some(first);
        }
        row_reads += reads.as_ref().map_or(0, |rows| rows.reads()) - before;
        if let Some(path) = capture.as_ref().filter(|_| i >= 54) {
            fs::create_dir_all(path)?;
            let bytes: Vec<u8> = buffer
                .iter()
                .flat_map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect();
            fs::write(path.join(format!("frame-{i}.rgba")), bytes)?;
        }
    }
    println!(
        "{}",
        json!({
            "mode": mode.to_string_lossy(),
            "count": count,
            "row_reads": row_reads,
            "first": start,
            "last": end,
            "over_120hz_budget": total.iter().filter(|&&ms| ms > 1000. / 120.).count(),
            "damage_percent": summary(damage.into_iter()),
            "update_ms": summary(invalidation.into_iter()),
            "render_ms": summary(render.into_iter()),
            "total_ms": summary(total.into_iter()),
        })
    );
    Ok(())
}

#[test]
fn dependency_reuse_unlinks_old_branches_across_nested_updates() {
    use slint::private_unstable_api::re_exports::{Property, PropertyTracker};
    let selector = Rc::pin(Property::new(false));
    let left = Rc::pin(Property::new(10));
    let right = Rc::pin(Property::new(20));
    let derived = Box::pin(Property::<i32>::default());
    derived.set_binding({
        let (s, l, r) = (selector.clone(), left.clone(), right.clone());
        move || {
            if s.as_ref().get() {
                l.as_ref().get()
            } else {
                r.as_ref().get()
            }
        }
    });
    let outer = Box::pin(<PropertyTracker>::default());
    let inner = Box::pin(<PropertyTracker>::default());
    let read = || {
        outer
            .as_ref()
            .evaluate(|| inner.as_ref().evaluate(|| derived.as_ref().get()))
    };
    for i in 0..20 {
        let use_left = i % 2 == 0;
        selector.set(use_left);
        let (active, idle) = if use_left {
            (&left, &right)
        } else {
            (&right, &left)
        };
        assert_eq!(read(), active.as_ref().get());
        idle.set(1000 + i);
        assert!(!outer.is_dirty() && !inner.is_dirty() && !derived.is_dirty());
        active.set(100 + i);
        assert!(outer.is_dirty() && inner.is_dirty() && derived.is_dirty());
        assert_eq!(read(), 100 + i);
    }
    drop(outer);
    drop(inner);
    drop(derived);
    selector.set(true);
    left.set(0);
    right.set(0);
}

#[test]
fn dependency_reuse_survives_overflow_and_shrink() {
    use slint::private_unstable_api::re_exports::{Property, PropertyTracker};
    let scope = Box::pin(<PropertyTracker>::default());
    let sources: Vec<_> = (0..32770).map(|i| Box::pin(Property::new(i))).collect();
    for n in [32770, 1, 8192, 0, 32770] {
        scope.as_ref().evaluate(|| {
            for source in &sources[..n] {
                let _ = source.as_ref().get();
            }
        });
        if n < sources.len() {
            let other = &sources[n];
            other.as_ref().set(other.as_ref().get() + 1);
            assert!(!scope.is_dirty());
        }
        if n != 0 {
            let watched = &sources[n - 1];
            watched.as_ref().set(watched.as_ref().get() + 1);
            assert!(scope.is_dirty());
        }
    }
    drop(sources);
    scope.as_ref().evaluate(|| ());
    assert!(!scope.is_dirty());
}

#[test]
fn repeated_dividers_keep_dynamic_visibility_and_centered_strokes() {
    let adapter = MinimalSoftwareWindow::new(RepaintBufferType::ReusedBuffer);
    slint::platform::set_platform(Box::new(PlatformWindow(adapter.clone()))).unwrap();
    let window = crate::DividerVisibilityProbe::new().unwrap();
    window.show().unwrap();
    window.window().set_size(PhysicalSize::new(40, 16));
    let mut pixels = vec![PremultipliedRgbaColor::default(); 40 * 16];
    for revealed in [false, true, false] {
        window.set_revealed(revealed);
        assert!(adapter.draw_if_needed(|renderer| {
            renderer.render(&mut pixels[..], 40);
        }));
        for x in [8, 28] {
            for y in 0..16 {
                let color = if (x == 8 || revealed) && (6..8).contains(&y) {
                    50
                } else {
                    255
                };
                let p = pixels[y * 40 + x];
                assert_eq!(
                    [p.red, p.green, p.blue, p.alpha],
                    [color, color, color, 255]
                );
            }
        }
    }
}
