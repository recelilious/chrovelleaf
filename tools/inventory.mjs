import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = process.argv[2] ?? '.project-local/s2/package/exports';
const entries = new Map();
for (const file of readdirSync(root).filter(f => f.endsWith('.ts')).sort()) {
  const entry = file === 'index.ts' ? '.' : './' + file.slice(0, -3);
  const src = readFileSync(root + '/' + file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const tail = src.replace(/export\s+(type\s+)?\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]\s*;/g, (_, type, names, from) => {
    for (const part of names.split(',').map(s => s.trim()).filter(Boolean)) {
      const name = part.split(/\s+as\s+/).at(-1);
      const kind = type ? 'type' : name.endsWith('Context') ? 'context' :
        /^[a-z]/.test(name) || name === name.toUpperCase() || name === 'ToastQueue' ? 'support' : 'component-or-part';
      const key = kind + '/' + name;
      const item = entries.get(key) ?? {name, kind, modules: [], imports: []};
      if (!item.modules.includes(from)) item.modules.push(from);
      item.imports.push(entry);
      entries.set(key, item);
    }
    return '';
  });
  if (/\bexport\b/.test(tail)) throw new Error('Unclassified export in ' + file);
}
const sorted = [...entries.values()].sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
writeFileSync(process.argv[3] ?? 'research/exports.json', JSON.stringify(sorted, null, 2) + '\n');
console.log(Object.fromEntries([...new Set(sorted.map(i => i.kind))].map(k => [k, sorted.filter(i => i.kind === k).length])));
