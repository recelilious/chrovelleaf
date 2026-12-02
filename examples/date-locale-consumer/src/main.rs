use chrovelleaf::date_locale::{
    resolve_wall_time, Calendar, Disambiguation, HourCycle, LocaleProfile, WallTime,
};
use slint::{ComponentHandle, ModelRc, SharedString, VecModel};

slint::include_modules!();

#[cfg(feature = "fixture")]
mod fixture;

fn slint_locale(profile: LocaleProfile) -> DateLocale {
    use chrovelleaf::date_locale::DateOrder as Order;
    fn labels(values: &[&str]) -> ModelRc<SharedString> {
        ModelRc::new(VecModel::from(
            values
                .iter()
                .map(|value| SharedString::from(*value))
                .collect::<Vec<_>>(),
        ))
    }
    DateLocale {
        order: match profile.order {
            Order::MonthDayYear => DateOrder::MonthDayYear,
            Order::DayMonthYear => DateOrder::DayMonthYear,
            Order::YearMonthDay => DateOrder::YearMonthDay,
        },
        hour_cycle: match profile.hour_cycle {
            HourCycle::H12 => DateHourCycle::H12,
            HourCycle::H23 => DateHourCycle::H24,
        },
        calendar: match profile.calendar {
            Calendar::Gregorian => DateCalendar::Gregorian,
            Calendar::Buddhist => DateCalendar::Buddhist,
            Calendar::Indian => DateCalendar::Indian,
        },
        first_weekday: profile.first_weekday.into(),
        rtl: profile.rtl,
        date_separator: profile.date_separator.into(),
        time_separator: profile.time_separator.into(),
        am: profile.am.into(),
        pm: profile.pm.into(),
        months: labels(&profile.months),
        weekdays: labels(&profile.weekdays),
        digit_characters: labels(&profile.digits),
    }
}

fn set_locale(app: &LocaleExample, tag: &str) {
    app.set_date_locale(slint_locale(
        LocaleProfile::for_tag(tag).expect("supported date locale"),
    ));
}

fn bind_resolver(app: &LocaleExample, policy: Disambiguation) {
    let weak = app.as_weak();
    app.on_resolve_zone(move |mut value| {
        let app = weak.unwrap();
        let wall = WallTime {
            year: value.date.year,
            month: value.date.month,
            day: value.date.day,
            hour: value.time.hour,
            minute: value.time.minute,
            second: value.time.second,
        };
        let result = resolve_wall_time(value.time_zone.as_str(), wall, policy)
            .and_then(|resolved| Ok((resolved.wall, resolved.offset_minutes()?)));
        match result {
            Ok((resolved, offset)) => {
                app.set_zone_error("".into());
                value.date = CalendarDate {
                    year: resolved.year,
                    month: resolved.month,
                    day: resolved.day,
                };
                value.time = ClockTime {
                    valid: true,
                    hour: resolved.hour,
                    minute: resolved.minute,
                    second: resolved.second,
                };
                value.offset_minutes = offset;
                value
            }
            Err(error) => {
                app.set_zone_error(error.to_string().into());
                app.get_zoned_value()
            }
        }
    });
}

fn configured_app(tag: &str) -> Result<LocaleExample, slint::PlatformError> {
    let app = LocaleExample::new()?;
    set_locale(&app, tag);
    app.set_clock_locale(slint_locale(LocaleProfile::for_tag("en-GB").unwrap()));
    app.set_zoned_value(DateValue {
        calendar: DateCalendar::Gregorian,
        kind: DateValueKind::Zoned,
        date: CalendarDate {
            year: 2024,
            month: 3,
            day: 10,
        },
        time: ClockTime {
            valid: true,
            hour: 1,
            minute: 30,
            second: 0,
        },
        offset_minutes: -300,
        time_zone: "America/New_York".into(),
    });
    bind_resolver(&app, Disambiguation::Compatible);
    Ok(app)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let first = std::env::args().nth(1);
    #[cfg(feature = "fixture")]
    if let Some("--isolated" | "--windowed") = first.as_deref() {
        return Ok(fixture::run(first.as_deref() == Some("--isolated"))?);
    }
    let tag = first.as_deref().unwrap_or("hi-IN-u-ca-indian-nu-deva");
    LocaleProfile::for_tag(tag)?;
    Ok(configured_app(tag)?.run()?)
}
