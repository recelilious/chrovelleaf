import {spawnSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stageFixture} from './distribution/consumer.mjs';
import {inspectArchive} from './distribution/inventory.mjs';

const [archiveArg, directoryArg, ...extra] = process.argv.slice(2);
const archiveRoot = basename(archiveArg ?? '', '.crate');
if (!archiveArg?.endsWith('.crate') || !/^chrovelleaf-\d+\.\d+\.\d+$/.test(archiveRoot) || !directoryArg || extra.length) {
  throw new Error('Usage: node tools/stage-packaged-dates.mjs ARCHIVE NEW_STAGE_DIRECTORY');
}
const archive = resolve(archiveArg);
const directory = resolve(directoryArg);
const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(directory);
const command = (program, args, cwd, {capture = false} = {}) => {
  const result = spawnSync(program, args, {
    cwd, encoding: 'utf8', stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} exited with ${result.status ?? result.signal}`);
  return result.stdout;
};
const audit = inspectArchive(archive, archiveRoot, root, directory, command);
const {consumer} = stageFixture(root, 'dates-consumer', directory, archiveRoot);
const report = {archive: audit.archive, sha256: audit.sha256, sourceRevision: audit.sourceRevision, consumer};
writeFileSync(join(directory, 'stage.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
