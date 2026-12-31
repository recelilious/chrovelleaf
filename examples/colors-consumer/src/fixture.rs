use crate::{ColorChannel, ColorModel, ColorSpace, ColorValue, ColorsWindow};
use serde_json::{json, Map, Value};
use slint::platform::{Key, PointerEventButton, WindowEvent};
use slint::{ComponentHandle, LogicalPosition, ModelRc, SharedString, VecModel, Window};
use std::cell::RefCell;
use std::fs::File;
use std::path::Path;
use std::rc::Rc;

#[derive(Default)]
struct Trace {
    events: Rc<RefCell<Vec<Value>>>,
    rows: Map<String, Value>,
    groups: Map<String, Value>,
}

impl Trace {
    fn record(&mut self, name: &str, value: Value) {
        self.rows.insert(name.into(), value);
        self.groups
            .insert(name.into(), json!(&*self.events.borrow()));
        self.events.borrow_mut().clear();
    }
}

pub fn verify(window: &ColorsWindow, directory: &Path, profile: &str) {
    let trace = &mut Trace::default();
    bind_trace(window, &trace.events);
    let disabled = profile == "disabled";
    let rtl = profile == "rtl";
    let native = window.window();
    native.dispatch_event(WindowEvent::WindowActiveChanged(true));
    snapshot(native, &directory.join(format!("{profile}.png")));
    if profile == "light" {
        verify_slider_height(window);
    }
    verify_color_model(window);
    let area_channels = || {
        let value = window.get_area_value();
        json!([value.first, value.second])
    };
    let hue = || json!([window.get_wheel_value().first]);
    let alpha = || json!([window.get_slider_value().alpha]);

    move_to(native, 72., 80.);
    pointer(native, 72., 80., true);
    if !disabled {
        snapshot(native, &directory.join(format!("{profile}-drag.png")));
    }
    move_to(native, 245., 240.);
    pointer(native, 245., 240., false);
    trace.record("area-outside", area_channels());
    shift(native, Key::RightArrow);
    key(native, Key::PageUp);
    trace.record("area-keys", area_channels());
    window.set_area_value(ColorValue {
        first: 10.,
        second: 20.,
        third: 30.,
        alpha: 0.6,
        ..Default::default()
    });
    trace.record("area-host", area_channels());
    assert_eq!(trace.groups["area-host"], json!([]));

    click(native, 350., 212.);
    trace.record("wheel-bottom", hue());
    click(native, 350., 128.);
    trace.record("wheel-center", hue());
    click(native, 434., 128.);
    key(native, Key::LeftArrow);
    trace.record("wheel-wrap", hue());
    click(native, 304., 199.);
    trace.record("wheel-prepare-home", hue());
    key(native, Key::Home);
    trace.record("wheel-home", hue());
    click(native, 304., 199.);
    trace.record("wheel-prepare-end", hue());
    key(native, Key::End);
    trace.record("wheel-end", hue());
    key(native, Key::Home);
    key(native, Key::End);
    trace.record("wheel-at-zero", hue());
    click(native, 304., 199.);
    trace.record("wheel-prepare-edge", hue());
    click(native, 422., 128.);
    trace.record("wheel-inner-edge", hue());
    click(native, 254., 128.);
    trace.record("wheel-outer-edge", hue());
    click(native, 423., 128.);
    trace.record("wheel-inside-track", hue());
    window.set_wheel_value(ColorValue {
        first: 360.,
        ..window.get_wheel_value()
    });
    trace.record("wheel-host-maximum", hue());
    key(native, Key::End);
    trace.record("wheel-end-at-maximum", hue());
    key(native, Key::Home);
    trace.record("wheel-home-at-maximum", hue());

    click(native, 72., 292.);
    trace.record("slider-quarter", alpha());
    shift(native, Key::RightArrow);
    key(native, Key::End);
    trace.record("slider-keys", alpha());

    if disabled {
        for events in trace.groups.values() {
            assert_eq!(*events, json!([]));
        }
        assert_eq!(trace.rows["wheel-bottom"], json!([30.]));
        assert_eq!(trace.rows["area-outside"], json!([40., 80.]));
    } else {
        snapshot(native, &directory.join(format!("{profile}-keyboard.png")));
        verify_input(window, trace, rtl);
        assert_eq!(
            trace.rows["area-outside"],
            json!([if rtl { 0. } else { 255. }, 0.])
        );
        assert_eq!(
            trace.rows["area-keys"],
            json!([if rtl { 0. } else { 255. }, 17.])
        );
        assert_eq!(trace.rows["wheel-bottom"], json!([90.]));
        assert_eq!(trace.rows["wheel-center"], json!([90.]));
        assert_eq!(trace.rows["wheel-wrap"], json!([359.]));
        assert_eq!(
            trace.rows["slider-quarter"],
            json!([if rtl { 0.75 } else { 0.25 }])
        );
        assert_eq!(trace.rows["slider-keys"], json!([1.]));
        assert!(trace.groups["wheel-center"].as_array().unwrap().is_empty());
        assert_eq!(window.get_wheel_value().space, ColorSpace::Hsb);
        assert_eq!(
            (
                window.get_wheel_value().second,
                window.get_wheel_value().third
            ),
            (55., 90.)
        );
        assert_eq!(window.get_wheel_value().alpha, 0.7);
        verify_other_tracks(window, trace, rtl);
    }

    let result = json!({
        "platform": std::env::consts::OS,
        "architecture": std::env::consts::ARCH,
        "renderer": "winit/software",
        "scale": native.scale_factor(),
        "values": trace.rows,
        "events": trace.groups,
    });
    let file = File::create(directory.join(format!("{profile}.json"))).unwrap();
    serde_json::to_writer_pretty(file, &result).unwrap();
    println!(
        "fixture: colors {profile} passed at {}x",
        native.scale_factor()
    );
}

fn verify_color_model(window: &ColorsWindow) {
    let model = window.global::<ColorModel>();
    let input = model.invoke_from_color(slint::Color::from_argb_u8(128, 19, 105, 234));
    assert_eq!((input.first, input.second, input.third), (19., 105., 234.));
    assert!((input.alpha - 128. / 255.).abs() < 0.0001);
    let hsl = model.invoke_convert(input.clone(), ColorSpace::Hsl);
    let hsb = model.invoke_convert(hsl, ColorSpace::Hsb);
    let back = model.invoke_convert(hsb, ColorSpace::Rgb);
    assert!((back.first - 19.).abs() < 0.001);
    assert!((back.second - 105.).abs() < 0.001);
    assert!((back.third - 234.).abs() < 0.001);
    assert_eq!(model.invoke_display(back), model.invoke_display(input));

    let gray = model.invoke_convert(
        ColorValue {
            space: ColorSpace::Hsl,
            first: 244.,
            second: 0.,
            third: 35.,
            alpha: 0.3,
        },
        ColorSpace::Hsb,
    );
    assert_eq!(gray.first, 244.);
    assert_eq!(gray.alpha, 0.3);
    let near_gray = model.invoke_convert(
        ColorValue {
            first: 128.,
            second: 128.,
            third: 128.0001,
            alpha: 1.,
            ..Default::default()
        },
        ColorSpace::Hsl,
    );
    assert_eq!(near_gray.first, 240.);
    assert!(near_gray.second > 0.);
    let bounded = model.invoke_convert(
        ColorValue {
            first: -8.,
            second: 260.,
            third: 60.,
            alpha: 3.,
            ..Default::default()
        },
        ColorSpace::Rgb,
    );
    assert_eq!(
        (bounded.first, bounded.second, bounded.third, bounded.alpha),
        (0., 255., 60., 1.)
    );
    assert_eq!(model.invoke_hex(bounded).as_str(), "#00FF3C");
    for (input, expected) in [
        ("#123456", 0x123456),
        ("Fa9dB3", 0xfa9db3),
        ("FfFfFf", 0xffffff),
        ("000001", 1),
        ("#aBc", 0xaabbcc),
    ] {
        assert_eq!(model.invoke_parse_hex(input.into()), expected as f32);
    }
    assert_eq!(model.invoke_parse_hex("#12345678".into()), -1.);
}

fn verify_input(window: &ColorsWindow, trace: &mut Trace, rtl: bool) {
    let native = window.window();
    window.invoke_focus_field();
    key(native, Key::UpArrow);
    trace
        .rows
        .insert("hex-carry".into(), json!(window.get_draft().as_str()));
    window.invoke_focus_field();
    typed(native, "a3f");
    key(native, Key::Return);
    trace
        .rows
        .insert("hex-shorthand".into(), json!(window.get_draft().as_str()));
    window.invoke_focus_field();
    typed(native, "12");
    key(native, Key::Tab);
    trace
        .rows
        .insert("hex-incomplete".into(), json!(window.get_draft().as_str()));
    window.invoke_focus_channel();
    typed(native, "72");
    key(native, Key::Return);
    trace.rows.insert(
        "channel-commit".into(),
        json!(window.get_channel_draft().as_str()),
    );
    assert_eq!(trace.rows["hex-carry"], "#000100");
    assert_eq!(trace.rows["hex-shorthand"], "#AA33FF");
    assert_eq!(trace.rows["hex-incomplete"], "#AA33FF");
    assert_eq!(window.get_channel_value().second, 72.);
    assert_eq!(window.get_channel_value().first, 200.);

    let first_x = if rtl { 574. } else { 504. };
    click(native, first_x, 296.);
    key(native, if rtl { Key::LeftArrow } else { Key::RightArrow });
    assert_eq!(window.get_focused_key().as_str(), "duplicate");
    assert_eq!(window.get_selected_key().as_str(), "first");
    key(native, Key::Space);
    trace.record("picker-selected", json!(window.get_selected_key().as_str()));
    assert_eq!(window.get_selected_key().as_str(), "duplicate");

    move_to(native, first_x, 296.);
    pointer(native, first_x, 296., true);
    move_to(native, 610., 300.);
    pointer(native, 610., 300., false);
    assert_eq!(window.get_selected_key().as_str(), "duplicate");

    let mut replacement: Vec<_> = slint::Model::iter(&window.get_swatches()).collect();
    replacement.reverse();
    window.set_swatches(ModelRc::new(VecModel::from(replacement)));
    assert_eq!(window.get_selected_key().as_str(), "duplicate");
    key(native, Key::Home);
    key(native, Key::Return);
    assert_eq!(window.get_selected_key().as_str(), "transparent");

    window.set_field_value(ColorValue {
        first: 5.,
        second: 16.,
        third: 255.,
        alpha: 1.,
        ..Default::default()
    });
}

pub fn verify_field_host_update(window: &ColorsWindow) {
    let native = window.window();
    window.invoke_focus_field();
    assert_eq!(window.get_draft().as_str(), "#0510FF");
    let after_host = window.get_draft();
    key(native, Key::RightArrow);
    typed(native, "zz");
    assert_eq!(window.get_draft(), after_host);
    window.invoke_focus_field();
    key(native, Key::Backspace);
    key(native, Key::Return);
    assert!(!window.get_field_has_value());
    typed(native, "fa9db3");
    key(native, Key::Return);
    assert_eq!(window.get_draft().as_str(), "#FA9DB3");
    key(native, Key::UpArrow);
    assert_eq!(window.get_draft().as_str(), "#FA9DB4");
    key(native, Key::DownArrow);
    assert_eq!(window.get_draft().as_str(), "#FA9DB3");
}

pub fn prepare_fractional_regressions(window: &ColorsWindow) {
    let hue = ColorValue {
        space: ColorSpace::Hsl,
        first: 12.5,
        second: 100.,
        third: 50.,
        alpha: 1.,
    };
    window.set_slider_channel(ColorChannel::Hue);
    window.set_slider_value(hue.clone());
    window.set_field_channel(ColorChannel::Hue);
    window.set_field_value(hue);
    window.set_channel_field_channel(ColorChannel::Alpha);
    window.set_channel_value(ColorValue {
        alpha: 0.15,
        ..window.get_channel_value()
    });
}

pub fn verify_fractional_regressions(window: &ColorsWindow) {
    let native = window.window();
    // This property feeds the slider axis's accessible description.
    assert_eq!(window.get_slider_value_label().as_str(), "12.5°");
    assert_eq!(window.get_draft().as_str(), "13°");
    assert_eq!(window.get_channel_draft().as_str(), "15\u{a0}%");
    window.invoke_focus_channel();
    for (expected, text) in [(0.14, "14\u{a0}%"), (0.13, "13\u{a0}%")] {
        key(native, Key::DownArrow);
        assert_eq!(window.get_channel_value().alpha, expected);
        assert_eq!(window.get_channel_draft().as_str(), text);
    }

    click(native, 350., 212.);
    let before = window.get_wheel_value();
    click(native, 417., 128.);
    click(native, 450., 128.);
    assert_eq!(window.get_wheel_value(), before);
    for (y, hue) in [(127.5, 360.), (128.5, 0.)] {
        click(native, 434., y);
        assert_eq!(
            window.get_wheel_value(),
            ColorValue {
                first: hue,
                ..before.clone()
            }
        );
    }
    for (start, previous) in [(0.5, Key::LeftArrow), (7.5, Key::PageDown)] {
        let before = ColorValue {
            first: start,
            ..window.get_wheel_value()
        };
        window.set_wheel_value(before.clone());
        key(native, previous);
        assert_eq!(
            window.get_wheel_value(),
            ColorValue {
                first: 0.,
                ..before
            }
        );
    }
}

fn verify_other_tracks(window: &ColorsWindow, trace: &mut Trace, rtl: bool) {
    let native = window.window();
    window.set_area_space(ColorSpace::Hsl);
    window.set_area_x(crate::ColorChannel::Hue);
    window.set_area_y(crate::ColorChannel::Lightness);
    window.set_area_value(ColorValue {
        space: ColorSpace::Hsl,
        first: 240.,
        second: 65.,
        third: 42.,
        alpha: 0.6,
    });
    let quarter = if rtl { 168. } else { 72. };
    move_to(native, quarter, 80.);
    pointer(native, quarter, 80., true);
    let last = window.get_area_value();
    assert_eq!(
        (last.first, last.second, last.third, last.alpha),
        (90., 65., 75., 0.6)
    );
    native.dispatch_event(WindowEvent::PointerExited);
    pointer(native, 120., 128., false);
    assert_eq!(window.get_area_value(), last);
    assert!(!trace
        .events
        .borrow()
        .iter()
        .any(|event| event["type"] == "end" && event["id"] == "area"));

    click(native, 500., 80.);
    assert_eq!(window.get_channel_value().third, 75.);
    assert_eq!(window.get_channel_value().second, 72.);
    key(native, Key::PageDown);
    assert_eq!(window.get_channel_value().third, 65.);
    trace.events.borrow_mut().clear();
}

fn bind_trace(window: &ColorsWindow, trace: &Rc<RefCell<Vec<Value>>>) {
    let change = trace.clone();
    let end = trace.clone();
    let select = trace.clone();
    window.on_changed(move |id, value| push_value(&change, "change", &id, value));
    window.on_ended(move |id, value| push_value(&end, "end", &id, value));
    window.on_selected(move |key| {
        select.borrow_mut().push(json!({
            "type": "select", "id": "picker", "value": key.as_str(),
        }))
    });
}

fn push_value(trace: &RefCell<Vec<Value>>, event: &str, id: &str, value: ColorValue) {
    trace.borrow_mut().push(json!({
        "type": event, "id": id,
        "value": [value.first, value.second, value.third, value.alpha],
        "space": match value.space { ColorSpace::Rgb => "rgb", ColorSpace::Hsl => "hsl", ColorSpace::Hsb => "hsb" },
    }));
}

fn verify_slider_height(window: &ColorsWindow) {
    // Compare the same font and renderer in both layouts, without a platform golden.
    let capture = |height| {
        window.set_slider_height(height);
        let image = window.window().take_snapshot().unwrap();
        let stride = image.width() as usize;
        let mut rows = Vec::new();
        for y in 258..304 {
            let start = y * stride + 24;
            rows.extend_from_slice(&image.as_slice()[start..start + 192]);
        }
        rows
    };
    let preferred = capture(46.);
    let stretched = capture(170.);
    window.set_slider_height(46.);
    for span in [0..72, 120..192] {
        assert!(
            preferred
                .chunks_exact(192)
                .take(18)
                .any(|line| { line[span.clone()].iter().any(|pixel| pixel.r < 220) }),
            "expected text above the track"
        );
    }
    assert!(preferred == stretched, "the label, output or track moved");
}

fn snapshot(window: &Window, path: &Path) {
    let pixels = window.take_snapshot().expect("winit software snapshot");
    assert_eq!((pixels.width(), pixels.height()), (624, 470));
    let mut encoder =
        png::Encoder::new(File::create(path).unwrap(), pixels.width(), pixels.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(pixels.as_bytes())
        .unwrap();
}

fn move_to(window: &Window, x: f32, y: f32) {
    window.dispatch_event(WindowEvent::PointerMoved {
        position: LogicalPosition::new(x, y),
    });
}

fn pointer(window: &Window, x: f32, y: f32, down: bool) {
    let position = LogicalPosition::new(x, y);
    let button = PointerEventButton::Left;
    window.dispatch_event(if down {
        WindowEvent::PointerPressed { position, button }
    } else {
        WindowEvent::PointerReleased { position, button }
    });
}

fn click(window: &Window, x: f32, y: f32) {
    move_to(window, x, y);
    pointer(window, x, y, true);
    pointer(window, x, y, false);
}

fn key_event(window: &Window, key: impl Into<SharedString>, down: bool) {
    let text = key.into();
    window.dispatch_event(if down {
        WindowEvent::KeyPressed { text }
    } else {
        WindowEvent::KeyReleased { text }
    });
}

fn key(window: &Window, key: Key) {
    key_event(window, key, true);
    key_event(window, key, false);
}

fn shift(window: &Window, button: Key) {
    key_event(window, Key::Shift, true);
    key(window, button);
    key_event(window, Key::Shift, false);
}

fn typed(window: &Window, value: &str) {
    for letter in value.chars() {
        let text = SharedString::from(letter.to_string());
        key_event(window, text.clone(), true);
        key_event(window, text, false);
    }
}
