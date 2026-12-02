use crate::{
    bind_resolver, configured_app, set_locale, slint_locale, Calendar, CalendarDate, DateCalendar,
    DateValue, Disambiguation, HourCycle, LocaleExample, LocaleProfile, WallTime,
};
use chrovelleaf::date_locale::{resolve_wall_time, DateOrder, WallTimeError, TZDB_VERSION};
use i_slint_backend_testing::ElementHandle;
use serde::Deserialize;
use slint::platform::{Key, WindowEvent};
use slint::{ComponentHandle, SharedString, Window};
use std::{cell::Cell, rc::Rc, time::Duration};

const INDIAN: &str = "hi-IN-u-ca-indian-nu-deva";
const BUDDHIST: &str = "th-TH";
const SETTLE: Duration = Duration::from_millis(2);

#[derive(Deserialize)]
struct Cases {
    zones: Vec<ZoneCase>,
    dates: Vec<DateCase>,
    locales: Vec<LocaleCase>,
}

#[derive(Deserialize)]
struct ZoneCase {
    zone: String,
    wall: [i32; 6],
    kind: String,
    earlier: ([i32; 6], i32, i64),
    later: ([i32; 6], i32, i64),
}

#[derive(Deserialize)]
struct DateCase {
    iso: [i32; 3],
    indian: [i32; 3],
    buddhist: [i32; 3],
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocaleCase {
    tag: String,
    calendar: String,
    order: String,
    cycle: String,
    digits: String,
    week: [u8; 2],
    month_index: usize,
    month: String,
    periods: [String; 2],
    #[serde(default)]
    rtl: bool,
}

fn verify_adapter(cases: &Cases) {
    assert_eq!(TZDB_VERSION, "2026f");
    for case in &cases.zones {
        let [year, month, day, hour, minute, second] = case.wall;
        let wall = WallTime {
            year,
            month,
            day,
            hour,
            minute,
            second,
        };
        let resolve = |policy| resolve_wall_time(&case.zone, wall, policy);
        let verify = |policy, (expected, offset, epoch)| {
            let actual = resolve(policy).unwrap();
            let value = actual.wall;
            assert_eq!(
                [
                    value.year,
                    value.month,
                    value.day,
                    value.hour,
                    value.minute,
                    value.second
                ],
                expected
            );
            assert_eq!(actual.offset_seconds, offset);
            assert_eq!(actual.offset_minutes(), Ok(offset / 60));
            assert_eq!(actual.unix_seconds, epoch);
        };
        verify(Disambiguation::Earlier, case.earlier);
        verify(Disambiguation::Later, case.later);
        let compatible = if case.kind == "gap" {
            case.later
        } else {
            case.earlier
        };
        verify(Disambiguation::Compatible, compatible);
        match case.kind.as_str() {
            "gap" => assert_eq!(resolve(Disambiguation::Reject), Err(WallTimeError::Gap)),
            "overlap" => assert_eq!(resolve(Disambiguation::Reject), Err(WallTimeError::Overlap)),
            "ordinary" => verify(Disambiguation::Reject, case.earlier),
            kind => panic!("unknown fixture kind {kind}"),
        }
    }
    let paris = WallTime {
        year: 1900,
        month: 1,
        day: 1,
        hour: 0,
        minute: 0,
        second: 0,
    };
    let old = resolve_wall_time("Europe/Paris", paris, Disambiguation::Compatible).unwrap();
    assert_eq!(old.offset_seconds, 561);
    assert_eq!(old.offset_minutes(), Err(WallTimeError::SubminuteOffset));
    assert_eq!(
        resolve_wall_time("Europe/Somewhere", paris, Disambiguation::Compatible),
        Err(WallTimeError::UnknownZone),
    );
    let invalid = WallTime {
        month: 2,
        day: 29,
        ..paris
    };
    assert_eq!(
        resolve_wall_time("Etc/UTC", invalid, Disambiguation::Compatible),
        Err(WallTimeError::InvalidWallTime),
    );

    for want in &cases.locales {
        let profile = LocaleProfile::for_tag(&want.tag).unwrap();
        assert_eq!(
            match profile.calendar {
                Calendar::Gregorian => "gregory",
                Calendar::Buddhist => "buddhist",
                Calendar::Indian => "indian",
            },
            want.calendar
        );
        assert_eq!(
            match profile.order {
                DateOrder::MonthDayYear => "mdy",
                DateOrder::DayMonthYear => "dmy",
                DateOrder::YearMonthDay => "ymd",
            },
            want.order
        );
        assert_eq!(
            match profile.hour_cycle {
                HourCycle::H12 => "h12",
                HourCycle::H23 => "h23",
            },
            want.cycle
        );
        assert_eq!(
            [profile.first_weekday, profile.minimum_week_days],
            want.week
        );
        assert_eq!(profile.digits.concat(), want.digits);
        assert_eq!(profile.months[want.month_index - 1], want.month);
        assert_eq!([profile.am, profile.pm], want.periods);
        assert_eq!(profile.rtl, want.rtl);
    }
    assert_eq!(
        LocaleProfile::for_tag("TH-th-U-Nu-Thai-Ca-Gregory")
            .unwrap()
            .calendar,
        Calendar::Gregorian,
    );
    for tag in [
        "fr",
        "en-US-u",
        "hi-IN-u-ca",
        "en-US-u-ca-indian",
        "en_US",
        "hi-IN-u-hc-h24",
        "ar-EG-u-nu-latn-nu-arab",
        "es-ES",
        "th-TH-private",
    ] {
        assert!(LocaleProfile::for_tag(tag).is_err(), "{tag}");
    }
}

fn date([year, month, day]: [i32; 3]) -> CalendarDate {
    CalendarDate { year, month, day }
}

fn node(app: &LocaleExample, label: &str) -> ElementHandle {
    ElementHandle::find_by_accessible_label(app, label)
        .next()
        .unwrap_or_else(|| panic!("missing accessible element {label}"))
}

fn segment(app: &LocaleExample, name: &str) -> String {
    node(app, name).accessible_value().unwrap().to_string()
}

fn digit_text(value: i32, width: usize, profile: LocaleProfile) -> String {
    format!("{value:0width$}")
        .bytes()
        .map(|digit| profile.digits[usize::from(digit - b'0')])
        .collect()
}

fn settle(isolated: bool) {
    for _ in 0..3 {
        if isolated {
            i_slint_backend_testing::mock_elapsed_time(SETTLE);
        } else {
            std::thread::sleep(SETTLE);
            slint::platform::update_timers_and_animations();
        }
    }
}

fn key(window: &Window, text: impl Into<SharedString>, isolated: bool) {
    let text = text.into();
    window.dispatch_event(WindowEvent::KeyPressed { text: text.clone() });
    window.dispatch_event(WindowEvent::KeyReleased { text });
    settle(isolated);
}

fn verify_civil(app: &LocaleExample, cases: &[DateCase], isolated: bool) {
    let send = |text| key(app.window(), text, isolated);
    let commits = Rc::new(Cell::new(0));
    let count = commits.clone();
    app.on_date_committed(move || count.set(count.get() + 1));

    for case in cases {
        app.set_date_value(DateValue {
            date: date(case.iso),
            calendar: DateCalendar::Indian,
            ..Default::default()
        });
        for (tag, parts) in [(INDIAN, case.indian), (BUDDHIST, case.buddhist)] {
            set_locale(app, tag);
            settle(isolated);
            let profile = LocaleProfile::for_tag(tag).unwrap();
            for (name, value, width) in [
                ("Civil date, Year", parts[0], 1),
                ("Civil date, Month", parts[1], 2),
                ("Civil date, Day", parts[2], 2),
            ] {
                assert_eq!(segment(app, name), digit_text(value, width, profile));
            }
            let actual = app.get_date_value();
            assert_eq!(actual.date, date(case.iso));
            assert_eq!(actual.calendar, DateCalendar::Indian);
        }
    }
    assert_eq!(commits.get(), 0, "host updates stay silent");

    set_locale(app, INDIAN);
    app.set_date_value(DateValue {
        date: date([2024, 3, 21]),
        ..Default::default()
    });
    settle(isolated);
    app.invoke_focus_date();
    send(Key::UpArrow);
    assert_eq!(
        app.get_date_value().date,
        date([2024, 3, 22]),
        "day is the first segment"
    );
    key(app.window(), "३", isolated);
    assert_eq!(
        app.get_date_value().date,
        date([2024, 3, 23]),
        "localized digit commits an ISO date"
    );

    app.set_date_value(DateValue {
        date: date([2024, 4, 20]),
        ..Default::default()
    });
    app.invoke_focus_date();
    send(Key::RightArrow);
    send(Key::RightArrow);
    send(Key::DownArrow);
    assert_eq!(
        app.get_date_value().date,
        date([2024, 4, 20]),
        "common Saka year cannot commit Chaitra 31"
    );
    app.invoke_focus_calendar();
    settle(isolated);
    assert_eq!(
        app.get_date_value().date,
        date([2023, 4, 20]),
        "blur constrains Chaitra to 30 days"
    );

    app.set_calendar_focus(date([2024, 3, 20]));
    send(Key::RightArrow);
    assert_eq!(app.get_calendar_focus(), date([2024, 3, 21]));
    node(app, "Calendar, चैत्र १९४६");
    let chaitra_one = "चैत्र १९४६, १";
    let normal_position = node(app, chaitra_one).absolute_position();
    app.set_first_weekday(3);
    settle(isolated);
    assert!(node(app, chaitra_one).absolute_position().x < normal_position.x);
    app.set_first_weekday(-1);
    let mut custom = LocaleProfile::for_tag(INDIAN).unwrap();
    custom.months[0] = "Host Chaitra";
    app.set_date_locale(slint_locale(custom));
    settle(isolated);
    node(app, "Calendar, Host Chaitra १९४६");
    set_locale(app, INDIAN);

    send(Key::End);
    assert_eq!(app.get_calendar_focus(), date([2024, 4, 20]));
    send(Key::PageDown);
    assert_eq!(app.get_calendar_focus(), date([2024, 5, 21]));
    send(Key::Home);
    send(Key::Return);
    assert_eq!(app.get_selected().date, date([2024, 4, 21]));

    app.set_range_focus(date([2024, 3, 20]));
    app.invoke_focus_range();
    send(Key::Return);
    send(Key::Return);
    assert_eq!(app.get_selected_range().start.date, date([2024, 3, 20]));
    assert_eq!(app.get_selected_range().end.date, date([2024, 3, 21]));

    let before_saka = date([79, 3, 21]);
    app.set_date_value(DateValue {
        date: before_saka.clone(),
        ..Default::default()
    });
    app.set_calendar_focus(before_saka.clone());
    app.invoke_focus_calendar();
    send(Key::Return);
    assert_eq!(app.get_selected().date, date([79, 3, 22]));
    assert_eq!(segment(app, "Civil date, Year"), "yyyy");
    assert_eq!(app.get_date_value().date, before_saka);
    app.set_maximum_date(before_saka);
    assert_eq!(node(app, "चैत्र १, १").accessible_enabled(), Some(false));
    send(Key::RightArrow);
    send(Key::Return);
    assert_eq!(app.get_selected().date, date([79, 3, 22]));
    app.set_maximum_date(CalendarDate::default());
}

fn verify_zoned(app: &LocaleExample, isolated: bool) {
    let send = |text| key(app.window(), text, isolated);
    let focus_hour = || {
        app.invoke_focus_clock();
        for _ in 0..3 {
            send(Key::RightArrow);
        }
    };
    let commits = Rc::new(Cell::new(0));
    let count = commits.clone();
    app.on_zoned_committed(move || count.set(count.get() + 1));
    let initial = app.get_zoned_value();
    focus_hour();
    send(Key::UpArrow);
    let gap = app.get_zoned_value();
    assert_eq!(
        (gap.time.hour, gap.time.minute, gap.offset_minutes),
        (3, 30, -240)
    );
    assert_eq!(segment(app, "Appointment, Hour"), "03");
    assert_eq!(commits.get(), 1);

    app.set_zoned_value(initial.clone());
    bind_resolver(app, Disambiguation::Reject);
    focus_hour();
    send(Key::UpArrow);
    assert!(app.get_zone_error().contains("gap"));
    assert_eq!(segment(app, "Appointment, Hour"), "01");
    assert_eq!(app.get_zoned_value().time.hour, 1);
    assert_eq!(commits.get(), 1);

    let mut overlap = initial;
    overlap.date = date([2024, 11, 3]);
    overlap.time.hour = 0;
    overlap.offset_minutes = -240;
    app.set_zoned_value(overlap);
    bind_resolver(app, Disambiguation::Later);
    focus_hour();
    send(Key::UpArrow);
    assert_eq!(app.get_zoned_value().time.hour, 1);
    assert_eq!(app.get_zoned_value().offset_minutes, -300);
    assert!(app.get_zone_error().is_empty());

    app.on_resolve_zone(|mut value| {
        value.time.hour = 13;
        value.offset_minutes = 123;
        value
    });
    focus_hour();
    send(Key::UpArrow);
    assert_eq!(app.get_zoned_value().offset_minutes, 123);
    assert_eq!(segment(app, "Appointment, Hour"), "13");
    app.set_clock_locale(slint_locale(LocaleProfile::for_tag("ar-EG").unwrap()));
    settle(isolated);
    assert_eq!(segment(app, "Appointment, Hour"), "١");
    assert_eq!(segment(app, "Appointment, AM or PM"), "م");
    assert_eq!(
        commits.get(),
        3,
        "locale assignment leaves the host value unchanged"
    );
}

pub fn run(isolated: bool) -> Result<(), slint::PlatformError> {
    let cases: Cases = serde_json::from_str(include_str!("../cases.json")).unwrap();
    verify_adapter(&cases);
    if isolated {
        let options = i_slint_backend_testing::TestingBackendOptions {
            mock_time: true,
            renderer_name: Some("software".into()),
            ..Default::default()
        };
        slint::platform::set_platform(Box::new(i_slint_backend_testing::TestingBackend::new(
            options,
        )))
        .unwrap();
    }
    let app = configured_app(INDIAN)?;
    app.show()?;
    let verify = move |app: &LocaleExample| {
        let frame = app
            .window()
            .take_snapshot()
            .expect("software renderer snapshot");
        let size = [frame.width(), frame.height()];
        assert!(size[0] >= 660 && size[1] >= 475);
        let bytes = frame.as_bytes();
        assert!(bytes.chunks_exact(4).any(|pixel| pixel != &bytes[..4]));
        verify_civil(app, &cases.dates, isolated);
        verify_zoned(app, isolated);
        println!(
            "{}",
            serde_json::json!({
                "platform": std::env::consts::OS, "isolated": isolated, "frame": size, "tzdb": TZDB_VERSION,
                "zones": cases.zones.len(), "calendarDates": cases.dates.len(), "locales": cases.locales.len(),
                "interaction": ["localized-date-edit", "saka-boundary", "calendar-navigation", "range-crossing",
                    "locale-overrides", "iana-gap", "iana-overlap", "host-resolver", "rtl-day-period"],
            })
        );
    };
    if isolated {
        settle(true);
        verify(&app);
        return Ok(());
    }
    let weak = app.as_weak();
    slint::Timer::single_shot(Duration::from_millis(120), move || {
        slint::invoke_from_event_loop(move || {
            verify(&weak.unwrap());
            slint::quit_event_loop().unwrap();
        })
        .unwrap();
    });
    slint::run_event_loop()
}
