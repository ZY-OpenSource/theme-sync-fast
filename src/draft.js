import { setTimeout as sleep } from 'node:timers/promises';
import { check, pool, retryRead, scheduler } from './transfer.js';
import { hash, validate } from './files.js';

const endpoint = 'https://theme-kit-access.shopifyapps.com/cli/admin/api/2026-04/graphql.json';
const filesQuery = `query ThemeFiles($id: ID!, $first: Int!, $after: String, $names: [String!], $body: Boolean!) {
  theme(id: $id) {
    role id
    files(first: $first, after: $after, filenames: $names) {
      nodes {
        filename checksumMd5
        body @include(if: $body) {
          ... on OnlineStoreThemeFileBodyBase64 { contentBase64 }
          ... on OnlineStoreThemeFileBodyUrl { url }
          ... on OnlineStoreThemeFileBodyText { content }
        }
      }
      pageInfo { endCursor hasNextPage }
    }
  }
}`;
const update = `mutation SaveTheme($id: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) {
  themeFilesUpsert(themeId: $id, files: $files) {
    job { done id }
    upsertedThemeFiles { filename }
    userErrors { message field }
  }
}`;
const poll = 'query VerifyJob($id: ID!) { job(id: $id) { done id } }';

function writeGroups(changes, capacity) {
  const groups = [], lengths = new Map();
  const max = 8 * 1024 * 1024, maxFiles = 50;
  let batch = [], size = 0;
  for (const [filename, bytes] of changes) {
    const text = /\.(liquid|json|css|js|html|svg|txt|map)$/i.test(filename);
    const body = text ? { type: 'TEXT', value: bytes.toString() } :
      { type: 'BASE64', value: bytes.toString('base64') };
    if (text && !Buffer.from(body.value).equals(bytes)) throw Error('Invalid UTF-8: ' + filename);
    const file = { filename, body };
    const length = Buffer.byteLength(JSON.stringify(file)) + 1;
    if (length > max) throw Error('File exceeds encoded batch limit: ' + filename);
    lengths.set(file, length);
    if (batch.length === maxFiles || size + length > max) {
      groups.push(batch);
      batch = [];
      size = 0;
    }
    batch.push(file);
    size += length;
  }
  if (batch.length) groups.push(batch);
  // Preserve packed batches when there is already enough work for every worker.
  if (groups.length >= capacity || groups.length === changes.size) return groups;

  // Spread large files first, using the encoded sizes including JSON escaping.
  const files = groups.flat().sort((a, b) => lengths.get(b) - lengths.get(a));
  const bins = Array.from({ length: Math.min(capacity, files.length) }, () => ({ files: [], size: 0 }));
  for (const file of files) {
    const length = lengths.get(file);
    let target;
    for (const bin of bins) {
      if (bin.files.length === maxFiles || bin.size + length > max) continue;
      if (!target || bin.size < target.size) target = bin;
    }
    if (!target) {
      target = { files: [], size: 0 };
      bins.push(target);
    }
    target.files.push(file);
    target.size += length;
  }
  return bins.map(bin => bin.files);
}

export function themeClient({ command, apply, expectedRole, store, theme, token, concurrency = 8 }) {
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(store) || typeof theme !== 'string' ||
      !/^[1-9]\d*$/.test(theme)) throw Error('Specify a myshopify.com store and numeric theme ID');
  if (!/^shptka_\S+$/.test(token)) throw Error('Set SHOPIFY_CLI_THEME_TOKEN to a Theme Access password');
  let role;
  function assertRole(target) {
    if (target?.id !== id) throw Error('Theme ID missing or mismatched');
    if (!['UNPUBLISHED', 'MAIN'].includes(target.role))
      throw Error('Only live and unpublished themes are supported');
    if (role && target.role !== role) throw Error('Theme role changed during sync. Retry after reviewing the target.');
    if (expectedRole && target.role !== expectedRole)
      throw Error('Expected ' + expectedRole + ', got ' + target.role + '. Check theme-sync-fast.json');
    role = target.role;
  }
  const slots = scheduler(concurrency);
  const id = 'gid://shopify/OnlineStoreTheme/' + theme;
  async function request(query, variables, guard) {
    return slots.run(async () => {
      guard?.();
      if (query === update && (command !== 'push' || apply !== true || !expectedRole || role !== expectedRole))
        throw Error('Cannot write to this theme');
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Shop': store, 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
      });
      if (!response.ok) check(response);
      const payload = await response.json();
      check(response, payload);
      return payload.data;
    });
  }

  async function list(names) {
    const entries = new Map(), seen = new Set();
    let after;
    do {
      const data = await retryRead(() => request(filesQuery,
        { id, first: names?.length ?? 250, names, after, body: Boolean(names) }));
      assertRole(data?.theme);
      const { nodes, pageInfo } = data.theme.files ?? {};
      if (!Array.isArray(nodes) || typeof pageInfo?.hasNextPage !== 'boolean') throw Error('Incomplete inventory');
      for (const node of nodes) {
        const name = validate(node.filename);
        if (entries.has(name) || (names && !names.includes(name))) throw Error('Unexpected file: ' + name);
        entries.set(name, node);
      }
      if (!pageInfo.hasNextPage) break;
      after = pageInfo.endCursor;
      if (!after || seen.has(after)) throw Error('Invalid inventory cursor');
      seen.add(after);
    } while (true);
    return entries;
  }

  async function decode({ filename, body, checksumMd5 }) {
    let bytes;
    if (typeof body?.content === 'string') bytes = Buffer.from(body.content);
    else if (typeof body?.contentBase64 === 'string') bytes = Buffer.from(body.contentBase64, 'base64');
    else if (body?.url && checksumMd5) {
      let url;
      try { url = new URL(body.url); } catch { throw Error('Invalid storage URL'); }
      if (url.origin !== 'https://shopify-shop-assets.storage.googleapis.com' || url.username || url.password)
        throw Error('Untrusted storage URL');
      bytes = await slots.run(async () => {
        const res = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30000) });
        if (!res.ok) {
          if (res.status === 403) throw Object.assign(Error('Expired storage URL'), { transient: true });
          check(res);
        }
        return Buffer.from(await res.arrayBuffer());
      });
    } else throw Error('Missing file content: ' + filename);
    if (checksumMd5 && hash(bytes, 'md5') !== checksumMd5) {
      // Shopify may add a JSON editor notice after computing its remote checksum.
      if (filename.endsWith('.json') && typeof body.content === 'string' && /^\s*\/\*/.test(body.content)) {
        try { JSON.parse(body.content.replace(/^\s*\/\*[\s\S]*?\*\//, '')); }
        catch { throw Error('Invalid editor JSON: ' + filename); }
      } else throw Object.assign(Error('Checksum mismatch: ' + filename), { transient: true });
    }
    return bytes;
  }

  async function download(names, inventory) {
    const output = new Map(), groups = [];
    for (let i = 0; i < names.length; i += 10) groups.push(names.slice(i, i + 10));
    await pool(groups, slots, async group => {
      const entries = await list(group);
      for (const name of group) {
        let first = true;
        const bytes = await retryRead(async () => {
          const file = first ? entries.get(name) : (await list([name])).get(name);
          first = false;
          if (inventory && (!file || file.checksumMd5 !== inventory.get(name)?.checksumMd5))
            throw Error('Changed during download: ' + name);
          return file ? decode(file) : null;
        });
        output.set(name, bytes);
      }
    });
    return output;
  }

  async function upload(changes, recheck) {
    const batches = writeGroups(changes, slots.cap);
    await pool(batches, slots, async (files, guard) => {
      const names = files.map(file => file.filename);
      let result;
      for (let attempt = 1; ; attempt++) {
        await recheck(names);
        try {
          result = (await request(update, { id, files }, guard)).themeFilesUpsert;
          break;
        } catch (e) {
          // Never replay an ambiguous write, even after a timeout.
          if (!e.limited || attempt >= 6) throw e;
        }
      }
      if (!Array.isArray(result?.userErrors) || result.userErrors.length) throw Error('Upload rejected: ' + names.join(', '));
      let job = result.job;
      for (let i = 0; job && !job.done; i++) {
        if (!job.id || i >= 30) throw Error('Unconfirmed upload job');
        await sleep(Math.min(2000, 250 * (i + 1)));
        const next = await retryRead(() => request(poll, { id: job.id }));
        if (next?.job?.id !== job.id) throw Error('Unexpected job');
        job = next.job;
      }
      const saved = new Set(result.upsertedThemeFiles?.map(file => file.filename));
      if (saved.size !== names.length || names.some(n => !saved.has(n))) throw Error('Incomplete upload result');
    });
  }
  return { inventory: () => list(), download, upload, get role() { return role; } };
}
