// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

function edit(file, pairs) {
  let source = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  for (const [before, after] of pairs) {
    assert.equal(source.split(before).length, 2, `Expected one ${before} in ${file}`);
    source = source.replace(before, after);
  }
  writeFileSync(file, source);
}

export function applyFastText(core, renderer) {
  applyFastMask(renderer);
  const parley = join(core, 'textlayout/sharedparley');
  edit(parley + '.rs', [
    ['    pub inner: parley::FontContext,', '$&\n    plain_shapes: shaping::PlainShapes,'],
    ['            resolved_fonts: HashMap::default(),', '$&\n            plain_shapes: shaping::PlainShapes::new(),'],
    ['    pub fn begin_frame(&mut self) {', '$&\n        self.plain_shapes.begin_frame();'],
    ['        self.inner.collection.register_fonts(data, None)', '        self.plain_shapes.clear();\n$&'],
    ['        self.registered_static_fonts.clear();', '$&\n        self.plain_shapes.clear();'],
  ]);
  edit(join(parley, 'shaping.rs'), [
    ['pub(super) struct LayoutWithoutLineBreaksBuilder {', '#[derive(Clone, PartialEq)]\n$&'],
    ['    let paragraph_from_text =', `    let plain = matches!(&text, PlainOrStyledText::Plain(_));
    let document = matches!(&text, PlainOrStyledText::Plain(value) if value.contains('\\n'));
$&`],
    ['            let layout = layout_builder.build(font_context, text, formatting, Some(link_color));',
      `            let layout = if plain {
                layout_builder.build_plain(font_context, text, document)
            } else {
                ParagraphLayout::Direct(layout_builder.build(font_context, text, formatting, Some(link_color)))
            };`],
    ['    pub(super) layout: parley::Layout<Brush>,', '    pub(super) layout: ParagraphLayout,'],
    ['use super::*;', '$&\n\ninclude!("chrovelleaf-shapes.rs");'],
  ]);
  edit(join(parley, 'layout.rs'), [
    [`        para.layout.break_all_lines(max_physical_width.map(|width| width.get()));
        para.layout.align(inputs.alignment, parley::AlignmentOptions::default());`,
    '        para.layout.break_and_align(max_physical_width.map(|width| width.get()), inputs.alignment);'],
  ]);
  writeFileSync(join(parley, 'chrovelleaf-shapes.rs'),
    readFileSync(new URL('./text-cache.rs', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), {flag: 'wx'});

  // Keep the font request read that registers partial-renderer dependencies.
  // Any bitmap registration or disabled Parley retains the full match.
  edit(join(renderer, 'fonts.rs'), [
    ['enum RegisteredFont {', `#[cfg(feature = "systemfonts")]
pub(super) fn no_bitmap_fonts() -> bool {
    BITMAP_FONTS.with(|fonts| fonts.borrow().is_empty())
}

$&`],
  ]);
  edit(join(renderer, 'fonts/vectorfont.rs'), [
    ['pub struct VectorFont {', '$&\n    has_color_layers: core::cell::OnceCell<bool>,'],
    ['            synthesis: fontique::Synthesis::default(),', '$&\n            has_color_layers: Default::default(),'],
    [`                let has_layers =
                    self.swash_font_ref().table(swash::tag_from_bytes(b"COLR")).is_some();`,
      `                let has_layers = *self.has_color_layers.get_or_init(||
                    self.swash_font_ref().table(swash::tag_from_bytes(b"COLR")).is_some());`],
  ]);
  edit(join(renderer, 'lib.rs'), [
    ['        let font_request = text_input.font_request(self_rc);\n        let font = {',
      `        let font_request = text_input.font_request(self_rc);
        #[cfg(feature = "systemfonts")]
        if !parley_disabled() && fonts::no_bitmap_fonts() {
            sharedparley::draw_text_input(self, text_input, self_rc, size, self.text_layout_cache);
            return;
        }
        let font = {`],
    ['        let font_request = text.font_request(self_rc);\n\n        let font = {',
      `        let font_request = text.font_request(self_rc);

        #[cfg(feature = "systemfonts")]
        if !parley_disabled() && fonts::no_bitmap_fonts() {
            sharedparley::draw_text(self, text, Some(self_rc), size, Some(self.text_layout_cache));
            return;
        }

        let font = {`],
  ]);
}

export function applyFastMask(renderer) {
  edit(join(renderer, 'draw_functions.rs'), [
    ['        let mut tile_start = 0;', `        // Contiguous glyph coverage after clipping. Keep the texture's row
        // calculation, including stride and wrapping on the vertical axis.
        if format == TexturePixelFormat::AlphaMap
            && !rotation.mirror_height()
            && dx == Fixed::from_integer(1)
        {
            let x = off_x.truncate() + i32::from(extra_clip_begin);
            if x >= 0 && x as usize + len <= source_size.width as usize {
                let start = row_offset + x as usize;
                let opaque = TargetPixel::from_rgb(colorize.red(), colorize.green(), colorize.blue());
                for (pixel, &mask) in line_buffer.iter_mut().zip(&data[start..start + len]) {
                    let coverage = ((u16::from(mask) * u16::from(alpha)) / 255) as u8;
                    blend_coverage(pixel, opaque, colorize, coverage);
                }
                return;
            }
        }
$&`],
  ]);
}
