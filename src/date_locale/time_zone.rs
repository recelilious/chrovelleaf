use jiff::{civil::DateTime, tz::TimeZoneDatabase};
use std::{fmt, sync::LazyLock};

/// Version of the IANA zone data used on all platforms.
pub const TZDB_VERSION: &str = jiff_tzdb::VERSION;

pub(super) static DATABASE: LazyLock<TimeZoneDatabase> = LazyLock::new(TimeZoneDatabase::bundled);

/// ISO local wall-clock fields to the second, using the controls' integer types.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WallTime {
    pub year: i32,
    pub month: i32,
    pub day: i32,
    pub hour: i32,
    pub minute: i32,
    pub second: i32,
}

impl WallTime {
    pub(super) fn date_time(self) -> Result<DateTime, WallTimeError> {
        use WallTimeError::InvalidWallTime;
        if !(1..=9999).contains(&self.year) {
            return Err(InvalidWallTime);
        }
        let small = |part| i8::try_from(part).map_err(|_| InvalidWallTime);
        DateTime::new(
            self.year as i16,
            small(self.month)?,
            small(self.day)?,
            small(self.hour)?,
            small(self.minute)?,
            small(self.second)?,
            0,
        )
        .map_err(|_| InvalidWallTime)
    }
}

/// How to resolve wall times during a gap or an overlap.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum Disambiguation {
    /// Select the later instant in a gap and the earlier instant in an overlap.
    #[default]
    Compatible,
    Earlier,
    Later,
    Reject,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResolvedWallTime {
    /// Normalized wall time at the resolved instant. In a gap this can differ from the input.
    pub wall: WallTime,
    /// Exact UTC offset east of UTC.
    pub offset_seconds: i32,
    pub unix_seconds: i64,
}

impl ResolvedWallTime {
    /// Offset for Slint's `DateValue.offset-minutes`, checked for whole minutes.
    pub fn offset_minutes(self) -> Result<i32, WallTimeError> {
        if self.offset_seconds % 60 != 0 {
            return Err(WallTimeError::SubminuteOffset);
        }
        Ok(self.offset_seconds / 60)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WallTimeError {
    UnknownZone,
    InvalidWallTime,
    OutsideSupportedRange,
    Gap,
    Overlap,
    SubminuteOffset,
}

impl fmt::Display for WallTimeError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::UnknownZone => "unknown IANA time zone",
            Self::InvalidWallTime => "invalid ISO wall date or clock fields",
            Self::OutsideSupportedRange => "resolved instant is outside the supported range",
            Self::Gap => "wall time falls in an IANA time-zone gap",
            Self::Overlap => "wall time falls in an IANA time-zone overlap",
            Self::SubminuteOffset => "historical UTC offset cannot be expressed in whole minutes",
        })
    }
}

impl std::error::Error for WallTimeError {}

/// Resolves a local ISO wall time using the embedded IANA database and policy.
///
/// Input years are 1 through 9999. Local times too close to a timestamp limit
/// or normalized outside the controls' ISO year range return an error.
pub fn resolve_wall_time(
    zone: &str,
    wall: WallTime,
    policy: Disambiguation,
) -> Result<ResolvedWallTime, WallTimeError> {
    use jiff::tz::AmbiguousOffset;
    use WallTimeError::OutsideSupportedRange;

    let date_time = wall.date_time()?;
    let zone = DATABASE.get(zone).map_err(|_| WallTimeError::UnknownZone)?;
    let ambiguous = zone.to_ambiguous_zoned_datetime(date_time);
    let zoned = match policy {
        Disambiguation::Compatible => ambiguous.compatible(),
        Disambiguation::Earlier => ambiguous.earlier(),
        Disambiguation::Later => ambiguous.later(),
        Disambiguation::Reject => match ambiguous.offset() {
            AmbiguousOffset::Gap { .. } => return Err(WallTimeError::Gap),
            AmbiguousOffset::Fold { .. } => return Err(WallTimeError::Overlap),
            AmbiguousOffset::Unambiguous { .. } => ambiguous.unambiguous(),
        },
    }
    .map_err(|_| OutsideSupportedRange)?;
    let resolved = zoned.datetime();
    if !(1..=9999).contains(&resolved.year()) {
        return Err(OutsideSupportedRange);
    }
    Ok(ResolvedWallTime {
        wall: WallTime {
            year: resolved.year().into(),
            month: resolved.month().into(),
            day: resolved.day().into(),
            hour: resolved.hour().into(),
            minute: resolved.minute().into(),
            second: resolved.second().into(),
        },
        offset_seconds: zoned.offset().seconds(),
        unix_seconds: zoned.timestamp().as_second(),
    })
}
