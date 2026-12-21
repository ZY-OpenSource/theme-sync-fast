import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readdirSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const hash = (bytes, algorithm = 'sha256') =>
  bytes == null ? null : createHash(algorithm).update(bytes).digest('hex');

export function validate(name) {
  const parts = name.split('/');
  if (parts.length < 2 || !/^(assets|blocks|config|layout|locales|sections|snippets|templates)$/.test(parts[0]) ||
      parts.some(s => !/^[a-z0-9_-][a-z0-9_. -]*$/i.test(s) || /[. ]$/.test(s) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])([.]|$)/i.test(s)) || !parts.at(-1).includes('.')) {
    throw Error('Invalid theme file path: ' + name);
  }
  return name;
}

// Also reject dangling links and non-regular files inside the workspace.
export function checked(root, relative) {
  let target = root;
  for (const segment of relative.split('/')) {
    target = join(target, segment);
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (stat && !stat.isFile() && !stat.isDirectory()) throw Error('Unsafe filesystem entry: ' + relative);
  }
  return target;
}

export function read(root, name) {
  const target = checked(root, name);
  try { return readFileSync(target); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export function write(root, name, bytes) {
  const target = checked(root, name);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const temp = target + '.' + randomUUID();
  writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
  renameSync(temp, target);
}

// Discover only deployable content inside theme directories. Reject links.
export function themeFiles(root) {
  const result = [];
  function visit(folder) {
    const dir = checked(root, folder);
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const name = folder + '/' + entry.name;
      if (entry.isDirectory()) visit(name);
      else if (!entry.isFile()) throw Error('Unsafe filesystem entry: ' + name);
      else if (/\.(liquid|json|css|js|mjs|html|svg|txt|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|glb|usdz)$/i.test(name))
        result.push(validate(name));
    }
  }
  for (const folder of ['assets', 'blocks', 'config', 'layout', 'locales', 'sections', 'snippets', 'templates']) visit(folder);
  return result.sort();
}
