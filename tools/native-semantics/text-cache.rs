// SPDX-License-Identifier: Apache-2.0
// Included inside sharedparley::shaping in the optional extended workspace.
// Store only the input to line breaking. Width, selection, origin and line
// offsets belong to the caller, even when it is another item showing this text.
struct PlainShape {
    builder: LayoutWithoutLineBreaksBuilder,
    layout: parley::Layout<Brush>,
    used: bool,
}

pub(super) struct PlainShapes(Option<std::collections::HashMap<std::string::String, PlainShape>>);

impl PlainShapes {
    pub(super) fn new() -> Self {
        Self(
            (std::env::var("CHROVELLEAF_REUSE_TEXT").as_deref() == Ok("1"))
                .then(std::collections::HashMap::new),
        )
    }

    pub(super) fn begin_frame(&mut self) {
        if let Some(entries) = &mut self.0 {
            entries.retain(|_, shape| std::mem::take(&mut shape.used));
        }
    }

    pub(super) fn clear(&mut self) {
        if let Some(entries) = &mut self.0 {
            entries.clear();
        }
    }
}

impl LayoutWithoutLineBreaksBuilder {
    fn build_plain(&self, ctx: &mut FontContext, text: &str) -> parley::Layout<Brush> {
        // A link brush can only be emitted by a formatted span. Never admit
        // styled paragraphs, even when they happen to have no spans.
        const MAX_BYTES: usize = 512;
        const MAX_ENTRIES: usize = 192;
        if text.is_empty() || text.len() > MAX_BYTES || ctx.plain_shapes.0.is_none() {
            return self.build(ctx, text, None, None);
        }
        let entries = ctx.plain_shapes.0.as_mut().unwrap();
        if let Some(shape) = entries.get_mut(text) {
            if shape.builder == *self {
                shape.used = true;
                return shape.layout.clone();
            }
        }
        if entries.len() >= MAX_ENTRIES {
            return self.build(ctx, text, None, None);
        }
        let layout = self.build(ctx, text, None, None);
        ctx.plain_shapes.0.as_mut().unwrap().insert(
            text.into(),
            PlainShape {
                builder: self.clone(),
                layout: layout.clone(),
                used: true,
            },
        );
        layout
    }
}
