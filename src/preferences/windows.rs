use super::{ColorScheme, ForcedColors, Rgb, SystemColors, SystemPreferences};
use std::{
    cell::Cell,
    mem::size_of,
    ptr::{from_mut, null_mut},
    time::Duration,
};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::ERROR_SUCCESS,
        Graphics::Gdi::GetSysColor,
        System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD},
        UI::{
            Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW},
            WindowsAndMessaging::{
                SystemParametersInfoW, SPI_GETCLIENTAREAANIMATION, SPI_GETHIGHCONTRAST,
            },
        },
    },
};

pub(super) type Subscription = slint::Timer;

fn read_app_scheme() -> Option<ColorScheme> {
    let mut value = 0u32;
    let mut size = size_of::<u32>() as u32;
    // SAFETY: The names are static NUL-terminated UTF-16 and the output fits a DWORD.
    let result = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("AppsUseLightTheme"),
            RRF_RT_REG_DWORD,
            null_mut(),
            from_mut(&mut value).cast(),
            &mut size,
        )
    };
    match (result, value) {
        (ERROR_SUCCESS, 0) => Some(ColorScheme::Dark),
        (ERROR_SUCCESS, 1) => Some(ColorScheme::Light),
        _ => None,
    }
}

fn read_reduced_motion() -> Option<bool> {
    let mut animations_enabled = 0i32;
    // SAFETY: This SPI_GET action writes one Win32 BOOL and leaves system settings intact.
    let success = unsafe {
        SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            from_mut(&mut animations_enabled).cast(),
            0,
        )
    };
    (success != 0).then_some(animations_enabled == 0)
}

fn read_forced_colors_active() -> Option<bool> {
    let mut settings = HIGHCONTRASTW {
        cbSize: size_of::<HIGHCONTRASTW>() as u32,
        dwFlags: 0,
        lpszDefaultScheme: null_mut(),
    };
    // SAFETY: The versioned structure is writable and sized as required by SPI_GETHIGHCONTRAST.
    let success = unsafe {
        SystemParametersInfoW(
            SPI_GETHIGHCONTRAST,
            settings.cbSize,
            from_mut(&mut settings).cast(),
            0,
        )
    };
    (success != 0).then_some(settings.dwFlags & HCF_HIGHCONTRASTON != 0)
}

fn contrast_scheme(canvas: Rgb) -> ColorScheme {
    fn linear(channel: u8) -> f64 {
        let srgb = f64::from(channel) / 255.0;
        if srgb <= 0.04045 {
            srgb / 12.92
        } else {
            ((srgb + 0.055) / 1.055).powf(2.4)
        }
    }

    let luminance =
        0.2126 * linear(canvas.red) + 0.7152 * linear(canvas.green) + 0.0722 * linear(canvas.blue);
    if luminance < 0.33 {
        ColorScheme::Dark
    } else {
        ColorScheme::Light
    }
}

fn snapshot(
    color_scheme: Option<ColorScheme>,
    reduced_motion: Option<bool>,
    active: Option<bool>,
    read_palette: impl FnOnce() -> SystemColors,
) -> SystemPreferences {
    match active {
        Some(true) => {
            let colors = read_palette();
            SystemPreferences {
                color_scheme: Some(contrast_scheme(colors.canvas)),
                reduced_motion,
                forced_colors: Some(ForcedColors::Active(colors)),
            }
        }
        _ => SystemPreferences {
            color_scheme,
            reduced_motion,
            forced_colors: active.map(|_| ForcedColors::Inactive),
        },
    }
}

/// Read the current Windows appearance, animation and forced-color settings without changing them.
pub fn read_windows_preferences() -> SystemPreferences {
    snapshot(
        read_app_scheme(),
        read_reduced_motion(),
        read_forced_colors_active(),
        || {
            SystemColors::from_windows(|index| {
                // SAFETY: The palette supplies valid Win32 color indices and GetSysColor reads no pointers.
                let colorref = unsafe { GetSysColor(index) };
                let [red, green, blue, _] = colorref.to_le_bytes();
                Rgb { red, green, blue }
            })
        },
    )
}

pub(super) fn watch(on_change: impl Fn(SystemPreferences) + 'static) -> Subscription {
    let initial = read_windows_preferences();
    on_change(initial);
    let previous = Cell::new(initial);
    let timer = slint::Timer::default();
    timer.start(
        slint::TimerMode::Repeated,
        Duration::from_millis(500),
        move || {
            let current = read_windows_preferences();
            if previous.replace(current) != current {
                on_change(current);
            }
        },
    );
    timer
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Graphics::Gdi::{COLOR_BTNSHADOW, COLOR_BTNTEXT, COLOR_WINDOWTEXT};

    fn fake_palette(channel: u8) -> SystemColors {
        SystemColors::from_windows(|index| Rgb {
            red: index as u8,
            green: channel,
            blue: channel,
        })
    }

    #[test]
    fn button_border_uses_button_text_and_keeps_canvas_text_distinct() {
        let colors = fake_palette(0);
        assert_eq!(colors.button_border.red, COLOR_BTNTEXT as u8);
        assert_eq!(colors.button_border, colors.button_text);
        assert_ne!(colors.button_border.red, COLOR_BTNSHADOW as u8);
        assert_eq!(colors.canvas_text.red, COLOR_WINDOWTEXT as u8);
        assert_eq!(colors.field, colors.canvas);
        assert_eq!(colors.field_text, colors.canvas_text);
        assert_eq!(colors.active_text, colors.link_text);
        assert_eq!(colors.visited_text, colors.link_text);
        assert_eq!(
            colors.mark,
            Rgb {
                red: 255,
                green: 255,
                blue: 0
            }
        );
    }

    #[test]
    fn unknown_inactive_and_active_have_distinct_scopes() {
        assert_eq!(
            snapshot(None, None, None, || unreachable!()),
            SystemPreferences::default()
        );
        assert_eq!(
            snapshot(
                Some(ColorScheme::Dark),
                Some(false),
                Some(false),
                || unreachable!()
            ),
            SystemPreferences {
                color_scheme: Some(ColorScheme::Dark),
                reduced_motion: Some(false),
                forced_colors: Some(ForcedColors::Inactive),
            }
        );
        for (channel, app_scheme, expected) in [
            (0, ColorScheme::Light, ColorScheme::Dark),
            (255, ColorScheme::Dark, ColorScheme::Light),
        ] {
            let colors = fake_palette(channel);
            assert_eq!(
                snapshot(Some(app_scheme), Some(true), Some(true), || colors),
                SystemPreferences {
                    color_scheme: Some(expected),
                    reduced_motion: Some(true),
                    forced_colors: Some(ForcedColors::Active(colors)),
                }
            );
        }
    }

    #[test]
    fn contrast_scheme_uses_linear_luminance() {
        for (value, expected) in [(155, ColorScheme::Dark), (156, ColorScheme::Light)] {
            assert_eq!(
                contrast_scheme(Rgb {
                    red: value,
                    green: value,
                    blue: value
                }),
                expected
            );
        }
    }
}
