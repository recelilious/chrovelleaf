// SPDX-License-Identifier: Apache-2.0
// Included in parley_engine 0.12.0's shape::shaper. Cache only the output
// of HarfRust. Itemization, fallback, character flags and lines stay live.
use core::ops::Range as ByteRange;
use harfrust::{GlyphInfo, GlyphPosition};

struct SavedRun {
    bytes: ByteRange<usize>,
    font: FontInstance,
    size: f32,
    language: Option<Language>,
    script: harfrust::Script,
    rtl: bool,
    features: Vec<FontFeature>,
    variations: Vec<FontVariation>,
    infos: Vec<GlyphInfo>,
    positions: Vec<GlyphPosition>,
}

#[derive(Default)]
struct ParagraphRuns {
    text: alloc::string::String,
    previous: Vec<Option<SavedRun>>,
    current: Vec<Option<SavedRun>>,
    prefix: usize,
    suffix: usize,
    old_len: usize,
    next: usize,
    glyphs: usize,
    active: bool,
    verify: bool,
}

impl ParagraphRuns {
    fn new() -> Option<alloc::boxed::Box<Self>> {
        #[cfg(feature = "std")]
        if std::env::var("CHROVELLEAF_REUSE_RUNS").as_deref() == Ok("1") {
            return Some(alloc::boxed::Box::new(Self {
                verify: std::env::var("CHROVELLEAF_VERIFY_RUNS").as_deref() == Ok("1"),
                ..Self::default()
            }));
        }
        None
    }

    fn start(&mut self, text: &str) {
        self.active = (513..=32768).contains(&text.len());
        if !self.active {
            return;
        }
        mem::swap(&mut self.current, &mut self.previous);
        self.current.clear();
        self.next = 0;
        self.glyphs = 0;
        self.old_len = self.text.len();
        self.prefix = text
            .bytes()
            .zip(self.text.bytes())
            .take_while(|(a, b)| a == b)
            .count();
        self.suffix = text
            .bytes()
            .rev()
            .zip(self.text.bytes().rev())
            .take(text.len().min(self.old_len) - self.prefix)
            .take_while(|(a, b)| a == b)
            .count();
        self.text.clear();
        self.text.push_str(text);
    }

    fn keep(&mut self, entry: SavedRun) {
        if self.can_store(entry.infos.len()) {
            self.glyphs += entry.infos.len();
            self.current.push(Some(entry));
        }
    }

    fn can_store(&self, count: usize) -> bool {
        self.current.len() < 2048 && self.glyphs + count <= 32768
    }

    // Match the complete font run and its surrounding shaping context.
    // HarfRust 0.12.0 reads five Unicode scalars on either side. Twenty
    // unchanged UTF-8 bytes cover them even for supplementary characters.
    fn take_run(&mut self, bytes: &ByteRange<usize>) -> Option<SavedRun> {
        let len = self.text.len();
        let start = if (self.prefix == len && len == self.old_len) || bytes.end + 20 <= self.prefix
        {
            bytes.start
        } else if bytes.start >= len - self.suffix + 20 {
            self.old_len - (len - bytes.start)
        } else {
            return None;
        };
        while let Some(slot) = self.previous.get_mut(self.next) {
            let run = slot.as_ref()?;
            if run.bytes.start > start {
                break;
            }
            self.next += 1;
            if run.bytes.start == start && run.bytes.len() == bytes.len() {
                return slot.take();
            }
        }
        None
    }
}
