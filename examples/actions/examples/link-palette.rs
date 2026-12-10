// SPDX-License-Identifier: Apache-2.0

use slint::platform::{update_timers_and_animations, Key, PointerEventButton, WindowEvent};
use slint::{
    Color, ComponentHandle, LogicalPosition, LogicalSize, Model, Rgba8Pixel, SharedPixelBuffer,
};
use std::{error::Error, fs, io::Write, path::Path, time::Duration};

slint::include_modules!();

type Rgb = [u8; 3];
const LINK: Rgb = [24, 175, 220];
const CANVAS_TEXT: Rgb = [33, 30, 35];
const HIGHLIGHT: Rgb = [230, 106, 36];
const GRAY: Rgb = [197, 75, 231];
const QUIET: usize = 2;
const PRESENTATION: usize = 3;
const DISABLED: usize = 5;

fn color([r, g, b]: Rgb) -> Color {
    Color::from_rgb_u8(r, g, b)
}

fn rgb(color: Color) -> Rgb {
    [color.red(), color.green(), color.blue()]
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Bounds(f32, f32, f32, f32);

impl Bounds {
    fn expanded(self, margin: f32) -> Self {
        Self(
            self.0 - margin,
            self.1 - margin,
            self.2 + 2. * margin,
            self.3 + 2. * margin,
        )
    }
}

struct Frame {
    pixels: SharedPixelBuffer<Rgba8Pixel>,
    scale: f32,
}

impl Frame {
    fn rows(&self, Bounds(x, y, w, h): Bounds) -> impl Iterator<Item = &[Rgba8Pixel]> {
        let index = |length: f32| (length * self.scale).round() as usize;
        let stride = self.pixels.width() as usize;
        let left = index(x);
        let right = index(x + w);
        (index(y)..index(y + h))
            .map(move |row| &self.pixels.as_slice()[row * stride + left..row * stride + right])
    }

    fn same(&self, other: &Self, bounds: Bounds) -> bool {
        self.rows(bounds).eq(other.rows(bounds))
    }

    fn hits(&self, bounds: Bounds, rgb: Rgb) -> usize {
        self.rows(bounds)
            .flatten()
            .filter(|p| [p.r, p.g, p.b] == rgb)
            .count()
    }

    fn paint(&self, bounds: Bounds, rgb: Rgb) -> (usize, usize) {
        let mut glyph = 0;
        let mut underline = 0;
        for row in self.rows(bounds) {
            let mut run = 0;
            let mut longest = 0;
            let mut hits = 0;
            for p in row {
                if [p.r, p.g, p.b] == rgb {
                    run += 1;
                    hits += 1;
                    longest = longest.max(run);
                } else {
                    run = 0;
                }
            }
            if longest > (24. * self.scale).round() as usize {
                underline += hits;
            } else {
                glyph += hits;
            }
        }
        (glyph, underline)
    }

    fn save(&self, dir: &Path, name: &str) -> Result<(), Box<dyn Error>> {
        let mut file = fs::File::create(dir.join(format!("{name}.rgba")))?;
        writeln!(
            file,
            "{} {} {}",
            self.pixels.width(),
            self.pixels.height(),
            self.scale
        )?;
        file.write_all(self.pixels.as_bytes())?;
        Ok(())
    }
}

fn roles() -> ChrovelleafSystemColors {
    ChrovelleafSystemColors {
        link_text: color(LINK),
        highlight: color(HIGHLIGHT),
        gray_text: color(GRAY),
        button_text: color([49, 117, 62]),
        button_face: color([251, 242, 195]),
        button_border: color([89, 78, 145]),
        highlight_text: color([23, 61, 54]),
        canvas: color([247, 243, 231]),
        canvas_text: color(CANVAS_TEXT),
        ..Default::default()
    }
}

fn preferences(
    dark: bool,
    active: bool,
    colors: ChrovelleafSystemColors,
) -> ChrovelleafSystemPreferences {
    ChrovelleafSystemPreferences {
        color_scheme: if dark {
            SystemColorScheme::Dark
        } else {
            SystemColorScheme::Light
        },
        motion: SystemMotionPreference::Reduced,
        forced_color_mode: if active {
            SystemForcedColorMode::Active
        } else {
            SystemForcedColorMode::Inactive
        },
        colors,
    }
}

struct Probe<'a> {
    ui: &'a LinkPaletteWindow,
    bounds: Vec<Bounds>,
    dir: &'a Path,
    dark: bool,
    legacy: bool,
    presentation_baseline: bool,
}

impl Probe<'_> {
    fn bounds(ui: &LinkPaletteWindow) -> Vec<Bounds> {
        ui.get_samples()
            .iter()
            .map(|p| Bounds(p.x, p.y, p.w, p.h))
            .collect()
    }

    fn palette(&self, active: bool, colors: ChrovelleafSystemColors) {
        self.ui
            .invoke_apply_preferences(preferences(self.dark, active, colors));
    }

    fn frame(&self, state: &str) -> Result<Frame, Box<dyn Error>> {
        update_timers_and_animations();
        assert_eq!(
            Self::bounds(self.ui),
            self.bounds,
            "geometry changed in {state}"
        );
        let window = self.ui.window();
        Ok(Frame {
            pixels: window.take_snapshot()?,
            scale: window.scale_factor(),
        })
    }

    fn capture(&self, name: &str) -> Result<Frame, Box<dyn Error>> {
        let result = self.frame(name)?;
        result.save(self.dir, name)?;
        Ok(result)
    }

    fn assert_color(&self, frame: &Frame, index: usize, rgb: Rgb, underline: bool) {
        let (glyph, line) = frame.paint(self.bounds[index], rgb);
        assert!(
            glyph > 5,
            "sample {index} missing painted text {rgb:?}, observed {glyph} pixels"
        );
        assert_eq!(
            line > 0,
            underline,
            "sample {index} has wrong underline for {rgb:?}"
        );
    }

    fn compare_role(
        &self,
        frame: &Frame,
        ordinary: &Frame,
        index: usize,
        rgb: Rgb,
        underline: bool,
    ) {
        if self.legacy {
            assert!(
                frame.same(ordinary, self.bounds[index]),
                "baseline sample {index} changed"
            );
            assert_eq!(
                frame.hits(self.bounds[index], rgb),
                0,
                "baseline unexpectedly painted {rgb:?}"
            );
        } else {
            self.assert_color(frame, index, rgb, underline);
        }
    }

    fn dispatch(&self, event: WindowEvent) {
        self.ui.window().dispatch_event(event);
    }

    fn key(&self, key: Key, down: bool) {
        let text = char::from(key).into();
        self.dispatch(if down {
            WindowEvent::KeyPressed { text }
        } else {
            WindowEvent::KeyReleased { text }
        });
    }

    fn pointer(&self, index: usize, down: Option<bool>) {
        let Bounds(x, y, w, h) = self.bounds[index];
        let position = LogicalPosition::new(x + w / 2., y + h / 2.);
        let button = PointerEventButton::Left;
        self.dispatch(match down {
            Some(true) => WindowEvent::PointerPressed { position, button },
            Some(false) => WindowEvent::PointerReleased { position, button },
            None => WindowEvent::PointerMoved { position },
        });
    }

    fn cancel_pointer(&self) {
        let position = LogicalPosition::new(410., 13.);
        self.dispatch(WindowEvent::PointerMoved { position });
        self.dispatch(WindowEvent::PointerReleased {
            position,
            button: PointerEventButton::Left,
        });
        self.dispatch(WindowEvent::PointerExited);
    }

    fn focus_presentation(&self) {
        self.ui.invoke_focus_quiet();
        self.key(Key::Tab, true);
        self.key(Key::Tab, false);
        assert!(self.ui.get_sample_focus_visible());
    }

    fn presentation_case(
        &mut self,
        name: &str,
        href: bool,
        forced: bool,
    ) -> Result<(), Box<dyn Error>> {
        self.ui.invoke_focus_primary();
        self.dispatch(WindowEvent::PointerExited);
        self.ui
            .set_sample_href(if href { "/paired" } else { "" }.into());
        self.palette(forced, roles());
        self.bounds = Self::bounds(self.ui);
        let fixed_box = self.bounds[PRESENTATION];
        let idle_line = self.ui.get_sample_inline()
            || (!self.ui.get_sample_quiet() && (href || self.presentation_baseline));
        let active_line = idle_line || self.ui.get_sample_quiet();
        let idle = if forced {
            LINK
        } else {
            rgb(self.ui.get_sample_idle_ink())
        };
        let active = if forced {
            LINK
        } else {
            rgb(self.ui.get_sample_active_ink())
        };

        let label = |state| format!("{name} href={href} forced={forced} {state}");
        self.assert_color(&self.frame(&label("rest"))?, PRESENTATION, idle, idle_line);
        self.pointer(PRESENTATION, None);
        self.assert_color(
            &self.frame(&label("hover"))?,
            PRESENTATION,
            active,
            active_line,
        );
        self.pointer(PRESENTATION, Some(true));
        assert!(self.ui.get_sample_pressed());
        self.assert_color(
            &self.frame(&label("pointer press"))?,
            PRESENTATION,
            active,
            active_line,
        );
        self.cancel_pointer();
        assert!(!self.ui.get_sample_pressed());
        self.focus_presentation();
        let focus = self.frame(&label("keyboard focus"))?;
        self.assert_color(&focus, PRESENTATION, active, active_line);
        if forced {
            assert!(
                focus.hits(
                    Bounds(fixed_box.0, fixed_box.1 - 4., fixed_box.2, 2.),
                    HIGHLIGHT
                ) > 20
            );
        }
        Ok(())
    }

    fn verify_presentations(&mut self) -> Result<(), Box<dyn Error>> {
        let routes = self.ui.get_routes();
        for secondary in [false, true] {
            self.ui.set_sample_secondary(secondary);
            for (name, inline, quiet, regular) in [
                ("inline", true, true, true),
                ("standalone", false, false, true),
                ("static standalone", false, false, false),
                ("quiet static standalone", false, true, false),
            ] {
                self.ui.set_sample_inline(inline);
                self.ui.set_sample_quiet(quiet);
                self.ui.set_sample_regular(regular);
                for href in [false, true] {
                    for forced in [false, true] {
                        self.presentation_case(name, href, forced)?;
                    }
                }
            }
        }
        assert_eq!(self.ui.get_routes(), routes);
        assert_eq!(self.ui.get_sample_activations(), 0);

        self.ui.set_sample_quiet(false);
        self.ui.set_sample_regular(true);
        self.bounds = Self::bounds(self.ui);
        self.focus_presentation();
        self.palette(true, roles());
        self.ui.set_sample_href("/paired".into());
        self.assert_color(&self.frame("focused href set")?, PRESENTATION, LINK, true);
        self.ui.set_sample_href("".into());
        self.assert_color(
            &self.frame("focused href cleared")?,
            PRESENTATION,
            LINK,
            self.presentation_baseline,
        );
        assert_eq!(self.ui.get_routes(), routes);

        for full_motion in [false, true] {
            self.key(Key::Control, true);
            self.key(Key::Return, true);
            assert!(self.ui.get_sample_pressed() && self.ui.get_sample_focus_visible());
            let motion = if full_motion {
                SystemMotionPreference::Full
            } else {
                SystemMotionPreference::Reduced
            };
            for forced in [false, true, false, true] {
                let mut preferences = preferences(self.dark, forced, roles());
                preferences.motion = motion;
                self.ui.invoke_apply_preferences(preferences);
                let frame = self.frame("interrupted palette input while held")?;
                if forced {
                    assert_eq!(frame.hits(self.bounds[PRESENTATION], CANVAS_TEXT), 0);
                    self.assert_color(&frame, PRESENTATION, LINK, self.presentation_baseline);
                }
                assert!(self.ui.get_sample_pressed() && self.ui.get_sample_focus_visible());
                assert_eq!(self.ui.get_routes(), routes);
                assert_eq!(self.ui.get_sample_activations(), i32::from(full_motion));
            }
            self.key(Key::Return, false);
            self.key(Key::Control, false);
        }
        assert_eq!(self.ui.get_routes(), routes);
        assert_eq!(self.ui.get_sample_activations(), 2);
        Ok(())
    }

    fn verify(&self) -> Result<(), Box<dyn Error>> {
        // The role data is present in the inactive control frame. It must be ignored.
        self.palette(false, roles());
        let ordinary = self.capture("ordinary")?;
        self.palette(true, roles());
        let full = self.capture("full")?;
        for index in 0..self.bounds.len() {
            let rgb = if index == DISABLED { GRAY } else { LINK };
            assert_eq!(ordinary.hits(self.bounds[index], rgb), 0);
            let underline = index != QUIET && (index != PRESENTATION || self.presentation_baseline);
            self.compare_role(&full, &ordinary, index, rgb, underline);
        }

        self.palette(false, roles());
        self.pointer(QUIET, None);
        let ordinary_hover = self.capture("ordinary-hover")?;
        self.palette(true, roles());
        let hover = self.capture("full-hover")?;
        self.compare_role(&hover, &ordinary_hover, QUIET, LINK, true);
        self.dispatch(WindowEvent::PointerExited);
        self.ui.invoke_focus_quiet();
        assert!(self.ui.get_quiet_focus_visible());
        self.palette(false, roles());
        let ordinary_focus = self.capture("ordinary-focus")?;
        self.palette(true, roles());
        let focus = self.capture("full-focus")?;
        let quiet = self.bounds[QUIET];
        let ring = Bounds(quiet.0, quiet.1 - 4., quiet.2, 2.);
        self.compare_role(&focus, &ordinary_focus, QUIET, LINK, true);
        if self.legacy {
            assert!(focus.same(&ordinary_focus, ring));
            assert_eq!(focus.hits(ring, HIGHLIGHT), 0);
        } else {
            assert!(
                focus.hits(ring, HIGHLIGHT) > 20,
                "forced ring missed Highlight"
            );
        }

        self.palette(
            true,
            ChrovelleafSystemColors {
                link_text: Color::default(),
                ..roles()
            },
        );
        let missing_link = self.capture("missing-link")?;
        assert!(missing_link.same(&ordinary_focus, quiet));
        assert!(missing_link.same(&focus, ring));
        self.palette(
            true,
            ChrovelleafSystemColors {
                highlight: Color::default(),
                ..roles()
            },
        );
        let missing_highlight = self.capture("missing-highlight")?;
        assert!(missing_highlight.same(&focus, quiet));
        assert!(missing_highlight.same(&ordinary_focus, ring));
        self.palette(
            true,
            ChrovelleafSystemColors {
                gray_text: Color::default(),
                ..roles()
            },
        );
        let missing_gray = self.capture("missing-gray")?;
        assert!(missing_gray.same(&ordinary_focus, self.bounds[DISABLED]));
        assert!(missing_gray.same(&focus, quiet.expanded(4.)));
        self.palette(true, ChrovelleafSystemColors::default());
        let no_data = self.capture("no-data")?;
        for bounds in &self.bounds {
            assert!(
                no_data.same(&ordinary_focus, bounds.expanded(4.)),
                "empty roles must preserve ordinary paint"
            );
        }

        self.palette(true, roles());
        let restored = self.capture("restored")?;
        assert!(restored.same(&focus, quiet.expanded(4.)) && self.ui.get_quiet_focused());
        assert_eq!((self.ui.get_routes(), self.ui.get_actions()), (0, 0));
        self.key(Key::Control, true);
        self.key(Key::Return, true);
        assert!(self.ui.get_quiet_pressed());
        self.palette(true, ChrovelleafSystemColors::default());
        assert!(self.ui.get_quiet_pressed() && self.ui.get_quiet_focus_visible());
        assert!(self
            .capture("pressed-no-data")?
            .same(&ordinary_focus, quiet.expanded(4.)));
        self.palette(true, roles());
        assert!(self
            .capture("pressed-restored")?
            .same(&focus, quiet.expanded(4.)));
        assert_eq!(self.ui.get_routes(), 0);
        self.key(Key::Return, false);
        self.key(Key::Control, false);
        assert_eq!(self.ui.get_last_route(), "/quiet|_blank|C");
        assert_eq!(self.ui.get_routes(), 1);
        self.key(Key::Space, true);
        self.key(Key::Space, false);
        assert_eq!(self.ui.get_routes(), 1);
        for index in [DISABLED, 1, 0] {
            self.pointer(index, None);
            self.pointer(index, Some(true));
            self.pointer(index, Some(false));
        }
        assert_eq!((self.ui.get_routes(), self.ui.get_actions()), (2, 1));
        assert_eq!(self.ui.get_last_route(), "/inline|_self|");
        self.ui.invoke_focus_button();
        self.key(Key::Return, true);
        self.key(Key::Return, false);
        assert_eq!(self.ui.get_button_routes(), 1);
        assert_eq!(self.ui.get_routes(), 2);
        Ok(())
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let ui = LinkPaletteWindow::new()?;
    ui.set_frameless(cfg!(all(
        target_os = "linux",
        feature = "wayland",
        not(feature = "x11")
    )));
    ui.window().set_size(LogicalSize::new(420., 318.));
    if args == ["--accessibility"] {
        ui.set_provider_palette("Full injected palette".into());
        ui.invoke_apply_preferences(preferences(false, true, roles()));
        let weak = ui.as_weak();
        ui.on_toggle_palette(move || {
            let ui = weak.unwrap();
            let restore = ui.get_provider_palette() == "Unavailable injected palette";
            let colors = if restore {
                roles()
            } else {
                ChrovelleafSystemColors::default()
            };
            ui.invoke_apply_preferences(preferences(false, true, colors));
            ui.set_provider_palette(
                if restore {
                    "Full injected palette"
                } else {
                    "Unavailable injected palette"
                }
                .into(),
            );
        });
        return Ok(ui.run()?);
    }
    let [mode, directory, profile] = args.as_slice() else {
        return Err(
            "usage: link-palette --accessibility | --baseline|--presentation-baseline|--verify OUTPUT PROFILE".into(),
        );
    };
    assert!(mode == "--baseline" || mode == "--presentation-baseline" || mode == "--verify");
    let (dark, coarse) = match profile.as_str() {
        "light-ltr-fine" => (false, false),
        "light-rtl-coarse" => (false, true),
        "dark-ltr-fine" => (true, false),
        "dark-rtl-coarse" => (true, true),
        _ => return Err("unknown Link palette test profile".into()),
    };
    let dir = Path::new(directory);
    fs::create_dir_all(dir)?;
    ui.set_coarse(coarse);
    ui.set_rtl(coarse);
    let profile = profile.clone();
    let weak = ui.as_weak();
    let dir = dir.to_owned();
    let legacy = mode == "--baseline";
    let presentation_baseline = mode == "--presentation-baseline";
    slint::Timer::single_shot(Duration::from_millis(200), move || {
        let ui = weak.unwrap();
        ui.window()
            .dispatch_event(WindowEvent::WindowActiveChanged(true));
        let mut probe = Probe {
            ui: &ui,
            bounds: Probe::bounds(&ui),
            dir: &dir,
            dark,
            legacy,
            presentation_baseline,
        };
        probe.verify().expect("Link palette probe");
        if !legacy {
            probe
                .verify_presentations()
                .expect("Link presentation probe");
        }
        println!(
            "{}: {} DPR {}, text, underline, ring, fallback, focus, geometry and routing checked",
            if presentation_baseline {
                "stock standalone underline gap"
            } else if legacy {
                "stock baseline gap"
            } else {
                "palette"
            },
            profile,
            ui.window().scale_factor()
        );
        slint::quit_event_loop().unwrap();
    });
    Ok(ui.run()?)
}
