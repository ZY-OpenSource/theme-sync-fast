import { read } from './files.js';

const filename = 'theme-sync-fast.json';

export function workspacePolicy(root, { store, theme, command }) {
  const bytes = read(root, filename);
  if (!bytes) return { role: command === 'push' ? 'UNPUBLISHED' : undefined };
  let config;
  try {
    config = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw Error('Invalid JSON in ' + filename);
  }
  const keys = ['store', 'theme', 'role', 'pull', 'push'];
  if (!config || typeof config.store !== 'string' || typeof config.theme !== 'string' || Object.keys(config).some(key => !keys.includes(key)) ||
      !['MAIN', 'UNPUBLISHED'].includes(config.role) ||
      typeof config.pull !== 'boolean' || typeof config.push !== 'boolean')
    throw Error('Invalid theme-sync-fast.json. Require store, theme, role, pull and push');
  if (config.store !== store || config.theme !== theme)
    throw Error('Store or theme ID does not match ' + filename);
  if (command !== 'status' && !config[command])
    throw Error(command + ' disabled by ' + filename);
  return config;
}
