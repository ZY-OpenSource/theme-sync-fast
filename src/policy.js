import { read } from './files.js';

const filename = 'theme-sync-fast.json';
const invalid = () => { throw Error('Invalid theme-sync-fast.json. Check store, theme, role, pull and push'); };
const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
const validTarget = obj => typeof obj.theme === 'string' && /^[1-9]\d*$/.test(obj.theme) &&
  ['MAIN', 'UNPUBLISHED'].includes(obj.role);

export function workspacePolicy(root, { store, theme, command }) {
  const bytes = read(root, filename);
  if (!bytes) return { store, theme, role: command === 'push' ? 'UNPUBLISHED' : undefined };
  let config;
  try {
    config = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw Error('Invalid JSON in ' + filename);
  }
  if (!config || typeof config.store !== 'string') invalid();
  let pull, push;
  if (exact(config, ['store', 'theme', 'role', 'pull', 'push'])) {
    if (!validTarget(config) || typeof config.pull !== 'boolean' || typeof config.push !== 'boolean') invalid();
    pull = { ...config, enabled: config.pull };
    push = { ...config, enabled: config.push };
  } else {
    if (!exact(config, ['store', 'pull', 'push'])) invalid();
    ({ pull, push } = config);
    for (const target of [pull, push]) {
      if (!exact(target, ['enabled', 'theme', 'role']) || typeof target.enabled !== 'boolean' || !validTarget(target)) invalid();
    }
    if (pull.theme === push.theme && pull.role !== push.role) invalid();
  }
  const target = command === 'push' ? push : pull;
  if ((store !== undefined && config.store !== store) || (theme !== undefined && target.theme !== theme))
    throw Error('Store or theme ID does not match ' + filename);
  if (command !== 'status' && !target.enabled) throw Error(command + ' disabled by ' + filename);
  return { store: config.store, theme: target.theme, role: target.role, source: pull.theme };
}
