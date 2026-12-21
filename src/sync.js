import { mkdirSync, mkdtempSync, realpathSync, rmdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { workspacePolicy } from './policy.js';
import { themeClient } from './draft.js';
import { checked, hash, read, themeFiles, validate, write } from './files.js';

function unique(names) {
  const seen = new Set();
  for (const name of names) {
    const key = validate(name).toLowerCase();
    if (seen.has(key)) throw Error('Duplicate or case collision: ' + name);
    seen.add(key);
  }
}

// Snapshot records describe only the last bytes verified on both sides.
// Never infer permission to overwrite an unknown version from a new inventory.
export async function sync(options) {
  const { command, directory, files = [], apply = false } = options;
  if (!['status', 'pull', 'push'].includes(command) || !directory || !Array.isArray(files))
    throw Error('Specify status, pull or push and a workspace path');
  const auto = command === 'push' && options.auto === true && !files.length;
  if (command === 'push' && !auto && !files.length) throw Error('Push requires explicit file paths');
  if (apply && (command !== 'push' || apply !== true)) throw Error('Only push accepts --apply');
  unique(files);
  if (command === 'pull') mkdirSync(resolve(directory), { recursive: true });
  const root = realpathSync(directory);
  const policy = workspacePolicy(root, options);
  const { store, theme, source } = policy;
  const crossPush = command === 'push' && source && source !== theme;
  const api = themeClient({ ...options, token: options.token ?? policy.token, store, theme, command, apply, expectedRole: policy.role });
  const inventory = await api.inventory();
  if (!inventory.size) throw Error('Empty remote inventory');
  const names = auto ? themeFiles(root) : files.length ? [...files] : [...inventory.keys()];
  unique(new Set([...inventory.keys(), ...names]));
  const changes = new Map(), expected = new Map(), hashes = new Map();
  const report = { command, store, theme, role: api.role, checked: names.length, unchanged: 0, preserved: [], changes: [], verified: 0 };
  const state = checked(root, '.theme-sync-fast');
  // A cross-theme preview records the initial destination hashes locally.
  const writing = command === 'pull' || apply || crossPush;
  const lock = join(state, 'lock');
  if (writing) {
    mkdirSync(state, { recursive: true, mode: 0o700 });
    mkdirSync(lock);
  }
  try {
    const index = crossPush ? 'push-' + source + '-' + theme + '-' + api.role + '.json' : 'snapshot.json';
    let pulled;
    if (crossPush) {
      pulled = JSON.parse(read(state, 'snapshot.json') ?? 'null');
      if (!pulled || pulled.store !== store || pulled.theme !== source || !pulled.records)
        throw Error('Pull the configured source theme first');
      report.sourceTheme = source;
      report.sourceUnchanged = [];
      report.targetDifferences = [];
    }
    const baseline = JSON.parse(read(state, index) ?? 'null') ?? { store, theme, records: {} };
    if (baseline.store !== store || baseline.theme !== theme) throw Error('Workspace belongs to a different theme');
    if (auto && !(pulled ?? baseline).full) throw Error('Run a full pull before automatic push or specify --only');
    const records = baseline.records;
    const commit = () => write(state, index, JSON.stringify(baseline, null, 2));
    const backup = () => report.backup ??= mkdtempSync(join(state, 'backup-'));
    for (const name of names) {
      const bytes = read(root, name);
      const local = hash(bytes);
      hashes.set(name, local);
      const remote = inventory.get(name);
      const old = records[name];
      if (crossPush) {
        if (!bytes) throw Error('Local file missing: ' + name);
        const origin = pulled.records[name];
        if (!origin && !pulled.full) throw Error('Full source pull required for new file: ' + name);
        if (origin && !/^[a-f0-9]{64}$/.test(origin.sha)) throw Error('Invalid source snapshot: ' + name);
        // Never promote an inherited difference just because the targets differ.
        if (local === origin?.sha) {
          report.sourceUnchanged.push(name);
          report.unchanged++;
          continue;
        }
        if (!old) {
          if (apply) throw Error('Preview this cross-theme push before --apply: ' + name);
          // Record both present and absent files. Verify again before any write.
          expected.set(name, undefined);
        } else {
          expected.set(name, old.sha);
        }
        changes.set(name, bytes);
        report.changes.push(name);
        continue;
      }
      if (auto && old && local === old.sha) {
        report.unchanged++;
        continue;
      }
      const known = Boolean(remote?.checksumMd5 && remote.checksumMd5 === old?.md5);
      if (remote && bytes && ((known && old.sha === local) || hash(bytes, 'md5') === remote.checksumMd5)) {
        report.unchanged++;
        records[name] = { md5: remote.checksumMd5, sha: local };
        continue;
      }
      if (command === 'push') {
        if (!bytes) throw Error('Local file missing: ' + name);
        if (remote && !old) throw Error('No verified snapshot. Pull into a clean workspace first: ' + name);
        if (!remote && old) throw Error('Remote file removed: ' + name);
        changes.set(name, bytes);
        expected.set(name, old?.sha ?? null);
      } else {
        if (!remote) throw Error('Remote file missing: ' + name);
        if (known) { report.preserved.push(name); continue; }
      }
      report.changes.push(name);
    }
    if (command === 'status') return report;
    if (command === 'pull') {
      const incoming = await api.download(report.changes, inventory);
      for (const [name, bytes] of incoming) {
        const local = hashes.get(name);
        if (local !== hash(bytes) && local !== (records[name]?.sha ?? null))
          throw Error('Local conflict. No files replaced: ' + name);
      }
      for (const [name, bytes] of incoming) {
        const previous = read(root, name);
        if (hash(previous) !== hashes.get(name)) throw Error('Changed locally during pull: ' + name);
        if (hash(previous) !== hash(bytes)) {
          if (previous) write(backup(), name, previous);
          write(root, name, bytes);
        }
        records[name] = { md5: inventory.get(name).checksumMd5, sha: hash(bytes) };
        report.verified++;
      }
      if (!files.length) baseline.full = true;
      commit();
      return report;
    }

    report.preview = !apply;
    async function verifyBefore(batch, save, initial = false) {
      const current = await api.download(batch);
      for (const [name, bytes] of current) {
        const currentHash = hash(bytes);
        if (crossPush && expected.get(name) === undefined && !apply) {
          records[name] = { sha: currentHash };
          expected.set(name, currentHash);
        }
        if (currentHash !== expected.get(name)) throw Error('Remote conflict: ' + name);
        if (hash(read(root, name)) !== hashes.get(name)) throw Error('Local change: ' + name);
        if (crossPush && initial) {
          if (currentHash === hashes.get(name)) {
            changes.delete(name);
            report.unchanged++;
            continue;
          }
          if (currentHash !== (pulled.records[name]?.sha ?? null)) report.targetDifferences.push(name);
        }
        if (save && bytes) write(backup(), name, bytes);
      }
    }
    await verifyBefore(report.changes, apply, true);
    if (crossPush) {
      report.changes = [...changes.keys()];
      if (!apply) commit();
    }
    if (!apply || !changes.size) return report;
    const log = backup();
    const journal = status => write(log, 'transfer.json', JSON.stringify({ store, theme, status, files: report.changes }));
    journal('unconfirmed');
    try {
      await api.upload(changes, batch => verifyBefore(batch, false));
      const after = await api.download(report.changes);
      for (const [name, bytes] of after) {
        if (hash(bytes) !== hashes.get(name)) throw Error('SHA-256 readback mismatch: ' + name);
        records[name] = { md5: hash(bytes, 'md5'), sha: hash(bytes) };
        report.verified++;
      }
      commit();
      journal('verified');
    } catch (e) {
      throw Error(e.message + '. Check the target theme before retrying. Backup: ' + log);
    }
    return report;
  } finally {
    if (writing) rmdirSync(lock);
  }
}

export { protectWorkspace, workspaceConfig, workspaceToken } from './policy.js';
