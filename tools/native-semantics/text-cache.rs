// SPDX-License-Identifier: Apache-2.0
// Included inside sharedparley::shaping in the optional extended workspace.
// The item's paragraph range, position and selection are always reconstructed.
struct PlainShape {
    builder: LayoutWithoutLineBreaksBuilder,
    layout: SavedShape,
    used: bool,
}

type Shaped = parley::Layout<Brush>;
type BreakKey = (Option<f32>, parley::Alignment);

pub(super) struct Lines {
    layout: Rc<Shaped>,
    key: Option<BreakKey>,
}

enum SavedShape {
    Label(Shaped),
    Document(Rc<RefCell<Lines>>),
}

// Only the bounded font cache owns the shared slot. Each live paragraph
// holds an immutable snapshot even after eviction or a different-width hit.
pub(super) enum ParagraphLayout {
    Direct(Shaped),
    Shared {
        layout: Rc<Shaped>,
        slot: alloc::rc::Weak<RefCell<Lines>>,
    },
}

impl core::ops::Deref for ParagraphLayout {
    type Target = Shaped;
    fn deref(&self) -> &Shaped {
        match self {
            Self::Direct(layout) => layout,
            Self::Shared { layout, .. } => layout,
        }
    }
}

impl SavedShape {
    fn snapshot(&self) -> ParagraphLayout {
        match self {
            Self::Label(layout) => ParagraphLayout::Direct(layout.clone()),
            Self::Document(slot) => ParagraphLayout::Shared {
                layout: slot.borrow().layout.clone(),
                slot: Rc::downgrade(slot),
            },
        }
    }
}

impl ParagraphLayout {
    pub(super) fn break_and_align(&mut self, width: Option<f32>, alignment: parley::Alignment) {
        let apply = |layout: &mut Shaped| {
            layout.break_all_lines(width);
            layout.align(alignment, parley::AlignmentOptions::default());
        };
        match self {
            Self::Direct(layout) => apply(layout),
            Self::Shared { layout, slot } => {
                let key = Some((width, alignment));
                let slot = slot.upgrade();
                if let Some(slot) = &slot {
                    let saved = slot.borrow();
                    if saved.key == key {
                        *layout = saved.layout.clone();
                        return;
                    }
                }
                // Parley can rebreak an existing layout. Copy on width or
                // alignment changes so other items keep their original lines.
                apply(Rc::make_mut(layout));
                if let Some(slot) = slot {
                    *slot.borrow_mut() = Lines {
                        layout: layout.clone(),
                        key,
                    };
                }
            }
        }
    }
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
    fn build_plain(&self, ctx: &mut FontContext, text: &str, document: bool) -> ParagraphLayout {
        // A link brush can only be emitted by a formatted span. Never admit
        // styled paragraphs, even when they happen to have no spans.
        const MAX_BYTES: usize = 512;
        const MAX_ENTRIES: usize = 192;
        if text.is_empty() || text.len() > MAX_BYTES || ctx.plain_shapes.0.is_none() {
            return ParagraphLayout::Direct(self.build(ctx, text, None, None));
        }
        let entries = ctx.plain_shapes.0.as_mut().unwrap();
        if let Some(shape) = entries.get_mut(text) {
            if shape.builder == *self {
                shape.used = true;
                return shape.layout.snapshot();
            }
        }
        if entries.len() >= MAX_ENTRIES {
            return ParagraphLayout::Direct(self.build(ctx, text, None, None));
        }
        let layout = self.build(ctx, text, None, None);
        let (saved, current) = if document {
            let saved = SavedShape::Document(Rc::new(RefCell::new(Lines {
                layout: Rc::new(layout),
                key: None,
            })));
            let current = saved.snapshot();
            (saved, current)
        } else {
            (
                SavedShape::Label(layout.clone()),
                ParagraphLayout::Direct(layout),
            )
        };
        ctx.plain_shapes.0.as_mut().unwrap().insert(
            text.into(),
            PlainShape {
                builder: self.clone(),
                layout: saved,
                used: true,
            },
        );
        current
    }
}
