import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { vault } from './vault.js';
import { maskStore, maskToken, maskTheme } from './credentials.js';
import { read, write } from './files.js';

const filename = 'theme-sync-fast.json';
const invalid = () => { throw Error('Invalid theme-sync-fast.json. Check store, theme, role, pull and push'); };
const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
const validTarget = obj => obj && typeof obj.theme === 'string' && /^[1-9]\d*$/.test(obj.theme) &&
  ['MAIN', 'UNPUBLISHED'].includes(obj.role);

function load(root, access = vault) {
  const bytes = read(root, filename);
  if (!bytes) return {};
  let config;
  try {
    config = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw Error('Invalid JSON in ' + filename);
  }
  if (!config || typeof config.store !== 'string') invalid();
  if (Object.hasOwn(config, 'profile')) {
    if (!exact(config, ['profile', 'password', 'store', 'pull', 'push'])) invalid();
    const saved = access(config.profile);
    if (!saved || !validSecret(saved.token) || !validStore(saved.store)) invalid();
    const resolved = { store: saved.store };
    for (const direction of ['pull', 'push']) {
      const target = config[direction];
      if (!validTarget(saved[direction]) || typeof target?.enabled !== 'boolean') invalid();
      resolved[direction] = { ...saved[direction], enabled: target.enabled };
    }
    // Accept complete 0.6.0 profiles until the user refreshes their hints.
    const legacyMask = id => id.slice(0, -4) + '****';
    if (!isDeepStrictEqual(config, masked(config.profile, resolved, saved.token)) &&
        !isDeepStrictEqual(config, masked(config.profile, resolved, saved.token, legacyMask)))
      throw Error('Masked configuration does not match the saved profile');
    return { config: resolved, token: saved.token, profile: config.profile };
  }
  let pull, push;
  if (exact(config, ['store', 'theme', 'role', 'pull', 'push'])) {
    if (!validTarget(config) || typeof config.pull !== 'boolean' || typeof config.push !== 'boolean') invalid();
    const { theme, role } = config;
    pull = { enabled: config.pull, theme, role };
    push = { enabled: config.push, theme, role };
  } else {
    if (!exact(config, ['store', 'pull', 'push'])) invalid();
    ({ pull, push } = config);
    for (const target of [pull, push]) {
      if (!exact(target, ['enabled', 'theme', 'role']) || typeof target.enabled !== 'boolean' || !validTarget(target)) invalid();
    }
    if (pull.theme === push.theme && pull.role !== push.role) invalid();
  }
  return { config: { store: config.store, pull, push } };
}

const validSecret = value => typeof value === 'string' && /^shptka_\S+$/.test(value);
const validStore = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(value);
function masked(profile, config, token, format = maskTheme) {
  const hide = target => ({ ...target, theme: format(target.theme) });
  return { profile, store: maskStore(config.store), password: maskToken(token),
    pull: hide(config.pull), push: hide(config.push) };
}

export function protectWorkspace(root, token, access = vault) {
  const { config, token: current, profile } = load(root, access);
  if (!config || !validStore(config.store) || !validSecret(token)) invalid();
  let id = profile;
  if (!id || current !== token) {
    id = randomUUID().replaceAll('-', '');
    const record = { ...config, token };
    access(id, record);
    if (!isDeepStrictEqual(access(id), record)) throw Error('Profile readback failed. Configuration unchanged');
  }
  write(root, filename, JSON.stringify(masked(id, config, token), null, 2) + '\n');
}

export function workspaceConfig(root) {
  return load(root).config;
}

export function workspaceToken(root) {
  return load(root).token;
}

export function workspacePolicy(root, { store, theme, command }, access = vault) {
  const { config, token } = load(root, access);
  if (!config) return { store, theme, role: command === 'push' ? 'UNPUBLISHED' : undefined };
  const { pull, push } = config;
  const target = command === 'push' ? push : pull;
  if ((store !== undefined && config.store !== store) || (theme !== undefined && target.theme !== theme))
    throw Error('Store or theme ID does not match ' + filename);
  if (command !== 'status' && !target.enabled) throw Error(command + ' disabled by ' + filename);
  const policy = { store: config.store, theme: target.theme, role: target.role, source: pull.theme };
  if (token) Object.defineProperty(policy, 'token', { value: token });
  return policy;
}
