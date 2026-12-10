// SPDX-License-Identifier: Apache-2.0

use crate::BenchmarkWindow;
use serde_json::json;
use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, PremultipliedRgbaColor, RepaintBufferType},
    Platform, WindowAdapter, WindowEvent,
};
use slint::{ComponentHandle, PhysicalSize};
use std::{error::Error, fs, path::PathBuf, rc::Rc, time::Instant};

const WIDTH: usize = 2000;
const HEIGHT: usize = 1280;

struct Offscreen(Rc<MinimalSoftwareWindow>);
impl Platform for Offscreen {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}

pub fn render_reused() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(2);
    let out = PathBuf::from(args.next().ok_or("pass the capture directory")?);
    let count = args
        .next()
        .ok_or("pass the population")?
        .to_string_lossy()
        .parse::<i32>()?;
    assert!(matches!(count, 128 | 8192));
    fs::create_dir_all(&out)?;
    let adapter = MinimalSoftwareWindow::new(RepaintBufferType::ReusedBuffer);
    slint::platform::set_platform(Box::new(Offscreen(adapter.clone())))?;
    let ui = BenchmarkWindow::new()?;
    ui.set_population_count(count);
    ui.set_move_population(true);
    let window = ui.window();
    ui.show()?;
    window.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 2.0 });
    assert_eq!(window.scale_factor(), 2.0);
    window.set_size(PhysicalSize::new(WIDTH as u32, HEIGHT as u32));
    let mut buffer = vec![PremultipliedRgbaColor::default(); WIDTH * HEIGHT];
    let mut rows = Vec::new();
    for frame in 0..50 {
        let phase = frame % 2 == 1;
        let began = Instant::now();
        ui.set_phase(phase);
        let start_draw = Instant::now();
        assert!(adapter.draw_if_needed(|renderer| {
            renderer.render(&mut buffer, WIDTH);
        }));
        let end_draw = Instant::now();
        if frame < 2 || frame >= 48 {
            let snapshot = window.take_snapshot()?;
            assert_eq!(
                (snapshot.width(), snapshot.height()),
                (WIDTH as u32, HEIGHT as u32)
            );
            for (index, (p, rgba)) in buffer
                .iter()
                .zip(snapshot.as_bytes().chunks_exact(4))
                .enumerate()
            {
                assert_eq!(
                    [p.red, p.green, p.blue, p.alpha],
                    rgba,
                    "reused buffer differs at ({},{}) in phase {phase}",
                    index % WIDTH,
                    index / WIDTH
                );
            }
            if frame < 2 {
                fs::write(out.join(format!("phase-{phase}.rgba")), snapshot.as_bytes())?;
            }
        } else {
            rows.push(
                json!({"frame":frame,"invalidate_ns":(start_draw-began).as_nanos() as u64,
                "render_ns":(end_draw-start_draw).as_nanos() as u64}),
            );
        }
    }
    fs::write(out.join("partial.json"), serde_json::to_vec_pretty(&rows)?)?;
    Ok(())
}

pub fn render_window() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(2);
    let out = PathBuf::from(args.next().ok_or("pass the capture directory")?);
    let renderer = args.next().ok_or("pass the winit renderer name")?;
    let renderer = renderer.to_str().ok_or("invalid winit renderer name")?;
    assert!(matches!(renderer, "software" | "femtovg"));
    fs::create_dir_all(&out)?;
    crate::select_winit_renderer(renderer, |attrs| {
        attrs.with_resizable(false).with_active(false)
    })?;
    let ui = BenchmarkWindow::new()?;
    ui.set_population_count(128);
    ui.set_move_population(true);
    let rendered_gl = Rc::new(std::cell::Cell::new(false));
    if renderer == "femtovg" {
        let observed_gl = rendered_gl.clone();
        ui.window()
            .set_rendering_notifier(move |state, api| {
                if matches!(state, slint::RenderingState::AfterRendering)
                    && matches!(api, slint::GraphicsAPI::NativeOpenGL { .. })
                {
                    observed_gl.set(true);
                }
            })
            .map_err(|err| format!("open an OpenGL rendering notifier: {err:?}"))?;
    }
    ui.show()?;
    let renderer_receipt = out.join("renderer.json");
    let result = Rc::new(std::cell::RefCell::new(None));
    let capture_result = result.clone();
    let weak = ui.as_weak();
    let phase = std::cell::Cell::new(false);
    let timer = slint::Timer::default();
    timer.start(
        slint::TimerMode::Repeated,
        std::time::Duration::from_millis(250),
        move || {
            let ui = weak.unwrap();
            let state = phase.get();
            let capture = (|| -> Result<(), Box<dyn Error>> {
                let window = ui.window();
                let snapshot = window.take_snapshot()?;
                assert_eq!(window.scale_factor(), 2.0);
                assert_eq!(
                    (snapshot.width(), snapshot.height()),
                    (WIDTH as u32, HEIGHT as u32)
                );
                fs::write(out.join(format!("phase-{state}.rgba")), snapshot.as_bytes())?;
                Ok(())
            })();
            if state || capture.is_err() {
                *capture_result.borrow_mut() = Some(capture);
                slint::quit_event_loop().expect("quit the winit loop");
            } else {
                phase.set(true);
                ui.set_phase(true);
            }
        },
    );
    slint::run_event_loop()?;
    let captured = result
        .borrow_mut()
        .take()
        .ok_or("the window closed before its capture")?;
    captured?;
    assert!(
        renderer != "femtovg" || rendered_gl.get(),
        "no OpenGL draw observed"
    );
    fs::write(
        renderer_receipt,
        serde_json::to_vec_pretty(
            &json!({"requested": renderer, "observedOpenGL": rendered_gl.get()}),
        )?,
    )?;
    Ok(())
}
