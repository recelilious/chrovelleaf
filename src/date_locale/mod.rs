//! Opt-in locale profiles and IANA wall-time resolution for native date controls.
//!
//! The application maps a [LocaleProfile] to its Slint-generated `DateLocale`
//! and calls [resolve_wall_time] from its existing `resolve-zoned-value` handler.

mod clock_validation;
mod clock_zone_data;
mod data;
mod time_zone;

pub use clock_validation::{
    ClockBound, ClockPrecision, ClockValidationFormatter, ClockValidationOptions,
};
pub use time_zone::{
    resolve_wall_time, Disambiguation, ResolvedWallTime, WallTime, WallTimeError, TZDB_VERSION,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DateOrder {
    MonthDayYear,
    DayMonthYear,
    YearMonthDay,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HourCycle {
    H12,
    /// Midnight is 00 and the final hour is 23. Map to Slint's `h24`.
    H23,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Calendar {
    Gregorian,
    Buddhist,
    Indian,
}

/// A locale profile for the segmented date fields and calendar controls.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocaleProfile {
    pub calendar: Calendar,
    pub order: DateOrder,
    pub hour_cycle: HourCycle,
    pub rtl: bool,
    pub date_separator: &'static str,
    pub time_separator: &'static str,
    pub am: &'static str,
    pub pm: &'static str,
    /// Stand-alone month names, in calendar order.
    pub months: [&'static str; 12],
    /// Narrow weekday labels from Sunday through Saturday.
    pub weekdays: [&'static str; 7],
    pub digits: [&'static str; 10],
    /// Sunday is 0 and Saturday is 6.
    pub first_weekday: u8,
    /// Minimum days in the first week for this locale's region.
    pub minimum_week_days: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UnsupportedLocale;

impl std::fmt::Display for UnsupportedLocale {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("unsupported date locale tag or Unicode extension")
    }
}

impl std::error::Error for UnsupportedLocale {}

impl LocaleProfile {
    /// Looks up a supported language and region with optional `u-ca`, `u-hc`
    /// and `u-nu` settings. Unsupported tags return an error.
    ///
    /// Profiles are available for `en-US`, `en-GB`, `fr-FR`, `ja-JP`,
    /// `ar-EG`, `hi-IN` and `th-TH`. Indian is available for `hi-IN`,
    /// Buddhist for `th-TH`, and Gregorian for all seven.
    pub fn for_tag(tag: &str) -> Result<Self, UnsupportedLocale> {
        let normalized = tag.to_ascii_lowercase();
        let mut subtags = normalized.split('-');
        let (Some(language), Some(region)) = (subtags.next(), subtags.next()) else {
            return Err(UnsupportedLocale);
        };
        let mut profile = match (language, region) {
            ("en", "us") => data::EN_US,
            ("en", "gb") => data::EN_GB,
            ("fr", "fr") => data::FR_FR,
            ("ja", "jp") => data::JA_JP,
            ("ar", "eg") => data::AR_EG,
            ("hi", "in") => data::HI_IN,
            ("th", "th") => data::TH_TH_BUDDHIST,
            _ => return Err(UnsupportedLocale),
        };
        let Some(extension) = subtags.next() else {
            return Ok(profile);
        };
        if extension != "u" {
            return Err(UnsupportedLocale);
        }

        let mut pairs = subtags.peekable();
        if pairs.peek().is_none() {
            return Err(UnsupportedLocale);
        }
        let (mut calendar, mut hour_cycle, mut digits) = (None, None, None);
        while let Some(key) = pairs.next() {
            match (key, pairs.next()) {
                ("ca", Some(name)) if calendar.is_none() => {
                    calendar = Some(match (name, language) {
                        ("gregory", "th") => data::TH_TH,
                        ("gregory", _) => profile,
                        ("buddhist", "th") => data::TH_TH_BUDDHIST,
                        ("indian", "hi") => data::HI_IN_INDIAN,
                        _ => return Err(UnsupportedLocale),
                    });
                }
                ("hc", Some("h12")) if hour_cycle.is_none() => hour_cycle = Some(HourCycle::H12),
                ("hc", Some("h23")) if hour_cycle.is_none() => hour_cycle = Some(HourCycle::H23),
                ("nu", Some(name)) if digits.is_none() => {
                    digits = Some(match name {
                        "latn" => data::LATN,
                        "arab" => data::ARAB,
                        "deva" => data::DEVA,
                        "thai" => data::THAI,
                        _ => return Err(UnsupportedLocale),
                    });
                }
                _ => return Err(UnsupportedLocale),
            }
        }
        profile = calendar.unwrap_or(profile);
        profile.hour_cycle = hour_cycle.unwrap_or(profile.hour_cycle);
        profile.digits = digits.unwrap_or(profile.digits);
        Ok(profile)
    }
}
