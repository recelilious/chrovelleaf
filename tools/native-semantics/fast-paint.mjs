// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const roundedRectangleAnchor = `        self.draw_clipped(geometry, rounded_clips, None, &rr);`;

const unitRadius = `        let shape = &rr.shape;
        let r = &shape.radius;
        if rr.width.get() == 0
            && rr.inner_color.alpha == u8::MAX
            && r.top_left == 1
            && r.top_right == 1
            && r.bottom_left == 1
            && r.bottom_right == 1
            && geometry.size.width >= 2
            && geometry.size.height >= 2
            && shape.left_clip.get() == 0
            && shape.right_clip.get() == 0
            && shape.top_clip.get() == 0
            && shape.bottom_clip.get() == 0
            && rounded_clips.is_empty()
        {
            // ArcEdge's fixed-point tangent at the center of a radius-one corner pixel
            // covers 212/255 of that pixel. The rest of each edge row is a solid span.
            const COVERAGE: u16 = 212;
            let fill = rr.inner_color;
            let covered = |channel| (channel as u16 * COVERAGE / 255) as u8;
            let corner = PremultipliedRgbaColor {
                red: covered(fill.red),
                green: covered(fill.green),
                blue: covered(fill.blue),
                alpha: COVERAGE as u8,
            };
            let top = geometry.min_y();
            let bottom = geometry.max_y() - 1;
            self.foreach_ranges(&geometry, |line, buffer, left_clip, right_clip| {
                if line != top && line != bottom {
                    TargetPixel::blend_slice(buffer, fill);
                    return;
                }
                let left = (left_clip == 0) as usize;
                let right = buffer.len() - (right_clip == 0) as usize;
                if left != 0 {
                    buffer[0].blend(corner);
                }
                if left < right {
                    TargetPixel::blend_slice(&mut buffer[left..right], fill);
                }
                if right < buffer.len() {
                    buffer[right].blend(corner);
                }
            });
            return;
        }
`;

export function applyFastPaint(directory) {
  const file = join(directory, 'lib.rs');
  const stock = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const index = stock.indexOf(roundedRectangleAnchor);
  assert(index >= 0 && stock.lastIndexOf(roundedRectangleAnchor) === index, 'Review the software renderer patch anchor');
  assert(!stock.includes(unitRadius), 'Software renderer patch is already applied');
  const patched = stock.slice(0, index) + unitRadius + stock.slice(index);
  const tests = readFileSync(new URL('./fast-paint.test.rs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  writeFileSync(file, `${patched.trimEnd()}\n\n${tests}`);
}
