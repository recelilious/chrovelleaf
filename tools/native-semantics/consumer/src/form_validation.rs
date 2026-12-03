// SPDX-License-Identifier: Apache-2.0

use crate::{
    FormEvaluation, FormField, FormSupport, FormValidation, FormValidationWindow, FormValue,
};
use chrovelleaf::text_fields::{evaluate, Field};
use slint::{ComponentHandle, Model, ModelRc, VecModel};

pub fn run() -> Result<(), slint::PlatformError> {
    let window = FormValidationWindow::new()?;
    window.global::<FormSupport>().on_evaluate(evaluate_fields);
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
