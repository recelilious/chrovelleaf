// SPDX-License-Identifier: Apache-2.0
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stageFixture, unpackConsumerArchive} from '../distribution/consumer.mjs';

const [archive, output, ...extra] = process.argv.slice(2);
if (!archive || !output || extra.length) {
  throw new Error('Usage: node tools/overlay-retained-timing/stage.mjs STOCK_ARCHIVE NEW_DIRECTORY');
}
const root = fileURLToPath(new URL('../../', import.meta.url));
const scratch = resolve(output);
mkdirSync(scratch);
const {report, archiveRoot} = unpackConsumerArchive(root, resolve(archive), scratch);
stageFixture(root, 'consumer', scratch, archiveRoot);
writeFileSync(resolve(scratch, 'archive.json'), JSON.stringify(report, null, 2) + '\n');
console.log('Staged the Overlay example with ' + report.sourceRevision + ' (' + report.sha256 + ')');
