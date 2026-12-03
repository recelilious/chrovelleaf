// SPDX-License-Identifier: Apache-2.0

use crate::{
    FormEvaluation, FormField, FormSupport, FormValidation, FormValidationWindow, FormValue,
};
use chrovelleaf::text_fields::{evaluate, Field};
use slint::{ComponentHandle, Model, ModelRc, Timer, TimerMode, VecModel};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub fn run(reader: bool) -> Result<(), slint::PlatformError> {
    let window = FormValidationWindow::new()?;
    window.set_reader_profile(reader);
    window.global::<FormSupport>().on_evaluate(evaluate_fields);
    let timer = Timer::default();
    if reader {
        let weak = window.as_weak();
        let mut last = None;
        timer.start(TimerMode::Repeated, Duration::from_millis(25), move || {
            let Some(window) = weak.upgrade() else { return };
            let state = (
                window.get_attempts(), window.get_resets(),
                window.get_title_invalid(), window.get_notes_invalid(),
            );
            if last != Some(state) {
                last = Some(state);
                let ms = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
                let (attempts, resets, title, notes) = state;
                println!("{{\"event\":\"validation\",\"ms\":{ms},\"attempts\":{attempts},\"resets\":{resets},\"titleInvalid\":{title},\"notesInvalid\":{notes}}}");
            }
        });
    }
    window.run()
}

fn evaluate_fields(fields: ModelRc<FormField>, mode: FormValidation) -> FormEvaluation {
    let fields = fields.iter().map(|field| Field {
        name: field.name,
        value: field.value,
        enabled: field.enabled,
        read_only: field.read_only,
        required: field.required,
        invalid: field.invalid,
    });
    let (invalid_index, values) = match evaluate(fields, mode == FormValidation::Native) {
        Ok(entries) => (
            -1,
            entries
                .into_iter()
                .map(|(name, value)| FormValue { name, value })
                .collect(),
        ),
        Err(index) => (index as i32, Vec::new()),
    };
    FormEvaluation {
        ready: true,
        invalid_index,
        values: ModelRc::new(VecModel::from(values)),
    }
}
