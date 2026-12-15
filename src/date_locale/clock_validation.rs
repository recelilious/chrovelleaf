use super::{
    clock_zone_data as data, time_zone::DATABASE, HourCycle, LocaleProfile, UnsupportedLocale,
    WallTime, WallTimeError,
};
use jiff::{civil::DateTime, tz::Offset};

/// A civil clock bound, or a zoned bound with the offset stored in the picker value.
#[derive(Clone, Copy, Debug)]
pub struct ClockBound<'a> {
    pub wall: WallTime,
    /// An IANA zone and the minutes east of UTC at this bound's instant.
    pub zone: Option<(&'a str, i32)>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ClockPrecision {
    Hour,
    #[default]
    Minute,
    Second,
}

/// The options required to format a popover's bound.
#[derive(Clone, Copy, Debug, Default)]
pub struct ClockValidationOptions<'a> {
    pub precision: ClockPrecision,
    /// An explicit hour cycle overrides the selected validation locale.
    pub hour_cycle: Option<HourCycle>,
    /// The editor's named display zone. It defaults to the zoned bound's own zone.
    pub display_zone: Option<&'a str>,
    pub hide_time_zone: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Language {
    AmericanEnglish,
    BritishEnglish,
    French,
    Japanese,
    Arabic,
    Hindi,
    Thai,
}

type ShortNames = [(&'static str, &'static str, &'static str)];

pub(super) struct ZoneNames {
    pub(super) gmt: &'static str,
    pub(super) zero: &'static str,
    pub(super) plus: &'static str,
    pub(super) minus: &'static str,
    pub(super) direct: &'static ShortNames,
    pub(super) metazones: &'static ShortNames,
}

impl Language {
    fn zones(self) -> &'static ZoneNames {
        match self {
            Self::AmericanEnglish => &data::EN_US,
            Self::BritishEnglish => &data::EN_GB,
            Self::French => &data::FR_FR,
            Self::Japanese => &data::JA_JP,
            Self::Arabic => &data::AR_EG,
            Self::Hindi => &data::HI_IN,
            Self::Thai => &data::TH_TH,
        }
    }
}

/// Formats a clock-bound message using the application's selected validation locale.
///
/// The validation locale is independent of the locale used to render the editable segments.
/// The same tags and extensions are available as in [LocaleProfile::for_tag].
#[derive(Clone, Copy, Debug)]
pub struct ClockValidationFormatter {
    locale: LocaleProfile,
    language: Language,
}

impl ClockValidationFormatter {
    pub fn for_tag(tag: &str) -> Result<Self, UnsupportedLocale> {
        let locale = LocaleProfile::for_tag(tag)?;
        let language = match tag.to_ascii_lowercase().split('-').next() {
            Some("fr") => Language::French,
            Some("ja") => Language::Japanese,
            Some("ar") => Language::Arabic,
            Some("hi") => Language::Hindi,
            Some("th") => Language::Thai,
            Some("en")
                if tag
                    .get(..5)
                    .is_some_and(|tag| tag.eq_ignore_ascii_case("en-GB")) =>
            {
                Language::BritishEnglish
            }
            _ => Language::AmericanEnglish,
        };
        Ok(Self { locale, language })
    }

    /// Returns the inclusive minimum message when `minimum` is true, or the inclusive maximum message otherwise.
    pub fn format_bound(
        self,
        bound: ClockBound<'_>,
        options: ClockValidationOptions<'_>,
        minimum: bool,
    ) -> Result<String, WallTimeError> {
        let civil = bound.wall.date_time()?;
        let (clock, short_zone) = self.comparable_clock(civil, bound.zone, options)?;
        let mut formatted = self.format_time(clock, options, short_zone.is_some());
        if let Some(zone) = short_zone {
            formatted.push(' ');
            formatted.push_str(&zone);
        }
        // React Stately 3.51.0, dist/private/intl/datepicker/{en-US,fr-FR,ja-JP,ar-AE}.mjs.
        // The archive has no Hindi or Thai date validation templates. Its English message is the fallback.
        Ok(match (self.language, minimum) {
            (Language::French, true) => format!("La valeur doit être {formatted} ou ultérieure."),
            (Language::French, false) => format!("La valeur doit être {formatted} ou antérieure."),
            (Language::Japanese, true) => format!("値は {formatted} 以上にする必要があります。"),
            (Language::Japanese, false) => format!("値は {formatted} 以下にする必要があります。"),
            (Language::Arabic, true) => format!("يجب أن تكون القيمة {formatted} أو بعد ذلك."),
            (Language::Arabic, false) => format!("يجب أن تكون القيمة {formatted} أو قبل ذلك."),
            (_, true) => format!("Value must be {formatted} or later."),
            (_, false) => format!("Value must be {formatted} or earlier."),
        })
    }

    fn comparable_clock(
        self,
        civil: DateTime,
        bound_zone: Option<(&str, i32)>,
        options: ClockValidationOptions<'_>,
    ) -> Result<(DateTime, Option<String>), WallTimeError> {
        let Some(zone_name) = options.display_zone.or(bound_zone.map(|(name, _)| name)) else {
            return Ok((civil, None));
        };
        let zone = DATABASE
            .get(zone_name)
            .map_err(|_| WallTimeError::UnknownZone)?;
        let (clock, instant) = if let Some((_, offset_minutes)) = bound_zone {
            use WallTimeError::OutsideSupportedRange;
            let offset = offset_minutes
                .checked_mul(60)
                .and_then(|seconds| Offset::from_seconds(seconds).ok())
                .ok_or(OutsideSupportedRange)?;
            let instant = offset
                .to_timestamp(civil)
                .map_err(|_| OutsideSupportedRange)?;
            (instant.to_zoned_datetime(zone.clone()).datetime(), instant)
        } else {
            let instant = zone
                .to_timestamp(civil)
                .map_err(|_| WallTimeError::OutsideSupportedRange)?;
            (civil, instant)
        };
        let info = zone.to_offset_info(instant);
        let name = zone.iana_name().unwrap_or(zone_name);
        let short_name = (!options.hide_time_zone).then(|| {
            self.short_zone(
                name,
                instant.as_second(),
                info.dst().is_dst(),
                info.offset().seconds(),
            )
        });
        Ok((clock, short_name))
    }

    fn format_time(
        self,
        clock: DateTime,
        options: ClockValidationOptions<'_>,
        shows_zone: bool,
    ) -> String {
        use ClockPrecision::{Hour, Second};
        let hour = i32::from(clock.hour());
        let hour_cycle = options.hour_cycle.unwrap_or(self.locale.hour_cycle);
        let period = (hour_cycle == HourCycle::H12).then(|| {
            if hour < 12 {
                self.locale.am
            } else {
                self.locale.pm
            }
        });
        let hour = if period.is_some() {
            (hour + 11) % 12 + 1
        } else {
            hour
        };
        if self.language == Language::Thai
            && shows_zone
            && options.precision == Second
            && period.is_none()
        {
            return format!(
                "{} นาฬิกา {} นาที {} วินาที",
                self.number(hour, false),
                self.number(i32::from(clock.minute()), true),
                self.number(i32::from(clock.second()), true)
            );
        }
        let padded = period.is_none()
            && match self.language {
                Language::BritishEnglish | Language::French => options.precision != Second,
                Language::Thai => shows_zone && options.precision == Hour,
                _ => false,
            };
        let mut time = self.number(hour, padded);
        if options.precision == Hour && self.language == Language::French && period.is_none() {
            time.push_str(" h");
        } else if options.precision == Hour && self.language == Language::Japanese {
            time.push('時');
        }
        if options.precision != Hour {
            time.push_str(self.locale.time_separator);
            time.push_str(&self.number(i32::from(clock.minute()), true));
        }
        if options.precision == Second {
            time.push_str(self.locale.time_separator);
            time.push_str(&self.number(i32::from(clock.second()), true));
        }
        if let Some(period) = period {
            if self.language == Language::Japanese {
                time.insert_str(0, period);
            } else {
                time.push(' ');
                time.push_str(period);
            }
        }
        time
    }

    fn number(self, value: i32, padded: bool) -> String {
        let ascii = if padded {
            format!("{value:02}")
        } else {
            value.to_string()
        };
        ascii
            .bytes()
            .map(|digit| self.locale.digits[usize::from(digit - b'0')])
            .collect()
    }

    fn short_zone(self, name: &str, second: i64, daylight: bool, offset_seconds: i32) -> String {
        let names = self.language.zones();
        let name =
            lookup(data::ALIASES, name, |(name, _)| name).map_or(name, |(_, primary)| primary);
        let short = |table: &'static ShortNames, name: &str| {
            let (_, standard, daylight_name) = lookup(table, name, |(name, _, _)| name)?;
            let result = if daylight { *daylight_name } else { *standard };
            (!result.is_empty()).then_some(result)
        };
        let localized = short(names.direct, name).or_else(|| {
            let (_, periods) = lookup(data::METAZONE_PERIODS, name, |(zone, _)| zone)?;
            let (_, _, metazone) = periods
                .iter()
                .find(|(from, to, _)| (*from..*to).contains(&second))?;
            short(names.metazones, metazone)
        });
        if let Some(value) = localized {
            return value.into();
        }
        if offset_seconds == 0 {
            return names.zero.into();
        }
        let total_minutes = offset_seconds.abs() / 60;
        let hours = self.number(total_minutes / 60, false);
        let minutes = total_minutes % 60;
        let sign = if offset_seconds < 0 {
            names.minus
        } else {
            names.plus
        };
        let difference = if minutes == 0 {
            format!("{sign}{hours}")
        } else {
            format!("{sign}{hours}:{}", self.number(minutes, true))
        };
        names.gmt.replace("{0}", &difference)
    }
}

fn lookup<'a, T>(rows: &'a [T], name: &str, key: impl Fn(&T) -> &str) -> Option<&'a T> {
    rows.binary_search_by(|row| key(row).cmp(name))
        .ok()
        .map(|i| &rows[i])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bound(month: i32, zone: &str, offset: i32) -> ClockBound<'_> {
        ClockBound {
            wall: WallTime {
                year: 2024,
                month,
                day: 28,
                hour: 9,
                minute: 30,
                second: 20,
            },
            zone: Some((zone, offset)),
        }
    }

    #[test]
    fn picker_bounds_use_localized_zone_names_and_offset_fallbacks() {
        let options = ClockValidationOptions {
            precision: ClockPrecision::Second,
            ..Default::default()
        };
        for (tag, bound, expected) in [
            (
                "en-US",
                bound(2, "America/New_York", -300),
                "Value must be 9:30:20 AM EST or later.",
            ),
            (
                "en-US",
                bound(7, "America/New_York", -240),
                "Value must be 9:30:20 AM EDT or later.",
            ),
            (
                "en-US",
                bound(7, "America/Havana", -240),
                "Value must be 9:30:20 AM GMT-4 or later.",
            ),
            (
                "en-US",
                bound(2, "Australia/Adelaide", 630),
                "Value must be 9:30:20 AM GMT+10:30 or later.",
            ),
            (
                "en-GB",
                bound(7, "Europe/London", 60),
                "Value must be 9:30:20 BST or later.",
            ),
            (
                "fr-FR",
                bound(2, "America/New_York", -300),
                "La valeur doit être 9:30:20 UTC−5 ou ultérieure.",
            ),
            (
                "ja-JP",
                bound(2, "Asia/Tokyo", 540),
                "値は 9:30:20 JST 以上にする必要があります。",
            ),
            (
                "hi-IN",
                bound(2, "Asia/Kolkata", 330),
                "Value must be 9:30:20 am IST or later.",
            ),
            (
                "ar-EG",
                bound(7, "Africa/Cairo", 180),
                "يجب أن تكون القيمة ٩:٣٠:٢٠ ص غرينتش+٣ أو بعد ذلك.",
            ),
            (
                "th-TH",
                bound(2, "Asia/Bangkok", 420),
                "Value must be 9 นาฬิกา 30 นาที 20 วินาที GMT+7 or later.",
            ),
        ] {
            let formatter = ClockValidationFormatter::for_tag(tag).unwrap();
            assert_eq!(
                formatter.format_bound(bound, options, true).unwrap(),
                expected,
                "{tag}"
            );
        }
    }

    #[test]
    fn picker_bounds_convert_before_applying_precision_and_hidden_zone() {
        let formatter = ClockValidationFormatter::for_tag("en-US-u-hc-h23").unwrap();
        let options = ClockValidationOptions {
            precision: ClockPrecision::Minute,
            display_zone: Some("Europe/London"),
            hide_time_zone: true,
            ..Default::default()
        };
        let new_york = bound(2, "America/New_York", -300);
        assert_eq!(
            formatter.format_bound(new_york, options, false).unwrap(),
            "Value must be 14:30 or earlier."
        );
        let options = ClockValidationOptions {
            precision: ClockPrecision::Hour,
            ..options
        };
        assert_eq!(
            formatter.format_bound(new_york, options, false).unwrap(),
            "Value must be 14 or earlier."
        );
        let options = ClockValidationOptions {
            display_zone: Some("Invalid/City"),
            ..options
        };
        assert_eq!(
            formatter.format_bound(new_york, options, false),
            Err(WallTimeError::UnknownZone)
        );
    }
}
