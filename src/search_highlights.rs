//! Build styled descriptions for search results from literal text and byte ranges.

use std::ops::Range;

use i_slint_core::styled_text::parse_markdown;
use slint::{Color, StyledText};
use unicode_segmentation::GraphemeCursor;

// Slint 1.19.1 uses this marker for @markdown interpolation in
// i-slint-common/styled_text.rs. It only belongs in the generated template.
const MARKDOWN_ARGUMENT: char = '\u{e541}';

/// Color search matches in a single styled description.
///
/// Ranges use half-open UTF-8 byte offsets into `text`. Empty, reversed, or
/// out-of-bounds ranges and ranges with an endpoint inside an extended grapheme
/// cluster are ignored. Ranges may be unsorted. Overlapping or touching valid
/// ranges are combined into one span. All input text is preserved literally.
/// Pass the original `text` as the row's plain description for accessibility.
pub fn highlight_description(text: &str, ranges: &[Range<usize>], color: Color) -> StyledText {
    let mut matches: Vec<_> = ranges
        .iter()
        .filter(|range| {
            range.start < range.end
                && is_grapheme_boundary(text, range.start)
                && is_grapheme_boundary(text, range.end)
        })
        .cloned()
        .collect();
    if matches.is_empty() {
        return StyledText::from_plain_text(text);
    }

    matches.sort_unstable_by_key(|range| range.start);
    let opening_tag = format!(
        "<font color=\"#{:02x}{:02x}{:02x}{:02x}\">",
        color.red(),
        color.green(),
        color.blue(),
        color.alpha()
    );
    let mut template = String::new();
    let mut arguments = Vec::new();
    let mut text_offset = 0;
    let mut matches = matches.into_iter().peekable();
    while let Some(mut hit) = matches.next() {
        while let Some(next) = matches.next_if(|next| next.start <= hit.end) {
            hit.end = hit.end.max(next.end);
        }
        append_literal(&mut template, &mut arguments, &text[text_offset..hit.start]);
        template.push_str(&opening_tag);
        append_literal(&mut template, &mut arguments, &text[hit.clone()]);
        template.push_str("</font>");
        text_offset = hit.end;
    }
    append_literal(&mut template, &mut arguments, &text[text_offset..]);

    // Slint parses only the template. Literal arguments arrive after parsing,
    // so they retain whitespace and can even contain the interpolation marker.
    parse_markdown(&template, &arguments)
}

fn is_grapheme_boundary(text: &str, offset: usize) -> bool {
    text.is_char_boundary(offset)
        && GraphemeCursor::new(offset, text.len(), true).is_boundary(text, 0) == Ok(true)
}

fn append_literal(template: &mut String, arguments: &mut Vec<StyledText>, text: &str) {
    if !text.is_empty() {
        template.push(MARKDOWN_ARGUMENT);
        arguments.push(StyledText::from_plain_text(text));
    }
}

#[cfg(test)]
mod tests {
    use i_slint_core::styled_text::get_raw_text;

    use super::*;

    fn highlight_color() -> Color {
        Color::from_argb_u8(0x80, 0x12, 0x34, 0x56)
    }

    #[test]
    fn colors_unsorted_overlapping_and_touching_hits() {
        let text = "日本語とעברית mixed";
        let result =
            highlight_description(text, &[12..22, 3..9, 0..3, 6..9, 3..6], highlight_color());
        let expected = StyledText::from_markdown(
            r##"<font color="#12345680">日本語</font>と<font color="#12345680">עברית</font> mixed"##,
        )
        .unwrap();

        assert_eq!(get_raw_text(&result), text);
        assert_eq!(result, expected);
    }

    #[test]
    fn ignores_invalid_ranges_without_losing_valid_matches() {
        let text = "e\u{301}🇺🇸👩‍💻\r\n中";
        let han = text.find('中').unwrap();
        let invalid = [
            0..0,
            Range { start: 3, end: 1 },
            0..1,       // Between the accent and its base.
            0..7,       // Between the two regional indicators.
            0..15,      // Inside the emoji ZWJ sequence.
            0..han - 1, // Between CR and LF.
            han + 1..text.len(),
            han..usize::MAX,
        ];
        assert_eq!(
            highlight_description(text, &invalid, highlight_color()),
            StyledText::from_plain_text(text)
        );

        let mut mixed = invalid.to_vec();
        let valid = 0..3;
        mixed.push(valid.clone());
        let styled = highlight_description(text, &mixed, highlight_color());
        assert_eq!(
            styled,
            highlight_description(text, std::slice::from_ref(&valid), highlight_color())
        );
        assert_ne!(styled, StyledText::from_plain_text(text));
        assert_eq!(get_raw_text(&styled), text);
    }

    #[test]
    fn preserves_markup_control_characters_and_whitespace_literally() {
        let prefix = " \t\r\n\n# **bold** [text](https://example.com) <https://example.com> ";
        let hit = "\t<font color=\"red\">`a`</font>&#xE541;\u{e541}\u{e000}\0  \r\n";
        let suffix = "<script>alert('x')</script> ![img](file) ~x~ \\ ";
        let text = format!("{prefix}{hit}{suffix}");
        let range = prefix.len()..prefix.len() + hit.len();
        let result = highlight_description(&text, std::slice::from_ref(&range), highlight_color());

        assert_eq!(get_raw_text(&result), text);
        assert_ne!(result, StyledText::from_plain_text(&text));
        assert_eq!(
            highlight_description(&text, &[], highlight_color()),
            StyledText::from_plain_text(&text)
        );
    }

    #[test]
    fn preserves_empty_and_whitespace_only_descriptions() {
        assert_eq!(
            highlight_description("", &[], highlight_color()),
            StyledText::from_plain_text("")
        );
        let text = " \t\r\n  ";
        let range = 0..text.len();
        let result = highlight_description(text, std::slice::from_ref(&range), highlight_color());
        assert_eq!(get_raw_text(&result), text);
        assert_ne!(result, StyledText::from_plain_text(text));
    }
}
