// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function applyFastBindings(core) {
  function edit(file, changes) {
    const path = join(core, file);
    let source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    for (const [before, after] of changes) {
      assert.equal(source.split(before).length, 2, `Review ${file} anchor: ${before}`);
      source = source.replace(before, after);
    }
    writeFileSync(path, source);
  }
  edit('properties.rs', [
    ['    pub struct SingleLinkedListPinHead<T>(NodePtr<T>);',
      '$&\n    include!("chrovelleaf-bindings.rs");'],
    ['let node = dep_nodes.push_front(node);', 'let node = dep_nodes.push_dependency(node);'],
    ['unsafe { *(*binding_ptr).dep_nodes.get() = Default::default() };',
      'let _reclaim = unsafe { (*(*binding_ptr).dep_nodes.get()).clear_dependencies() };'],
    ['unsafe { *self.holder.dep_nodes.get() = Default::default() };',
      'let _reclaim = unsafe { (*self.holder.dep_nodes.get()).clear_dependencies() };'],
  ]);
  writeFileSync(join(core, 'chrovelleaf-bindings.rs'),
    readFileSync(new URL('./fast-bindings.rs', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), {flag: 'wx'});
  edit('partial_renderer.rs', [
    [`            let screen_geom =
                self.current_transform().outer_transformed_rect(&clipped_geom.cast()).cast();
            self.dirty_region.draw_intersects(screen_geom)`,
    `            screen_rect(&clipped_geom, &self.current_transform())
                .is_some_and(|rect| self.dirty_region.draw_intersects(rect))`],
  ]);
}
