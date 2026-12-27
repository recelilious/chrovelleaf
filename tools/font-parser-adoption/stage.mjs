// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stageFixture} from '../distribution/consumer.mjs';
import {preparedPackage} from '../distribution/package-identity.mjs';

const [destination, ...extra] = process.argv.slice(2);
assert(destination && !extra.length, 'Usage: node stage.mjs DIRECTORY_WITH_UNPACKED_CHROVELLEAF');
const checkout = fileURLToPath(new URL('../../', import.meta.url));
const {consumer} = stageFixture(checkout, 'text-fields', resolve(destination), preparedPackage(destination).directory);

function replaceOnce(file, previous, next) {
  const path = join(consumer, file);
  const input = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  assert.equal(input.split(previous).length, 2, 'Text field fixture changed at ' + file);
  writeFileSync(path, input.replace(previous, next));
}

replaceOnce('ui/main.slint', 'title: "Chrovelleaf text fields";',
  'title: "Font parser 507 · Café Ångström Ω Ж";');
replaceOnce('src/main.rs', '\n    app.run()\n}', [
  '',
  '    app.set_title_value("Café Ångström Ω Ж".into());',
  '    app.set_search_value("Résumé — naïve — déjà vu".into());',
  '    let weak = app.as_weak();',
  '    slint::Timer::single_shot(std::time::Duration::from_millis(1200), move || {',
  '        let app = weak.upgrade().expect("live font comparison");',
  '        let pixels = app.window().take_snapshot().expect("software window snapshot");',
  '        if let Some(path) = std::env::var_os("CHROVELLEAF_FONT_PROBE_IMAGE") {',
  '            let mut output = Vec::from(pixels.width().to_le_bytes());',
  '            output.extend_from_slice(&pixels.height().to_le_bytes());',
  '            output.extend_from_slice(pixels.as_bytes());',
  '            std::fs::write(path, output).expect("save the rendered text fixture");',
  '        }',
  '    });',
  '    slint::Timer::single_shot(std::time::Duration::from_secs(4), || {',
  '        slint::quit_event_loop().expect("quit the font comparison");',
  '    });',
  '    app.run()',
  '}',
].join('\n'));
