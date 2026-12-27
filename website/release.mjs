// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, posix} from 'node:path';
import {parseNamedExports, readDeliveryStatus, readPublicExports, stripSlintComments} from '../tools/delivery-status.mjs';
import {packageIdentity} from '../tools/distribution/package-identity.mjs';

export const repo = 'https://github.com/recelilious/chrovelleaf';
const {candidate} = JSON.parse(readFileSync(new URL('../project/schedule.json', import.meta.url), 'utf8')).rc1;
assert.equal(candidate.version, '0.1.0-rc.1');
assert.equal(candidate.acceptance.result, 'passed');
export const {version, archive: archiveName, bundle: bundleName} = packageIdentity(candidate.version);
export const releaseLabel = 'RC1';
export const tag = 'v' + version;
export const revision = candidate.revision;
export const release = repo + '/releases/tag/' + tag;
export const archive = repo + '/releases/download/' + tag + '/';
export const digest = candidate.sha256[archiveName];
export const bundleDigest = candidate.sha256[bundleName];
assert.match(digest, /^[a-f0-9]{64}$/);
assert.match(bundleDigest, /^[a-f0-9]{64}$/);
export const evidence = new URL(candidate.acceptance.evidence, repo + '/blob/main/').href;
export const releaseNotes = repo + '/blob/main/docs/rc-1-release-notes.md';
export const source = repo + '/blob/' + revision + '/';
export const targets = {
  'windows-winit': 'Windows', 'linux-wslg-wayland': 'WSLg Wayland',
  'linux-wslg-xwayland': 'WSLg XWayland', 'macos-winit': 'macOS',
  'linux-native-wayland': 'Linux Wayland', 'linux-native-x11': 'Linux X11'
};
export const labels = {untested:'Untested', compiled:'Compiled', launched:'Launched',
  'behavior-tested':'Behavior tested', compared:'Compared'};

// Resolve aliases and project-defined base classes. Keep links to the original
// declarations so a binding or default can be read in its actual context.
export function declarations(root) {
  const files = new Map();
  function resolve(file, name, seen = new Set()) {
    const key = file + ':' + name;
    assert(!seen.has(key), 'Cyclic reference ' + key);
    seen.add(key);
    if (!files.has(file)) {
      const text = stripSlintComments(readFileSync(join(root, file), 'utf8'));
      const imports = [];
      for (const [, names, path] of text.matchAll(/(?:import|export)\s*\{([^{}]+)\}\s*from\s*"([^"]+)"/g)) {
        for (const field of parseNamedExports(names)) {
          imports.push({...field, file:posix.join(posix.dirname(file), path)});
        }
      }
      files.set(file, {text, imports});
    }
    const {text, imports} = files.get(file);
    const decl = new RegExp('^(?:export\\s+)?(component|struct)\\s+' + name +
      '(?:\\s+inherits\\s+([\\w-]+))?\\s*\\{', 'm').exec(text);
    if (!decl) {
      const next = imports.find(field => field.name === name);
      if (next && !next.file.includes('@')) return resolve(next.file, next.sourceName, seen);
      return null;
    }
    const rest = text.slice(decl.index + decl[0].length);
    // Some public components only name a parent and close on the same line.
    const body = decl[1] === 'struct' ? '    ' + rest.split('}')[0].trim()
      : /^\s*}/.test(rest) ? '' : rest.split(/^}/m)[0];
    const members = [];
    for (const line of body.split('\n')) {
      // Only list simple public signatures at the outer indentation. Preserve
      // complex bindings and multi-line declarations in the linked source.
      // A binding may contain comparisons such as canvas.alpha > 0.
      const property = /^    (in-out|in|out) property\s*<([^>]+)>\s+([a-zA-Z_][\w-]*)\s*[:;]/.exec(line);
      const callback = /^    (?:pure )?callback\s+([\w-]+)(\([^;{}]*\)[^;{}]*)?;/.exec(line);
      const field = decl[1] === 'struct' && /^    ([\w-]+)\s*:\s*([^,{}]+),?\s*$/.exec(line);
      if (property) members.push([property[3], property[2], property[1]]);
      if (callback) members.push([callback[1], callback[2] || '()', 'callback']);
      if (field) members.push([field[1], field[2], 'field']);
    }
    const parent = decl[2] && resolve(file, decl[2], seen);
    return {file, kind:decl[1], members:[...members, ...(parent?.members || [])
      .filter(([key]) => !members.some(([n]) => n === key))]};
  }
  return resolve;
}

// Only show whole, compact blocks. Their links include line numbers in the
// release so readers can inspect imports, bindings and parent components.
function attachExamples(root, base, controls) {
  const files = readdirSync(join(root,base), {recursive:true})
    .filter(f=>f.endsWith('.slint')).map(f=>posix.join(base,f.replaceAll('\\','/'))).sort();
  for (const file of files) {
    const text = readFileSync(join(root,file),'utf8').replaceAll('\r\n','\n');
    const lines = text.split('\n');
    const imports = [...stripSlintComments(text).matchAll(/import\s*\{([^{}]+)\}\s*from\s*"@chrovelleaf"/g)]
      .flatMap(m=>parseNamedExports(m[1]));
    for (const entry of controls) {
      const alias = imports.find(imp=>imp.sourceName===entry.name)?.name;
      if (!alias) continue;
      entry.alias ??= alias;
      const start = new RegExp('^( *)(?:[\\w-]+\\s*:=\\s*)?'+alias+'\\s*\\{');
      for (const [i,line] of lines.entries()) {
        const match = start.exec(line);
        if (!match) continue;
        entry.usage ??= source+file+'#L'+(i+1);
        let depth = 0;
        for (let j=i; j<Math.min(i+16,lines.length); j++) {
          const literal = lines[j].replace(/"(?:\\.|[^"\\])*"/g,'').split('//')[0];
          depth += literal.split('{').length - literal.split('}').length;
          if (depth>0) continue;
          const block = lines.slice(i,j+1).map(l=>l.slice(match[1].length)).join('\n');
          if (depth<0 || /\{\s*\}$|visible:\s*false|\[index\]/.test(block) || block.length>630) break;
          const score = Math.abs(j-i-3) + (block.includes('root.')?3:0) + (block.length>250?3:0)
            - (file.endsWith('/'+entry.name.toLowerCase()+'.slint') ? 6 : 0);
          if (!entry.sample || score < entry.sample.score) {
            entry.alias = alias;
            entry.sample = {block,score,url:source+file+'#L'+(i+1)+'-L'+(j+1)};
          }
          break;
        }
      }
    }
  }
}

export function readRelease() {
  const root = mkdtempSync(join(tmpdir(), 'chrovelleaf-docs-'));
  try {
    const archive = execFileSync('git', ['-C', '..', 'archive', revision, 'ui', 'docs', 'research/coverage.json',
      'project/schedule.json', 'project/component-index.json','examples'], {maxBuffer:64 * 1024 * 1024});
    execFileSync('tar', ['-xf', '-', '-C', root], {input:archive});
    const config = JSON.parse(readFileSync(join(root, 'project/component-index.json')));
    const exports = readPublicExports(root);
    const {status} = readDeliveryStatus(root, exports);
    const resolve = declarations(root);
    const entries = status.controls.map(({name, family, verification}) => {
      const {file, sourceName} = exports.get(name);
      const info = resolve(file, sourceName);
      assert(info, 'Unresolved import ' + name);
      return {name, family, ...info, verification};
    }).sort((a,b) => a.name.localeCompare(b.name,'en'));
    assert.equal(entries.length,137);
    assert.equal(entries.filter(e => e.kind === 'component').length,136);
    assert.equal(entries.find(e => e.kind === 'struct').name,'Collection');
    const families = Object.values(config.directory).flat().map(id => {
      const family = config.families[id];
      const {fixture, args=[]} = family.example;
      const base = 'examples/' + fixture;
      const command = ['cargo','run','--locked','--manifest-path',base + '/Cargo.toml', ...args].join(' ');
      const controls = entries.filter(item => item.family === id);
      attachExamples(root, base, controls);
      for (const path of [base + '/Cargo.toml', ...['api','verification','differences']
        .map(k => 'docs/' + family[k].split('#')[0])]) assert(existsSync(join(root,path)),path);
      return {...family, id, controls, command, exampleURL:repo + '/tree/' + revision + '/' + base};
    }).filter(f => f.controls.length);
    assert.equal(families.flatMap(f => f.controls).length, entries.length);
    return {entries, families};
  } finally {
    rmSync(root, {recursive:true, force:true});
  }
}
