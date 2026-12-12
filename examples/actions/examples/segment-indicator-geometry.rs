// SPDX-License-Identifier: Apache-2.0
use slint::platform::{PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, Model, ModelRc, Timer, TimerMode, VecModel};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::rc::Rc;
use std::time::{Duration, Instant};

slint::include_modules!();

const LABELS: [&str; 3] = ["A", "Medium", "Longest label present"];
const ENABLED: [u8; 4] = [239, 18, 121, 255];
const DISABLED: [u8; 4] = [33, 167, 68, 255];

#[derive(Clone, Copy)]
struct Profile {
    rtl: bool,
    coarse: bool,
    reduced: bool,
    layout: &'static str,
    width: f32,
}

impl Profile {
    fn id(self) -> String {
        format!(
            "{}/{}/{}/{}",
            if self.rtl { "rtl" } else { "ltr" },
            if self.coarse { "coarse" } else { "fine" },
            if self.reduced { "reduced" } else { "normal" },
            self.layout
        )
    }
}

#[derive(Clone, Copy)]
enum Action {
    Mount(Profile),
    Select(usize),
    Activate,
    PointerBounds,
    Reduce,
}

struct Step {
    phase: &'static str,
    action: Action,
    hold: u64,
}

fn select(phase: &'static str, index: usize, hold: u64) -> Step {
    Step {
        phase,
        action: Action::Select(index),
        hold,
    }
}

fn plan() -> VecDeque<Step> {
    let mut steps = VecDeque::new();
    for rtl in [false, true] {
        for coarse in [false, true] {
            for reduced in [false, true] {
                for (layout, width) in [
                    ("fit", 0.),
                    ("justified", 336.),
                    ("narrow", 116.),
                    ("standalone", 0.),
                ] {
                    let profile = Profile {
                        rtl,
                        coarse,
                        reduced,
                        layout,
                        width,
                    };
                    // Let WSLg settle the first toplevel configure and surface
                    // setup before starting the timed samples after mount.
                    let mount_hold = if steps.is_empty() { 900 } else { 245 };
                    steps.push_back(Step {
                        phase: "mount",
                        action: Action::Mount(profile),
                        hold: mount_hold,
                    });
                    if layout == "standalone" {
                        continue;
                    }
                    steps.extend([select("rest-a", 0, 240), select("rest-b", 1, 240)]);
                    if layout == "narrow" {
                        steps.push_back(Step {
                            phase: "hit",
                            action: Action::PointerBounds,
                            hold: 0,
                        });
                        continue;
                    }
                    steps.extend([
                        select("pre-forward-a", 0, 240),
                        select("forward-a", 2, 67),
                        select("turn-a", 0, 240),
                        select("forward-b", 2, 67),
                        select("turn-b", 1, 240),
                        Step {
                            phase: "hit",
                            action: Action::PointerBounds,
                            hold: 0,
                        },
                        select("pre-activation", 0, 240),
                        Step {
                            phase: "activation",
                            action: Action::Activate,
                            hold: 240,
                        },
                    ]);
                    if !reduced {
                        steps.extend([
                            select("pre-opt-out", 0, 240),
                            select("before-opt-out", 2, 67),
                            Step {
                                phase: "opt-out",
                                action: Action::Reduce,
                                hold: 60,
                            },
                        ]);
                    }
                }
            }
        }
    }
    steps
}

fn model<T: Clone + 'static>(rows: Vec<T>) -> ModelRc<T> {
    ModelRc::new(VecModel::from(rows))
}

fn mount(ui: &SegmentGeometryWindow, profile: Profile) {
    ui.set_mounted(false);
    ui.window().take_snapshot().expect("unmount prior sample");
    ui.set_selection(LABELS[2].into());
    ui.set_coarse(profile.coarse);
    ui.set_rtl(profile.rtl);
    ui.set_standalone(profile.layout == "standalone");
    ui.set_layout_width(profile.width);
    ui.set_reduced(profile.reduced);
    ui.set_segments(model(
        LABELS
            .into_iter()
            .enumerate()
            .map(|(index, label)| ActionItem {
                key: label.into(),
                text: label.into(),
                disabled: index == 2 && profile.layout == "narrow",
                ..Default::default()
            })
            .collect(),
    ));
    ui.set_mounted(true);
}

fn marker(ui: &SegmentGeometryWindow, profile: Profile) -> Option<(f32, f32, f32)> {
    let pixels = ui.window().take_snapshot().expect("render segment marker");
    let scale = ui.window().scale_factor();
    let stride = pixels.width() as usize * 4;
    let color = if profile.layout == "narrow" && ui.get_selection() == LABELS[2] {
        DISABLED
    } else {
        ENABLED
    };
    // A rounded solid marker has no masking near the side centers. The
    // longest continuous solid run avoids the label over the marker center
    // and ignores an unrelated disabled label in the same color.
    let bounds = |y: usize| {
        pixels.as_bytes()[y * stride..(y + 1) * stride]
            .chunks_exact(4)
            .enumerate()
            .fold((0, 0, 0), |(start, length, streak), (index, pixel)| {
                if pixel != color {
                    return (start, length, 0);
                }
                let next = streak + 1;
                if next > length {
                    (index + 1 - next, next, next)
                } else {
                    (start, length, next)
                }
            })
    };
    let span =
        (16. * scale).round() as usize..((16. + ui.get_group_height()) * scale).round() as usize;
    let rows: Vec<_> = span.map(|y| (y, bounds(y))).collect();
    let (_, (left, width, _)) = rows.iter().max_by_key(|(_, (_, width, _))| width)?;
    if *width < (12. * scale) as usize {
        return None;
    }
    let top = rows.iter().find(|(_, (_, n, _))| *n >= *width / 3)?.0;
    Some((
        *left as f32 / scale - 16.,
        *width as f32 / scale,
        top as f32 / scale - 16.,
    ))
}

fn click(ui: &SegmentGeometryWindow, x: f32) {
    let position = LogicalPosition::new(16. + x, 16. + ui.get_group_height() / 2.);
    let button = PointerEventButton::Left;
    ui.window()
        .dispatch_event(WindowEvent::PointerMoved { position });
    ui.window()
        .dispatch_event(WindowEvent::PointerPressed { position, button });
    ui.window()
        .dispatch_event(WindowEvent::PointerReleased { position, button });
}

fn hit_bounds(
    ui: &SegmentGeometryWindow,
    profile: Profile,
    commits: &RefCell<Vec<String>>,
) -> Option<f32> {
    let original = ui.get_selection();
    ui.set_reduced(true);
    let width = ui.get_group_width().max(128.).ceil() as i32;
    let mut hits: [Vec<f32>; 3] = Default::default();
    for sample in -14..=width + 14 {
        commits.borrow_mut().clear();
        let coordinate = sample as f32 + 0.5;
        click(ui, coordinate);
        match commits.borrow().as_slice() {
            [] => {}
            [key] => {
                let index = LABELS.iter().position(|label| label == key).unwrap();
                hits[index].push(coordinate);
            }
            _ => panic!("duplicate commit in pointer sweep"),
        }
    }
    let long = &hits[2];
    let target = long.first().zip(long.last()).map(|(a, b)| (a + b) / 2.);
    for (label, range) in LABELS.iter().zip(hits) {
        assert!(range.windows(2).all(|points| points[1] - points[0] == 1.));
        let start = range.first().copied().unwrap_or(f32::NAN);
        println!(
            "hit\t{}\t{label}\t{start:.3}\t{}",
            profile.id(),
            range.len()
        );
    }
    ui.window().dispatch_event(WindowEvent::PointerExited);
    ui.set_selection(original);
    ui.set_reduced(profile.reduced);
    commits.borrow_mut().clear();
    target
}

fn trace(
    ui: &SegmentGeometryWindow,
    profile: Profile,
    phase: &str,
    began: Instant,
    frame_start: i64,
    commits: usize,
) {
    let elapsed = began.elapsed().as_secs_f64() * 1000.;
    let (x, width, top) = marker(ui, profile).unwrap_or((f32::NAN, 0., f32::NAN));
    println!(
        "frame\t{}\t{phase}\t{elapsed:.3}\t{x:.3}\t{width:.3}\t{top:.3}\t{}\t{commits}\t{:.3}\t{:.3}\t{}",
        profile.id(),
        ui.get_selection(),
        ui.get_group_width(),
        ui.get_group_height(),
        ui.get_frame_clock() - frame_start,
    );
}

fn ordinary(ui: &SegmentGeometryWindow) {
    let weak = ui.as_weak();
    Timer::single_shot(Duration::from_millis(30), move || {
        let ui = weak.upgrade().unwrap();
        assert_eq!(ui.window().scale_factor(), 1.);
        for dark in [false, true] {
            for coarse in [false, true] {
                ui.set_dark(dark);
                mount(
                    &ui,
                    Profile {
                        rtl: false,
                        coarse,
                        reduced: true,
                        layout: "narrow",
                        width: 116.,
                    },
                );
                let image = ui
                    .window()
                    .take_snapshot()
                    .expect("render ordinary disabled marker");
                let origin = 16 + if coarse { 88 } else { 80 };
                let pixel = |x: usize, y: usize| {
                    let offset = 4 * (y * image.width() as usize + x);
                    &image.as_bytes()[offset..offset + 4]
                };
                let border = pixel(origin + 19, 16);
                let top_inset = (origin..origin + 19)
                    .position(|x| pixel(x, 16) == border)
                    .unwrap();
                assert_eq!(pixel(origin + 19, 17), border);
                assert_ne!(pixel(origin + 19, 18), border, "top border is two pixels");
                println!(
                    "ordinary\t{dark}\t{coarse}\t{:02x}{:02x}{:02x}\t{top_inset}",
                    border[0], border[1], border[2]
                );
            }
        }
        slint::quit_event_loop().unwrap();
    });
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let ui = SegmentGeometryWindow::new()?;
    let font = std::env::args().nth(1).unwrap_or_else(|| "Arial".into());
    if font == "--ordinary" {
        ui.show()?;
        ordinary(&ui);
        return Ok(slint::run_event_loop()?);
    }
    ui.set_font_name(font.clone().into());
    ui.invoke_set_palette(ChrovelleafSystemPreferences {
        forced_color_mode: SystemForcedColorMode::Active,
        colors: ChrovelleafSystemColors {
            canvas: slint::Color::from_rgb_u8(249, 247, 240),
            button_text: slint::Color::from_rgb_u8(55, 22, 6),
            highlight: slint::Color::from_rgb_u8(ENABLED[0], ENABLED[1], ENABLED[2]),
            highlight_text: slint::Color::from_rgb_u8(250, 243, 250),
            gray_text: slint::Color::from_rgb_u8(DISABLED[0], DISABLED[1], DISABLED[2]),
            ..Default::default()
        },
        ..Default::default()
    });
    let commits = Rc::new(RefCell::new(Vec::new()));
    {
        let commits = commits.clone();
        ui.on_commit(move |key| commits.borrow_mut().push(key.into()));
    }
    ui.show()?;
    println!("fixture\t{font}\t{:.3}", ui.window().scale_factor());
    let weak = ui.as_weak();
    let timer = Timer::default();
    let steps = RefCell::new(plan());
    let current: RefCell<Option<(Profile, Step, Instant, i64)>> = RefCell::new(None);
    let target = Cell::new(None);
    timer.start(TimerMode::Repeated, Duration::from_millis(10), move || {
        let ui = weak.upgrade().unwrap();
        let mut current = current.borrow_mut();
        let previous_profile = current.as_ref().map(|(profile, _, _, _)| *profile);
        if let Some((profile, step, began, frame_start)) = current.as_ref() {
            let elapsed = began.elapsed();
            let waiting = elapsed < Duration::from_millis(step.hold);
            if profile.layout != "standalone" && (waiting || step.hold >= 200) {
                trace(
                    &ui,
                    *profile,
                    step.phase,
                    *began,
                    *frame_start,
                    commits.borrow().len(),
                );
            }
            if waiting {
                return;
            }
        }
        let Some(step) = steps.borrow_mut().pop_front() else {
            slint::quit_event_loop().unwrap();
            return;
        };
        let profile = match step.action {
            Action::Mount(profile) => profile,
            _ => previous_profile.expect("mount a fixture profile"),
        };
        let began = Instant::now();
        let frame_start = ui.get_frame_clock();
        match step.action {
            Action::Mount(_) => {
                commits.borrow_mut().clear();
                mount(&ui, profile);
                if profile.layout == "standalone" {
                    for (label, (width, min)) in LABELS.iter().zip(
                        ui.get_standalone_widths()
                            .iter()
                            .zip(ui.get_standalone_mins().iter()),
                    ) {
                        println!(
                            "standalone\t{}\t{label}\t{width:.3}\t{min:.3}",
                            profile.id()
                        );
                    }
                }
            }
            Action::Select(index) => ui.set_selection(LABELS[index].into()),
            Action::Activate => click(
                &ui,
                target.get().expect("pointer target found independently"),
            ),
            Action::PointerBounds => target.set(hit_bounds(&ui, profile, &commits)),
            Action::Reduce => ui.set_reduced(true),
        }
        if profile.layout != "standalone" && !matches!(step.action, Action::PointerBounds) {
            trace(
                &ui,
                profile,
                step.phase,
                began,
                frame_start,
                commits.borrow().len(),
            );
        }
        current.replace((profile, step, began, frame_start));
    });
    slint::run_event_loop()?;
    Ok(())
}
