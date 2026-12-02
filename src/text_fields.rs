//! Evaluation of the ordered fields in a native Slint form.

/// A snapshot of the properties used to validate and submit one control.
pub struct Field<T> {
    pub name: T,
    pub value: T,
    pub enabled: bool,
    pub read_only: bool,
    pub required: bool,
    pub invalid: bool,
}

/// Validates the first eligible field, then collects successful named controls.
///
/// Set `native_validation` for the Form's default validation behavior. The
/// error index is relative to the original field order. Successful entries
/// preserve input order and duplicate names.
pub fn evaluate<T: AsRef<str>>(
    fields: impl IntoIterator<Item = Field<T>>,
    native_validation: bool,
) -> Result<Vec<(T, T)>, usize> {
    let mut entries = Vec::new();
    for (index, field) in fields.into_iter().enumerate() {
        if !field.enabled {
            continue;
        }
        if native_validation
            && !field.read_only
            && (field.invalid || (field.required && field.value.as_ref().is_empty()))
        {
            return Err(index);
        }
        if !field.name.as_ref().is_empty() {
            entries.push((field.name, field.value));
        }
    }
    Ok(entries)
}
