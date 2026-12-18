import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { sync } from '../src/sync.js';
import { hash } from '../src/files.js';
import { scheduler } from '../src/transfer.js';

const file = 'assets/app.js';
function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'sync-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const remote = new Map([[file, Buffer.from('original')]]);
  const state = { writes: [], reads: 0, role: 'UNPUBLISHED', peak: 0, active: 0 };
  const options = { store: 'example.myshopify.com', theme: '123', token: 'shptka_fixture', directory };
  const run = (command, args) => sync({ ...options, command, ...args });
  const push = (files = [file]) => run('push', { apply: true, files });
  const edit = (value, name = file) => writeFileSync(join(directory, name), value);
  const read = (name = file) => readFileSync(join(directory, name));
  t.mock.method(globalThis, 'fetch', async (address, opts) => {
    if (address instanceof URL) {
      assert.equal(opts.headers, undefined);
      assert.equal(opts.credentials, 'omit');
      assert.equal(opts.redirect, 'error');
      return new Response(remote.get(file));
    }
    assert.equal(new URL(address).hostname, 'theme-kit-access.shopifyapps.com');
    assert.equal(opts.headers['X-Shopify-Shop'], options.store);
    const { variables: v, query } = JSON.parse(opts.body);
    if (query.startsWith('query VerifyJob')) return Response.json({ data: { job: { id: v.id, done: true } } });
    assert.ok(['123','456'].some(id => v.id === 'gid://shopify/OnlineStoreTheme/' + id));
    if (v.files) {
      state.writes.push(v.files.length);
      if (state.timeout) throw Error('timeout');
      if (state.throttle && state.writes.length === 1)
        return Response.json({ errors: [{ extensions: { code: 'THROTTLED' } }] });
      for (const { filename, body } of v.files)
        remote.set(filename, state.corrupt ? Buffer.from('incorrect') : Buffer.from(body.value, body.type === 'TEXT' ? 'utf8' : 'base64'));
      return Response.json({ data: { themeFilesUpsert: { userErrors: [], upsertedThemeFiles: v.files,
        job: state.job ? { id: 'test', done: false } : null } } });
    }
    if (v.body) {
      assert.ok(v.names.length <= 10);
      state.reads++;
      state.peak = Math.max(state.peak, ++state.active);
      await pause(5);
      state.active--;
      if (state.race && state.reads === 3) remote.set(file, Buffer.from('concurrent'));
    }
    const all = v.names ?? [...remote.keys()];
    const more = !v.names && all.length > 1 && !v.after;
    const names = more ? all.slice(0, 1) : v.after ? all.slice(1) : all;
    const nodes = names.filter(n => remote.has(n)).map(filename => {
      const bytes = remote.get(filename);
      const body = state.url ? { url: state.url } : { contentBase64: bytes.toString('base64') };
      return { filename, checksumMd5: hash(bytes, 'md5'), body: v.body ? body : null };
    });
    return Response.json({ data: { theme: { id: v.id, role: state.role,
      files: { nodes, pageInfo: { hasNextPage: more, endCursor: 'next' } } } } });
  });
  return { directory, remote, state, run, push, read, edit };
}

test('cold, warm, selective and conflicting refreshes', async t => {
  const { run, state, read, edit, remote } = setup(t);
  await run('pull');
  edit('mine');
  assert.deepEqual((await run('pull')).preserved, [file]);
  assert.equal(state.reads, 1);
  remote.set(file, Buffer.from('theirs'));
  await assert.rejects(run('pull'), /Local conflict/);
  assert.equal(read().toString(), 'mine');
  edit('original');
  const result = await run('pull', { files: [file] });
  assert.equal(readFileSync(join(result.backup, file), 'utf8'), 'original');
  assert.equal(read().toString(), 'theirs');
});

test('preview, explicit push, binary create, async job and exact readback', async t => {
  const { run, push, remote, edit, state } = setup(t);
  await run('pull');
  edit('new');
  assert.equal((await run('push', { files: [file] })).preview, true);
  assert.deepEqual(state.writes, []);
  const image = 'assets/image.png';
  const bytes = Buffer.from([0, 255, 7]);
  edit(bytes, image);
  state.job = true;
  const result = await push([file, image]);
  assert.equal(result.verified, 2);
  assert.deepEqual(remote.get(image), bytes);
  assert.equal(readFileSync(join(result.backup, file), 'utf8'), 'original');
  assert.equal((await push()).unchanged, 1);
  assert.deepEqual(state.writes, [2]);
});

test('block live themes, path escapes, wildcards and missing targets', async t => {
  const { run, state } = setup(t);
  await assert.rejects(run('push'), /explicit/);
  for (const name of ['assets/../x.js', 'assets/*.js', 'config/.env', 'assets/a\\b.js'])
    await assert.rejects(run('pull', { files: [name] }), /Invalid/);
  await assert.rejects(run('pull', { store: 'example.org' }), /store/);
  await assert.rejects(run('pull', { concurrency: 9 }), /Concurrency/);
  state.role = 'MAIN';
  await assert.rejects(run('pull'), /unpublished/);
  assert.deepEqual(state.writes, []);
});

test('no following symlinks', { skip: process.platform === 'win32' }, async t => {
  const { directory, run } = setup(t);
  symlinkSync(tmpdir(), join(directory, 'assets'));
  await assert.rejects(run('pull'), /Unsafe/);
});

test('missing or changed baseline blocks a write', async t => {
  const { run, edit, push, state, directory } = setup(t);
  await run('pull');
  edit('new');
  state.race = true;
  await assert.rejects(push(), /Remote conflict/);
  rmSync(join(directory, '.theme-sync-fast/snapshot.json'));
  await assert.rejects(push(), /No verified snapshot/);
  assert.deepEqual(state.writes, []);
});

for (const mode of ['timeout', 'corrupt']) test(mode + ' preserves baseline without replay', async t => {
  const { run, edit, read, push, state } = setup(t);
  await run('pull');
  const snapshot = '.theme-sync-fast/snapshot.json';
  const initial = read(snapshot);
  edit('edited');
  state[mode] = true;
  await assert.rejects(push(), /Check the draft/);
  assert.deepEqual(read(snapshot), initial);
  assert.deepEqual(state.writes, [1]);
});

test('safe storage downloads only', async t => {
  const { run, state, directory } = setup(t);
  state.url = 'https://example.org/asset';
  await assert.rejects(run('pull'), /Untrusted/);
  assert.ok(!existsSync(join(directory, file)));
  state.url = 'https://shopify-shop-assets.storage.googleapis.com/asset';
  await run('pull');
});

test('pagination, concurrency limit and upload batches', async t => {
  const { run, remote, state, edit, push } = setup(t);
  for (let i = 0; i < 100; i++) remote.set('assets/' + i + '.js', Buffer.from('one'));
  assert.equal((await run('pull')).verified, 101);
  assert.equal(state.peak, 8);
  for (const name of remote.keys()) edit('two', name);
  await push([...remote.keys()]);
  assert.deepEqual(state.writes.sort((a,b) => a-b), [1,50,50]);
});

test('explicit throttle permits a rechecked retry', async t => {
  const { run, edit, state, push } = setup(t);
  await run('pull');
  state.throttle = true;
  edit('new');
  await push();
  assert.deepEqual(state.writes, [1,1]);
  assert.equal(state.reads, 5);
  const limiter = scheduler(8);
  await assert.rejects(limiter.run(() => { throw Object.assign(Error('429'), { limited: true }); }));
  assert.equal(limiter.cap, 4);
});

test('empty inventories never erase local files', async t => {
  const { run, remote, read } = setup(t);
  await run('pull');
  remote.clear();
  await assert.rejects(run('pull'), /Empty remote/);
  assert.equal(read().toString(), 'original');
});

test('prevent changing stores within a workspace', async t => {
  const { run, state } = setup(t);
  await run('pull');
  await assert.rejects(run('pull', { theme: '456' }), /different draft/);
  assert.deepEqual(state.writes, []);
});
