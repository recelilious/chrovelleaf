use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use crate::input_probe::duplication::{PopoverCapture, PopoverImage};
use crate::input_probe::interval_ms;
use crate::metrics::summary;

use super::{Run, FULL, STEPS};

fn intermediate(code: u16) -> bool {
    (1..FULL).contains(&code)
}

fn motion_pair(phase: u16, previous: u16, next_phase: u16, next: u16) -> bool {
    phase == next_phase && previous != next && (intermediate(previous) || intermediate(next))
}

fn trend(images: &[&PopoverImage], increasing: bool) -> bool {
    let mut partial = images
        .iter()
        .map(|image| image.opacity_code)
        .filter(|&code| intermediate(code));
    let Some(first) = partial.next() else {
        return false;
    };
    partial.next_back().is_some_and(|last| {
        if increasing {
            last > first
        } else {
            last < first
        }
    })
}

fn swatch_color(rgb: [u8; 3], green: bool) -> bool {
    let [red, green_channel, _] = rgb;
    if green {
        green_channel.saturating_sub(red) > 16
    } else {
        red.saturating_sub(green_channel) > 16
    }
}

pub(super) fn report(
    run: &Run,
    capture: Option<&PopoverCapture>,
    extended: bool,
    reduced: bool,
    hz: i64,
) -> Value {
    let mut errors = Vec::new();
    if !run.initial_render_ok || !run.final_state_ok || run.idle.is_none() {
        errors.push("incomplete run or capture startup");
    }
    if run.actions.len() != STEPS.len() || run.actions.iter().any(|action| !action.verified) {
        errors.push("action precondition, focus, or callback failed");
    }
    let empty = PopoverCapture::default();
    let capture = capture.unwrap_or(&empty);
    let images = &capture.images;
    if capture.hidden_or_moved_updates != 0
        || capture.inactive_updates != 0
        || capture.unreadable_updates != 0
    {
        errors.push("covered, inactive, moved, or unreadable desktop image");
    }
    if !images
        .first()
        .is_some_and(|image| image.phase == 0 && image.opacity_code == 0)
        || images
            .windows(2)
            .any(|pair| pair[0].phase > pair[1].phase || pair[0].qpc >= pair[1].qpc)
    {
        errors.push("desktop sequence is missing its baseline or is out of order");
    }
    let mut by_phase = BTreeMap::<u16, Vec<&PopoverImage>>::new();
    for image in images {
        by_phase.entry(image.phase).or_default().push(image);
    }
    let phases = |phase| by_phase.get(&phase).map(Vec::as_slice).unwrap_or_default();
    let expected: BTreeSet<_> = (0..=STEPS.len() as u16).collect();
    if by_phase.keys().copied().collect::<BTreeSet<_>>() != expected {
        errors.push("one or more action phases lack desktop images");
    }
    if [(1, FULL), (4, 0), (5, FULL), (7, FULL), (9, 0)]
        .iter()
        .any(|&(phase, code)| {
            phases(phase)
                .last()
                .is_none_or(|image| image.opacity_code != code)
        })
    {
        errors.push("desktop sequence lacks settled open or closed endpoints");
    }
    if reduced {
        if images.iter().any(|image| intermediate(image.opacity_code)) {
            errors.push("reduced-motion capture contains an intermediate opacity");
        }
    } else {
        let complete_exit = [phases(3), phases(4)].concat();
        for (samples, growing) in [
            (phases(1), true),
            (&complete_exit, false),
            (phases(5), true),
            (phases(6), false),
            (phases(7), true),
            (phases(9), false),
        ] {
            if !trend(samples, growing) {
                errors.push("nominal transition lacks multiple changing desktop samples");
                break;
            }
        }
        if !phases(4).iter().any(|image| {
            (FULL / 3..FULL).contains(&image.opacity_code) && swatch_color(image.swatch, extended)
        }) {
            errors.push("exit swatch does not establish expected live or retained paint");
        }
    }
    if !phases(2)
        .iter()
        .any(|image| image.opacity_code == FULL && swatch_color(image.swatch, false))
        || !phases(8)
            .iter()
            .any(|image| image.opacity_code == FULL && swatch_color(image.swatch, true))
    {
        errors.push("desktop swatch does not prove pre-exit and reopened content");
    }

    let app_codes: BTreeSet<_> = run
        .redraws
        .iter()
        .map(|frame| (frame.phase, frame.opacity_code))
        .collect();
    let desktop_codes: BTreeSet<_> = images
        .iter()
        .map(|image| (image.phase, image.opacity_code))
        .collect();
    let mut first_draw = BTreeMap::new();
    for frame in &run.redraws {
        first_draw
            .entry((frame.phase, frame.opacity_code))
            .or_insert(frame.qpc);
    }
    let unmatched_app: Vec<_> = app_codes.difference(&desktop_codes).copied().collect();
    let unmatched_desktop: Vec<_> = desktop_codes.difference(&app_codes).copied().collect();
    let mut latencies = Vec::new();
    for action in &run.actions {
        if let Some(frame) = phases(action.phase).iter().find(|image| {
            image.qpc >= action.verified_qpc
                && first_draw
                    .get(&(image.phase, image.opacity_code))
                    .is_some_and(|&qpc| qpc <= image.qpc)
        }) {
            let state_ms = interval_ms(action.dispatch_qpc, action.verified_qpc, hz);
            let image_ms = interval_ms(action.dispatch_qpc, frame.qpc, hz);
            latencies.push(json!({"phase": action.phase, "name": action.name, "state_ms": state_ms, "image_ms": image_ms }));
        }
    }
    if latencies.len() != STEPS.len() {
        errors.push("one or more actions lack an image with a matching client code and timestamp");
    }
    let app_ms = run
        .redraws
        .windows(2)
        .filter(|pair| {
            motion_pair(
                pair[0].phase,
                pair[0].opacity_code,
                pair[1].phase,
                pair[1].opacity_code,
            )
        })
        .filter_map(|pair| interval_ms(pair[0].qpc, pair[1].qpc, hz));
    let desktop_ms = images
        .windows(2)
        .filter(|pair| {
            motion_pair(
                pair[0].phase,
                pair[0].opacity_code,
                pair[1].phase,
                pair[1].opacity_code,
            )
        })
        .filter_map(|pair| interval_ms(pair[0].qpc, pair[1].qpc, hz));
    json!({
        "accepted": errors.is_empty(), "errors": errors, "matched_actions": latencies,
        "client_motion_interval_ms": summary(app_ms), "desktop_motion_interval_ms": summary(desktop_ms),
        "client_distinct_codes": app_codes.len(), "desktop_distinct_codes": desktop_codes.len(),
        "client_repeated_codes": run.redraws.len() - app_codes.len(),
        "unmatched_client_codes": unmatched_app, "unmatched_desktop_codes": unmatched_desktop,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn motion_intervals_require_changed_codes_within_a_phase() {
        assert!(motion_pair(1, 0, 1, 90));
        assert!(motion_pair(1, 4000, 1, FULL));
        assert!(!motion_pair(1, 90, 2, 92));
        assert!(!motion_pair(1, 90, 1, 90));
        assert!(!motion_pair(1, 0, 1, FULL));
    }

    #[test]
    fn swatch_requires_channel_separation() {
        assert!(swatch_color([239, 48, 32], false));
        assert!(swatch_color([22, 236, 85], true));
        assert!(!swatch_color([80, 83, 87], true));
    }
}
