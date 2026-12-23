// SPDX-License-Identifier: Apache-2.0
//! Deterministic input dispatched through Slint, including bindings and software paint.
use crate::{listview::Rows, metrics::summary, Collection, EditProbe, MixedProbeWindow};
use slint::{
    platform::{
        software_renderer::{MinimalSoftwareWindow, PremultipliedRgbaColor, RepaintBufferType},
        Key, Platform, WindowAdapter, WindowEvent,
    },
    ComponentHandle, PhysicalSize, SharedString, Window,
};
use std::{
    cell::Cell,
    error::Error,
    fs,
    path::PathBuf,
    rc::Rc,
    time::{Duration, Instant},
};

struct Clock {
    adapter: Rc<MinimalSoftwareWindow>,
    time: Rc<Cell<u64>>,
}
impl Platform for Clock {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.adapter.clone())
    }
    fn duration_since_start(&self) -> Duration {
        Duration::from_millis(self.time.get())
    }
}

fn key(window: &Window, text: SharedString) {
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
}

pub(crate) fn document() -> String {
    (0..48)
        .map(|i| format!("Task {i:03} · Résumé · ملف 42 · 项目记录 · A quick test line."))
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(2);
    let mode = args
        .next()
        .ok_or("interactive field|area|long|latin|document|mixed [CAPTURE_DIR]")?;
    let capture = args.next().map(PathBuf::from);
    if args.next().is_some() {
        return Err("unexpected argument".into());
    }
    let adapter = MinimalSoftwareWindow::new(RepaintBufferType::ReusedBuffer);
    let time = Rc::new(Cell::new(0));
    slint::platform::set_platform(Box::new(Clock {
        adapter: adapter.clone(),
        time: time.clone(),
    }))?;
    let rows = Rc::new(Rows::new(1_000_000));
    let mut mixed = None;
    let mut edit = None;
    let seed = match mode.as_str() {
        "document" => document(),
        "long" => "Résumé · ملف 42 · 项目记录 · A quick test line. ".repeat(192),
        "latin" => "Office AVATAR fast ffi To Wa 0123456789. ".repeat(200),
        _ => "Résumé · ملف 42 · 项目记录 · A quick test line. ".repeat(32),
    };
    let area = matches!(mode.as_str(), "area" | "document" | "long");
    let (w, h) = match mode.as_str() {
        "mixed" => {
            let ui = MixedProbeWindow::new()?;
            ui.set_collection(Collection {
                rows: rows.clone().into(),
            });
            ui.show()?;
            ui.window().set_size(PhysicalSize::new(1000, 680));
            mixed = Some(ui);
            (1000, 680)
        }
        "field" | "area" | "document" | "long" | "latin" => {
            let ui = EditProbe::new()?;
            ui.show()?;
            ui.window().set_size(PhysicalSize::new(510, 340));
            ui.invoke_begin(area, seed.as_str().into());
            edit = Some(ui);
            (510, 340)
        }
        _ => return Err("interactive field|area|long|latin|document|mixed [CAPTURE_DIR]".into()),
    };
    let mut pixels = vec![PremultipliedRgbaColor::default(); w * h];
    let mut update = Vec::new();
    let mut total = Vec::new();
    let mut reads = 0;
    let mut first = -1;
    let mut moves = 0;
    let mut switch = false;
    let mut number = 0;
    let mut expected = seed.len();
    for i in 0..56u64 {
        time.set((i + 1) * 8);
        let previous = rows.reads();
        let start = Instant::now();
        slint::platform::update_timers_and_animations();
        if let Some(ui) = &mixed {
            ui.window().dispatch_event(WindowEvent::PointerScrolled {
                position: slint::LogicalPosition::new(150., 450.),
                delta_x: 0.,
                delta_y: -5.,
            });
            match i % 8 {
                1 => {
                    ui.invoke_prepare_number();
                    number = (number + 1) % 10;
                    key(ui.window(), number.to_string().into());
                    key(ui.window(), Key::Return.into());
                }
                5 => {
                    ui.invoke_prepare_switch();
                    key(ui.window(), " ".into());
                    switch = !switch;
                }
                _ => {}
            }
        }
        if let Some(ui) = &edit {
            let input = if mode == "latin" {
                if i == 0 {
                    key(ui.window(), Key::Home.into());
                }
                if i == 28 {
                    key(ui.window(), Key::End.into());
                }
                ["f", "f", "i", " ", "A", "V", "a"][i as usize % 7]
            } else if i % 2 == 0 {
                "x"
            } else {
                "文"
            };
            expected += input.len();
            key(ui.window(), input.into());
        }
        slint::platform::update_timers_and_animations();
        let draw = Instant::now();
        assert!(adapter.draw_if_needed(|renderer| {
            renderer.render(&mut pixels, w);
        }));
        let done = Instant::now();
        if let Some(ui) = &mixed {
            assert_eq!(ui.get_switch_value(), switch);
            assert_eq!(ui.get_number_value(), number as f32);
            assert!(ui.get_offset() > 0.);
            let current = ui.get_first_realized();
            if current != first && i >= 8 {
                moves += 1;
            }
            first = current;
        }
        if let Some(ui) = &edit {
            assert_eq!(ui.get_edits(), i as i32 + 1);
            assert_eq!(ui.invoke_value(area).len(), expected);
        }
        if i >= 8 {
            reads += rows.reads() - previous;
            update.push((draw - start).as_secs_f64() * 1000.);
            total.push((done - start).as_secs_f64() * 1000.);
        }
        if let Some(path) = capture.as_ref() {
            fs::create_dir_all(path)?;
            let bytes: Vec<u8> = pixels
                .iter()
                .flat_map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect();
            fs::write(path.join(format!("{i:02}.rgba")), bytes)?;
        }
    }
    println!(
        "{}",
        serde_json::json!({
            "mode":mode,"row_reads":reads,"first_row_changes":moves,
            "offset":mixed.as_ref().map(|ui|ui.get_offset()),
            "update_ms":summary(update.into_iter()),"total_ms":summary(total.into_iter())
        })
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CollectionIntent, ListViewProbeWindow, ListViewRow};
    use slint::{platform::PointerEventButton, Model, VecModel};
    use std::cell::RefCell;

    fn screen() -> (Rc<MinimalSoftwareWindow>, Rc<Cell<u64>>) {
        let adapter = MinimalSoftwareWindow::new(RepaintBufferType::ReusedBuffer);
        let time = Rc::new(Cell::new(0));
        slint::platform::set_platform(Box::new(Clock {
            adapter: adapter.clone(),
            time: time.clone(),
        }))
        .unwrap();
        (adapter, time)
    }

    fn row(i: usize) -> ListViewRow {
        ListViewRow {
            key: format!("id{i}").into(),
            label: format!("File {i}").into(),
            ..Default::default()
        }
    }

    slint::slint! {
        #[edition = "1.19"]
        export component ParagraphProbe inherits Window {
            width: 240px;
            height: 224px;
            background: white;
            in property <length> measure;
            in property <bool> centered;
            in property <string> document;
            Text {
                y: 0px; x: 0px; width: root.measure; height: 112px;
                horizontal-alignment: root.centered ? center : left;
                text: root.document; font-size: 15px; wrap: word-wrap;
            }
            Text {
                y: 112px; x: 0px; width: 215px; height: 112px;
                text: root.document; font-size: 15px; wrap: word-wrap;
            }
        }
        export component ElisionProbe inherits Window {
            width: 240px;
            height: 96px;
            background: white;
            in property <bool> neighbor;
            in property <length> neighbor-size;
            in property <string> sample;
            if root.neighbor: Text {
                x: 0px; y: 0px; width: 89px; height: 40px;
                text: "A different label that also overflows";
                font-size: root.neighbor-size;
                overflow: elide;
            }
            Text {
                x: 0px; y: 48px; width: 171px; height: 40px;
                text: root.sample;
                font-size: 18px;
                overflow: elide;
            }
        }
    }

    #[test]
    fn shared_paragraphs_keep_independent_widths_and_alignment() {
        let (adapter, _) = screen();
        let ui = ParagraphProbe::new().unwrap();
        ui.show().unwrap();
        ui.window().set_size(PhysicalSize::new(240, 224));
        let mut pixels = vec![PremultipliedRgbaColor::default(); 240 * 224];
        let mut draw = |width, centered, text: &str| {
            ui.set_measure(width);
            ui.set_centered(centered);
            ui.set_document(text.into());
            slint::platform::update_timers_and_animations();
            assert!(adapter.draw_if_needed(|r| {
                r.render(&mut pixels, 240);
            }));
            let image = pixels
                .iter()
                .map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect::<Vec<_>>();
            let (top, bottom) = image.split_at(240 * 112);
            (top.to_vec(), bottom.to_vec())
        };
        let text = "First row\nA longer line ملف 42 · 项目 · Résumé";
        let (wide, reference) = draw(215., false, text);
        assert!(wide == reference);
        let (narrow, fixed) = draw(118., false, text);
        assert!(narrow != wide && fixed == reference);
        let (centered, fixed) = draw(118., true, text);
        assert!(centered != narrow && fixed == reference);
        let (edited, other) = draw(118., true, &text.replace("First", "Next"));
        assert!(edited != centered && other != reference);
        let (restored, fixed) = draw(118., true, text);
        assert!(restored == centered && fixed == reference);
        let (again, fixed) = draw(215., false, text);
        assert!(again == reference && fixed == reference);
    }

    #[test]
    fn elision_matches_an_isolated_label_at_different_widths_and_sizes() {
        let (adapter, _) = screen();
        let ui = ElisionProbe::new().unwrap();
        ui.show().unwrap();
        ui.window().set_size(PhysicalSize::new(240, 96));
        let mut pixels = vec![PremultipliedRgbaColor::default(); 240 * 96];
        let mut draw = |sample: &str, size: f32| {
            ui.set_neighbor(size != 0.);
            ui.set_neighbor_size(size);
            ui.set_sample(sample.into());
            slint::platform::update_timers_and_animations();
            assert!(adapter.draw_if_needed(|r| {
                r.render(&mut pixels, 240);
            }));
            pixels[240 * 48..]
                .iter()
                .map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect::<Vec<_>>()
        };
        let labels = [
            "A very long file name that definitely overflows.txt",
            "اسم ملف طويل جدا لتجربة اقتصاص السطر",
            "项目列表中需要截断的长文件名",
        ];
        let references: Vec<_> = labels.iter().map(|s| draw(s, 0.)).collect();
        assert!(references[0] != references[1]);
        for size in [18., 31., 12.] {
            for (text, reference) in labels.iter().zip(&references) {
                assert!(
                    draw(text, size) == *reference,
                    "label differs after {size}px neighbor"
                );
            }
        }
    }

    #[test]
    fn long_run_edits_keep_surrounding_clusters_and_byte_offsets() {
        let (adapter, _) = screen();
        let ui = EditProbe::new().unwrap();
        ui.show().unwrap();
        let window = ui.window();
        window.set_size(PhysicalSize::new(510, 340));
        let mut pixels = vec![PremultipliedRgbaColor::default(); 510 * 340];
        let mut paint = || {
            slint::platform::update_timers_and_animations();
            assert!(adapter.draw_if_needed(|r| {
                r.render(&mut pixels, 510);
            }));
        };
        let middle = format!("{} ffi AV ", "Start 中文 e\u{301} مرحبا 🧑‍💻 ".repeat(24));
        let tail = "سلام 123 文件 text אבגד ".repeat(24);
        let original = format!("{middle}{tail}");
        ui.invoke_begin(false, original.as_str().into());
        key(window, Key::End.into());
        paint();
        // Replace the complete value with an edit between two unchanged
        // runs, including insertions that change the bidi context.
        for insert in ["f", "文", "م", "\u{2067}אב\u{2069}", "👩‍🚀", ""] {
            let value = format!("{middle}{insert}{tail}");
            ui.invoke_begin(false, value.as_str().into());
            key(window, Key::End.into());
            paint();
            assert_eq!(ui.invoke_value(false).as_str(), value);
        }
        assert_eq!(ui.get_edits(), 0);
        key(window, "!".into());
        paint();
        key(window, Key::Backspace.into());
        paint();
        assert_eq!(ui.invoke_value(false).as_str(), original);
        assert_eq!(ui.get_edits(), 2);
    }

    #[test]
    fn paragraph_offsets_and_scale_survive_edit_and_restore() {
        let (adapter, _) = screen();
        let ui = EditProbe::new().unwrap();
        ui.show().unwrap();
        let window = ui.window();
        window.set_size(PhysicalSize::new(510, 340));
        let mut pixels = vec![PremultipliedRgbaColor::default(); 510 * 340];
        let mut draw = || {
            slint::platform::update_timers_and_animations();
            let (width, height) = (window.size().width as usize, window.size().height as usize);
            let resize = pixels.len() != width * height;
            pixels.resize(width * height, PremultipliedRgbaColor::default());
            assert!(adapter.draw_if_needed(|r| {
                // A resize replaces the backing buffer, as in the winit presenter.
                r.set_repaint_buffer_type(if resize {
                    RepaintBufferType::NewBuffer
                } else {
                    RepaintBufferType::ReusedBuffer
                });
                r.render(&mut pixels, width);
            }));
            pixels
                .chunks_exact(width)
                .take(340)
                .flat_map(|row| &row[..510])
                .map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect::<Vec<_>>()
        };
        let line = "ملف 42 · e\u{301} · 项目 · ".repeat(6);
        let text = format!("Start\r\n{line}\n\n{line}\nEnd");
        ui.invoke_begin(true, text.as_str().into());
        key(window, Key::Home.into());
        let initial = draw();
        key(window, "文".into());
        assert_ne!(ui.invoke_value(true).as_str(), text);
        assert!(initial != draw());
        key(window, Key::Backspace.into());
        assert_eq!(ui.invoke_value(true).as_str(), text);
        assert!(initial == draw());
        window.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 1.25 });
        window.set_size(PhysicalSize::new(638, 425));
        assert!(initial != draw());
        window.dispatch_event(WindowEvent::ScaleFactorChanged { scale_factor: 1.0 });
        window.set_size(PhysicalSize::new(510, 340));
        assert!(initial == draw());
        assert_eq!(ui.get_edits(), 2);
    }

    #[test]
    fn shrinking_a_scrolled_editor_restores_the_short_value() {
        let (adapter, _) = screen();
        let ui = EditProbe::new().unwrap();
        ui.show().unwrap();
        ui.window().set_size(PhysicalSize::new(510, 340));
        let mut pixels = vec![PremultipliedRgbaColor::default(); 510 * 340];
        let mut draw = || {
            slint::platform::update_timers_and_animations();
            assert!(adapter.draw_if_needed(|r| {
                r.render(&mut pixels, 510);
            }));
            pixels
                .iter()
                .map(|p| [p.red, p.green, p.blue, p.alpha])
                .collect::<Vec<_>>()
        };
        for multi in [false, true] {
            let short = "Résumé 文";
            ui.invoke_begin(multi, short.into());
            key(ui.window(), Key::Home.into());
            let initial = draw();
            let line = "Wrap this line 你好 — رقم 42. ";
            let long = if multi {
                format!("{line}\n").repeat(24)
            } else {
                line.repeat(48)
            };
            ui.invoke_begin(multi, long.as_str().into());
            if multi {
                for _ in 0..22 {
                    key(ui.window(), Key::DownArrow.into());
                }
            }
            key(ui.window(), Key::End.into());
            key(ui.window(), "é".into());
            assert_ne!(initial, draw());
            let edits = ui.get_edits();
            ui.invoke_begin(multi, short.into());
            key(ui.window(), Key::Home.into());
            assert_eq!(ui.get_edits(), edits);
            assert!(initial == draw(), "offset after replacement, multi={multi}");
        }
    }

    #[test]
    fn wheel_hover_follows_the_pointer_in_the_boundary_frame() {
        let (adapter, _) = screen();
        let ui = MixedProbeWindow::new().unwrap();
        let rows = Rc::new(VecModel::from_iter((0..128).map(row)));
        ui.set_collection(Collection {
            rows: rows.clone().into(),
        });
        ui.show().unwrap();
        ui.window().set_size(PhysicalSize::new(1000, 680));
        let mut pixels = vec![PremultipliedRgbaColor::default(); 1000 * 680];
        let mut draw = || {
            assert!(adapter.draw_if_needed(|r| {
                r.render(&mut pixels, 1000);
            }));
            [410, 450, 490].map(|y| pixels[1000 * y + 520].red)
        };
        let scroll = |delta_y| {
            ui.window().dispatch_event(WindowEvent::PointerScrolled {
                position: slint::LogicalPosition::new(150., 450.),
                delta_x: 0.,
                delta_y,
            })
        };
        draw();
        // No timer or extra pointer move between dispatch and paint.
        for dy in [-80., -40., 40., 80.] {
            scroll(dy);
            let [before, hot, after] = draw();
            assert!(
                hot < before && hot < after,
                "wrong hover at {}",
                ui.get_offset()
            );
        }
        assert_eq!(ui.get_offset(), 0.);
        let mut disabled = row(5);
        disabled.disabled = true;
        rows.set_row_data(5, disabled);
        scroll(-80.);
        let [before, hot, after] = draw();
        assert_eq!([before, hot, after], [before; 3]);
        rows.set_row_data(5, row(5));
        scroll(5.);
        let [before, hot, after] = draw();
        assert!(hot < before && hot < after);
    }

    #[test]
    fn immediate_reveal_and_model_edits_target_the_current_key() {
        let (_adapter, time) = screen();
        let ui = ListViewProbeWindow::new().unwrap();
        let rows = Rc::new(VecModel::from_iter((0..128).map(row)));
        ui.set_collection(Collection {
            rows: rows.clone().into(),
        });
        ui.on_is_selected(|_, _| false);
        let observed = Rc::new(RefCell::new(Vec::new()));
        let log = observed.clone();
        ui.on_item_event(move |event| {
            if matches!(
                event.intent,
                CollectionIntent::PointerDown
                    | CollectionIntent::PointerUp
                    | CollectionIntent::PointerCancel
            ) {
                log.borrow_mut()
                    .push((event.intent, event.index, event.key));
            }
            true
        });
        ui.show().unwrap();
        ui.window().set_size(PhysicalSize::new(800, 640));
        let button = PointerEventButton::Left;
        let position = slint::LogicalPosition::new(330., 105.);
        let press = || {
            ui.window()
                .dispatch_event(WindowEvent::PointerPressed { position, button })
        };
        let release = || {
            ui.window()
                .dispatch_event(WindowEvent::PointerReleased { position, button })
        };
        let click = || {
            observed.borrow_mut().clear();
            let idx = ((ui.get_scroll_offset() + 20.) / 40.).floor() as i32;
            let key = rows.row_data(idx as usize).unwrap().key;
            press();
            release();
            assert_eq!(
                &*observed.borrow(),
                &[
                    (CollectionIntent::PointerDown, idx, key.clone()),
                    (CollectionIntent::PointerUp, idx, key)
                ]
            );
        };
        ui.invoke_prepare_scroll(90);
        assert!(ui.get_first_realized() > 0);
        click();
        ui.invoke_prepare_scroll(10);
        rows.set_row_data(10, row(1000));
        click();
        rows.insert(0, row(1001));
        click();
        observed.borrow_mut().clear();
        press();
        // The Flickable holds the down event for 100 ms before forwarding.
        // Confirm the original delegate really received it before recycling.
        time.set(120);
        slint::platform::update_timers_and_animations();
        assert_eq!(
            observed.borrow().first().map(|x| x.0),
            Some(CollectionIntent::PointerDown)
        );
        // Reveal another row at the top so the same physical button
        // receives the release with a different model key.
        ui.invoke_prepare_scroll(4);
        release();
        assert!(!observed
            .borrow()
            .iter()
            .any(|(intent, _, _)| *intent == CollectionIntent::PointerUp));
        assert!(observed
            .borrow()
            .iter()
            .any(|(intent, _, _)| *intent == CollectionIntent::PointerCancel));
        rows.set_vec((100..104).map(row).collect::<Vec<_>>());
        slint::platform::update_timers_and_animations();
        assert_eq!(ui.get_first_realized(), 0);
        click();
    }
}
