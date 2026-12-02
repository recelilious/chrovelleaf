const tokenPattern = /"""(?:\\[\s\S]|[^"\\]|"{1,2}(?!"))*"{3,5}|'''[\s\S]*?'{3,5}|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|#[^\r\n]*|\r?\n|[\w-]+|[^\s]/g;
const dependencyTables = new Set(['dependencies', 'build-dependencies', 'dev-dependencies',
  'build_dependencies', 'dev_dependencies']);
const escapes = {b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\'};

function stringValue(token) {
  if (!/^["']/.test(token)) return token;
  const multiline = token.startsWith(token[0].repeat(3));
  const quotes = multiline ? 3 : 1;
  let value = token.slice(quotes, -quotes);
  if (multiline) value = value.replace(/^\r?\n/, '');
  if (token.startsWith("'")) return value;
  return value.replace(/\\(?:[ \t]*\r?\n\s*|[uUx][0-9a-fA-F]+|.)/g, escape => {
    if (escape.includes('\n')) return '';
    const width = {u: 4, U: 8, x: 2}[escape[1]];
    if (width) return String.fromCodePoint(parseInt(escape.slice(2, width + 2), 16)) + escape.slice(width + 2);
    return escapes[escape[1]];
  });
}

function dependencyName(keys) {
  const scope = keys[0] === 'target' ? keys.slice(2) : keys[0] === 'workspace' ? keys.slice(1) : keys;
  return scope.length === 3 && scope[2] === 'path' && dependencyTables.has(scope[0]) ? scope[1] : null;
}

// Cargo validates the manifest and determines the dependency identities. This locates only
// their path values so the staged manifest keeps its original constraints, features and comments.
export function relocateManifest(source, names, pointsToCheckout, destination) {
  const tokens = [...source.matchAll(tokenPattern)].filter(token => !token[0].startsWith('#'));
  const edits = [];
  let index = 0;
  let table = [];
  const peek = () => tokens[index]?.[0];
  function take(value) {
    if (peek() !== value) return false;
    index++;
    return true;
  }
  function readKey() {
    const key = [stringValue(tokens[index++][0])];
    while (take('.')) key.push(stringValue(tokens[index++][0]));
    return key;
  }
  function skipArray() {
    let depth = 1;
    while (depth && index < tokens.length) {
      if (take('[')) depth++;
      else if (take(']')) depth--;
      else index++;
    }
  }
  function assignment(prefix) {
    const key = [...prefix, ...readKey()];
    if (!take('=')) throw new Error('Expected a key/value assignment in the Cargo manifest.');
    if (take('{')) {
      while (!take('}')) {
        if (!take(',') && !take('\n') && !take('\r\n')) assignment(key);
      }
    } else if (take('[')) {
      skipArray();
    } else {
      const token = tokens[index++];
      if (names.has(dependencyName(key)) && /^["']/.test(token[0]) && pointsToCheckout(stringValue(token[0]))) {
        edits.push(token);
      }
      while (index < tokens.length && ![',', '}', '\n', '\r\n'].includes(peek())) index++;
    }
  }
  while (index < tokens.length) {
    if (take('\n') || take('\r\n')) continue;
    if (take('[')) {
      const array = take('[');
      table = readKey();
      take(']');
      if (array) take(']');
    } else {
      assignment(table);
    }
  }
  // String offsets refer to the original source, so apply the replacements from the end.
  return edits.reverse().reduce((result, token) =>
    result.slice(0, token.index) + JSON.stringify(destination) + result.slice(token.index + token[0].length), source);
}
