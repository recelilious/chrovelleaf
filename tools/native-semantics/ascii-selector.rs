// SPDX-License-Identifier: Apache-2.0
// This wrapper exists for one shaping call with one style. The selector
// initializes its query on the first character of each segment. A second
// occurrence of a printable ASCII character has identical font coverage.
// The shaper still receives every character of each run together.
struct AsciiSelector<S> {
    inner: S,
    fonts: [Option<FontInstance>; 95],
}

impl<S: parley_engine::FontSelector> parley_engine::FontSelector for AsciiSelector<S> {
    fn begin_segment(
        &mut self,
        segment: &parley_engine::itemize::Segment,
        options: &ShapeOptions<'_>,
    ) {
        self.fonts.fill(None);
        self.inner.begin_segment(segment, options);
    }

    fn select_font(
        &mut self,
        segment: &parley_engine::itemize::Segment,
        options: &ShapeOptions<'_>,
        cluster: &mut CharCluster,
    ) -> Option<FontInstanceRef<'_>> {
        let [character] = cluster.chars() else {
            return self.inner.select_font(segment, options, cluster);
        };
        let slot = &mut self.fonts[character.ch as usize - 32];
        if slot.is_none() {
            *slot = Some(self.inner.select_font(segment, options, cluster)?.into());
        }
        slot.as_ref().map(FontInstance::as_ref)
    }
}

fn use_ascii_selector(text: &str, style_count: usize, has_boxes: bool) -> bool {
    #[cfg(feature = "std")]
    {
        static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        (513..=32768).contains(&text.len())
            && style_count == 1
            && !has_boxes
            && *ENABLED
                .get_or_init(|| std::env::var("CHROVELLEAF_REUSE_RUNS").as_deref() == Ok("1"))
            && text.bytes().all(|b| (32..=126).contains(&b))
    }
    #[cfg(not(feature = "std"))]
    {
        let _ = (text, style_count, has_boxes);
        false
    }
}
