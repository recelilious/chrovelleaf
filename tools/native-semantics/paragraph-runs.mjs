// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
function patch(path, changes) {
  let code = read(path);
  for (const [before, after] of changes) {
    assert.equal(code.split(before).length, 2, 'Check the Parley anchor ' + before.slice(0, 55));
    code = code.replace(before, () => after);
  }
  writeFileSync(path, code);
}

export function installRuns(directory) {
  const src = join(directory, 'src/shape');
  // The context guard in take_run depends on this HarfRust revision.
  patch(join(directory, 'Cargo.toml'), [
    ['[dependencies.harfrust]\nversion = "0.12.0"', '[dependencies.harfrust]\nversion = "=0.12.0"'],
  ]);
  const file = join(src, 'shaper.rs');
  patch(file, [
    ['use core::mem;', 'use core::mem;\ninclude!("chrovelleaf-runs.rs");'],
    ['pub struct Shaper {', 'pub struct Shaper {\n    paragraph_runs: Option<alloc::boxed::Box<ParagraphRuns>>,'],
    ['            char_cluster: CharCluster::default(),',
      '            char_cluster: CharCluster::default(),\n            paragraph_runs: ParagraphRuns::new(),'],
    ['        shaped_text.clear();',
      '        shaped_text.clear();\n        if let Some(cache) = &mut self.paragraph_runs { cache.start(text); }'],
    ['        let shaper_plan = scx.shape_plan_cache.entry(', `        let bytes = range.byte_range.clone();
        let rtl = segment.bidi_level.is_rtl();
        let mut cache = scx.paragraph_runs.as_deref_mut().filter(|p| p.active
            && bytes.len() < text.len() && options.features.len() <= 32 && options.variations.len() <= 32);
        let mut check = None;
        if let Some(pass) = cache.as_deref_mut()
            && let Some(mut saved) = pass.take_run(&bytes)
            && saved.font == *font && saved.size == options.font_size
            && saved.script == hb_script && saved.rtl == rtl
            && saved.language == options.language
            && saved.features == options.features && saved.variations == options.variations
        {
            saved.bytes = bytes.clone();
            if !pass.verify {
                shaped_text.push_run(text, range, segment, options, char_info, char_style_indices,
                    font, &saved.infos, &saved.positions, harf_shaper.coords());
                pass.keep(saved);
                return;
            }
            check = Some(saved);
        }
        let shaper_plan = scx.shape_plan_cache.entry(`],
    ['        shaped_text.push_run(\n', `        if let Some(pass) = cache {
            if let Some(saved) = check {
                assert!(saved.infos.iter().map(|g| (g.glyph_id, g.cluster))
                    .eq(glyph_buffer.glyph_infos().iter().map(|g| (g.glyph_id, g.cluster))));
                let coords = |p: &GlyphPosition| (p.x_offset, p.y_offset, p.x_advance, p.y_advance);
                assert!(saved.positions.iter().map(coords)
                    .eq(glyph_buffer.glyph_positions().iter().map(coords)));
                pass.keep(saved);
            } else if pass.can_store(glyph_buffer.glyph_infos().len()) {
                pass.keep(SavedRun {
                    bytes, font: font.clone(), size: options.font_size, script: hb_script, rtl,
                    language: options.language.clone(), features: options.features.to_vec(),
                    variations: options.variations.to_vec(), infos: glyph_buffer.glyph_infos().to_vec(),
                    positions: glyph_buffer.glyph_positions().to_vec(),
                });
            }
        }
        shaped_text.push_run(
`],
    ['            &glyph_buffer,', '            glyph_buffer.glyph_infos(),\n            glyph_buffer.glyph_positions(),'],
  ]);
  patch(join(src, 'shaped_text.rs'), [
    ['        glyph_buffer: &harfrust::GlyphBuffer,',
      '        glyph_infos: &[harfrust::GlyphInfo],\n        glyph_positions: &[harfrust::GlyphPosition],'],
    ['        let glyph_infos = glyph_buffer.glyph_infos();\n', ''],
    ['        let glyph_positions = glyph_buffer.glyph_positions();\n', ''],
  ]);
  writeFileSync(join(src, 'chrovelleaf-runs.rs'), read(new URL('./paragraph-runs.rs', import.meta.url)), {flag: 'wx'});
}

// An ellipsis is shaped independently of the elided string. Share only
// that standalone glyph and its font. Placement and cuts remain item-local.
export function installFrameEllipsis(directory) {
  const parley = join(directory, 'textlayout/sharedparley');
  const shaping = join(parley, 'shaping.rs');
  const builder = 'pub(super) struct LayoutWithoutLineBreaksBuilder {';
  if (!read(shaping).includes('#[derive(Clone, PartialEq)]\n' + builder)) {
    patch(shaping, [[builder, '#[derive(Clone, PartialEq)]\n' + builder]]);
  }
  const file = parley + '.rs';
  patch(file, [
    ['    pub inner: parley::FontContext,', `    pub inner: parley::FontContext,
    frame_ellipsis: Option<(LayoutWithoutLineBreaksBuilder, (parley::layout::Glyph, parley::FontData))>,`],
    ['            resolved_fonts: HashMap::default(),', '            resolved_fonts: HashMap::default(),\n            frame_ellipsis: None,'],
  ]);
  const reset = '        self.resolved_fonts.clear();';
  const source = read(file);
  assert.equal(source.split(reset).length, 4, 'Check frame and font registration resets');
  writeFileSync(file, source.replaceAll(reset, reset + '\n        self.frame_ellipsis = None;'));
  patch(join(parley, 'layout.rs'), [
    ['        let mut layout = layout_builder.build(font_context, "…", None, None);',
      `        if let Some((key, pair)) = &font_context.frame_ellipsis {
            if key == layout_builder {
                return Some(pair.clone());
            }
        }
        let mut layout = layout_builder.build(font_context, "…", None, None);`],
    ['        Some((glyph, run.run().font().clone()))', `        let pair = (glyph, run.run().font().clone());
        font_context.frame_ellipsis = Some((layout_builder.clone(), pair.clone()));
        Some(pair)`],
  ]);
}

export function installAsciiSelector(directory) {
  const src = join(directory, 'src/shape');
  patch(join(src, 'mod.rs'), [
    ['use smallvec::SmallVec;', 'use smallvec::SmallVec;\ninclude!("chrovelleaf-ascii.rs");'],
    ['    scx.shape_text(\n        text,', `    if use_ascii_selector(text, styles.len(), !inline_boxes.is_empty()) {
        let selector = AsciiSelector { inner: font_selector, fonts: core::array::from_fn(|_| None) };
        scx.shape_text(text, analysis, char_style_indices, items, selector, &mut layout.data.shaped_text);
    } else {
    scx.shape_text(
        text,`],
    ['        &mut layout.data.shaped_text,\n    );', '        &mut layout.data.shaped_text,\n    );\n    }'],
  ]);
  writeFileSync(join(src, 'chrovelleaf-ascii.rs'), read(new URL('./ascii-selector.rs', import.meta.url)), {flag: 'wx'});
}
