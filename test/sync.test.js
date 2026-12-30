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
  const state = { writes: [], batches: [], peakWrites: 0, writing: 0, reads: 0, role: 'UNPUBLISHED', peak: 0, active: 0 };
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
    const target = state.destination && v.id.endsWith('/456');
    const files = target ? state.destination : remote;
    if (v.files) {
      state.writes.push(v.files.length);
      state.batches.push(v.files.map(f => f.filename));
      if (state.delayWrites) {
        state.peakWrites = Math.max(state.peakWrites, ++state.writing);
        await pause(15);
        state.writing--;
      }
      if (state.timeout) throw Error('timeout');
      if (state.throttle && state.writes.length === 1)
        return Response.json({ errors: [{ extensions: { code: 'THROTTLED' } }] });
      for (const { filename, body } of v.files)
        files.set(filename, state.corrupt ? Buffer.from('incorrect') : Buffer.from(body.value, body.type === 'TEXT' ? 'utf8' : 'base64'));
      return Response.json({ data: { themeFilesUpsert: { userErrors: [], upsertedThemeFiles: v.files,
        job: state.job ? { id: 'test', done: false } : null } } });
    }
    if (v.body) {
      assert.ok(v.names.length <= 10);
      state.reads++;
      if (state.reads === state.publishAt) state.role = state.nextRole ?? 'MAIN';
      state.peak = Math.max(state.peak, ++state.active);
      await pause(5);
      state.active--;
      if (state.race && state.reads === 3) files.set(file, Buffer.from('concurrent'));
    }
    const all = v.names ?? [...files.keys()];
    const more = !v.names && all.length > 1 && !v.after;
    const names = more ? all.slice(0, 1) : v.after ? all.slice(1) : all;
    const nodes = names.filter(n => files.has(n)).map(filename => {
      const bytes = files.get(filename);
      const body = state.url ? { url: state.url } : { contentBase64: bytes.toString('base64') };
      return { filename, checksumMd5: hash(bytes, 'md5'), body: v.body ? body : null };
    });
    return Response.json({ data: { theme: { id: v.id, role: target ? state.destinationRole : state.role,
      files: { nodes, pageInfo: { hasNextPage: more, endCursor: 'next' } } } } });
  });
  const configure = (overrides = {}) => edit(JSON.stringify({
    store: options.store, theme: options.theme, role: state.role, pull: true, push: true, ...overrides
  }), 'theme-sync-fast.json');
  return { directory, remote, state, run, push, read, edit, configure };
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
  assert.deepEqual(state.writes, [1, 1]);
});

test('block unsupported themes, path escapes, wildcards and missing targets', async t => {
  const { run, state } = setup(t);
  await assert.rejects(run('push'), /explicit/);
  for (const name of ['assets/../x.js', 'assets/*.js', 'config/.env', 'assets/a\\b.js'])
    await assert.rejects(run('pull', { files: [name] }), /Invalid/);
  await assert.rejects(run('pull', { store: 'example.org' }), /store/);
  await assert.rejects(run('pull', { concurrency: 9 }), /Concurrency/);
  state.role = 'DEVELOPMENT';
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
  await assert.rejects(push(), /Check the target theme/);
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
  const { run, remote, state, edit } = setup(t);
  for (let i = 0; i < 100; i++) remote.set('assets/' + i + '.js', Buffer.from('one'));
  assert.equal((await run('pull')).verified, 101);
  assert.equal(state.peak, 8);
  for (const name of remote.keys()) edit('two', name);
  await run('push', { files: [...remote.keys()], apply: true, concurrency: 2 });
  assert.deepEqual(state.writes.sort((a,b) => a-b), [1,50,50]);
});

for (const concurrency of [8, 4, 1]) {
  test('balance 11 uploads across ' + concurrency + ' workers', async t => {
    const { run, remote, state, edit } = setup(t);
    await run('pull');
    const names = Array.from({ length: 11 }, (_, i) => 'assets/part-' + i + '.js');
    const large = [names[3], names[6], names[10]];
    for (const name of names) edit(large.includes(name) ? '"'.repeat(1000) : 'small', name);
    state.delayWrites = true;
    const result = await run('push', { files: names, apply: true, concurrency });
    assert.equal(result.verified, names.length);
    assert.equal(state.peakWrites, concurrency);
    assert.equal(state.batches.length, concurrency);
    assert.deepEqual(state.batches.flat().sort(), [...names].sort());
    if (concurrency > 1) {
      for (const name of large) assert.deepEqual(state.batches.find(batch => batch.includes(name)), [name]);
    }
    for (const name of names) assert.ok(remote.has(name));
  });
}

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
  await assert.rejects(run('pull', { theme: '456' }), /different theme/);
  assert.deepEqual(state.writes, []);
});

test('unconfigured live workspace allows reads only', async t => {
  const { run, remote, read, edit, state } = setup(t);
  state.role = 'MAIN';
  const second = 'assets/other.js';
  remote.set(second, Buffer.from('second'));
  assert.equal((await run('pull')).verified, 2);
  assert.equal((await run('status')).role, 'MAIN');
  assert.equal((await run('pull')).unchanged, 2);
  remote.set(file, Buffer.from('updated'));
  assert.equal((await run('pull', { files: [file] })).verified, 1);
  assert.equal(read().toString(), 'updated');
  edit('mine');
  assert.deepEqual((await run('pull')).preserved, [file]);
  for (const apply of [false, true])
    await assert.rejects(run('push', { files: [file], apply }), /theme-sync-fast.json/);
  assert.deepEqual(state.writes, []);
});

test('publication between inventory and download aborts the refresh', async t => {
  const { run, state, directory } = setup(t);
  state.publishAt = 1;
  await assert.rejects(run('pull'), /role changed/);
  assert.equal(existsSync(join(directory, file)), false);
});

test('publication during last preflight prevents the mutation', async t => {
  const { run, state, edit, push } = setup(t);
  await run('pull');
  edit('changed');
  state.publishAt = 3;
  await assert.rejects(push(), /role changed/);
  assert.deepEqual(state.writes, []);
});

test('explicit live upload backs up remote bytes and verifies the result', async t => {
  const { run, remote, state, edit, configure } = setup(t);
  state.role = 'MAIN';
  configure();
  await run('pull');
  edit('live edit');
  const options = { files: [file], apply: true };
  const preview = await run('push', { files: [file] });
  assert.equal(preview.preview, true);
  assert.deepEqual(preview.changes, [file]);
  assert.deepEqual(state.writes, []);
  const result = await run('push', options);
  assert.equal(result.role, 'MAIN');
  assert.equal(result.verified, 1);
  assert.equal(readFileSync(join(result.backup, file), 'utf8'), 'original');
  assert.equal(remote.get(file).toString(), 'live edit');
  assert.equal((await run('push', options)).unchanged, 1);
  edit('another edit');
  remote.set(file, Buffer.from('concurrent'));
  await assert.rejects(run('push', options), /Remote conflict/);
  assert.deepEqual(state.writes, [1]);
});

test('workspace policy pins store, theme and role and rejects invalid settings', async t => {
  const { run, state, configure, edit, push } = setup(t);
  for (const invalid of [{ push: 'true' }, { role: 'DEVELOPMENT' }, { pull: null }, { typo: true },
    { theme: '456' }, { store: 'other.myshopify.com' }]) {
    configure(invalid);
    await assert.rejects(push(), /theme-sync-fast.json/);
  }
  edit('{', 'theme-sync-fast.json');
  await assert.rejects(run('pull'), /Invalid JSON/);
  configure({ role: 'MAIN' });
  await assert.rejects(push(), /Expected MAIN/);
  configure();
  state.role = 'MAIN';
  await assert.rejects(push(), /Expected UNPUBLISHED/);
  assert.deepEqual(state.writes, []);
});

test('pull and push switches are independent for both roles', async t => {
  const { run, state, configure, edit, push } = setup(t);
  for (const role of ['MAIN', 'UNPUBLISHED']) {
    state.role = role;
    configure({ push: false });
    await run('pull');
    edit(role);
    await assert.rejects(run('push', { files: [file] }), /push disabled/);
    await assert.rejects(push(), /push disabled/);
    configure({ pull: false });
    await assert.rejects(run('pull'), /pull disabled/);
    assert.equal((await run('status')).role, role);
    assert.equal((await push()).verified, 1);
  }
  assert.deepEqual(state.writes, [1, 1]);
});

test('live theme becoming unpublished before write aborts the upload', async t => {
  const { run, state, edit, configure } = setup(t);
  state.role = 'MAIN';
  configure();
  await run('pull');
  edit('changed');
  state.publishAt = 3;
  state.nextRole = 'UNPUBLISHED';
  await assert.rejects(run('push', { files: [file], apply: true }), /role changed/);
  assert.deepEqual(state.writes, []);
});

function split(t) {
  const f = setup(t);
  f.state.role = 'MAIN';
  f.state.destinationRole = 'UNPUBLISHED';
  f.state.destination = new Map([[file, Buffer.from('draft')]]);
  const config = {
    store: 'example.myshopify.com',
    pull: { enabled: true, theme: '123', role: 'MAIN' },
    push: { enabled: true, theme: '456', role: 'UNPUBLISHED' }
  };
  const save = () => f.edit(JSON.stringify(config), 'theme-sync-fast.json');
  save();
  const op = (command, args) => f.run(command, { store: undefined, theme: undefined, ...args });
  return { ...f, config, save, op, upload: apply => op('push', { files: [file], apply }) };
}

test('separate destinations preserve inherited differences and source snapshot', async t => {
  const { op, upload, edit, remote, state } = split(t);
  assert.equal((await op('pull')).theme, '123');
  assert.equal((await op('status')).theme, '123');
  assert.deepEqual((await upload(false)).sourceUnchanged, [file]);
  edit('modified');
  await assert.rejects(upload(true), /Preview/);
  const preview = await upload(false);
  assert.equal(preview.theme, '456');
  assert.deepEqual(preview.targetDifferences, [file]);
  assert.deepEqual(state.writes, []);
  const result = await upload(true);
  assert.equal(result.verified, 1);
  assert.equal(readFileSync(join(result.backup,file),'utf8'), 'draft');
  assert.equal(remote.get(file).toString(), 'original');
  assert.equal(state.destination.get(file).toString(), 'modified');
  assert.deepEqual((await op('pull')).preserved, [file]);
  assert.deepEqual((await upload(false)).changes, []);
});

test('target changed or published after preview blocks writes', async t => {
  const { op, upload, edit, state } = split(t);
  await op('pull');
  edit('modified');
  await upload(false);
  state.destination.set(file, Buffer.from('unrelated'));
  await assert.rejects(upload(true), /Remote conflict/);
  state.destinationRole = 'MAIN';
  await assert.rejects(upload(true), /Expected UNPUBLISHED, got MAIN/);
  assert.deepEqual(state.writes, []);
});

test('config rejects overrides, disabled push and inconsistent roles', async t => {
  const { op, upload, config, save } = split(t);
  await assert.rejects(op('pull', { theme: '456' }), /does not match/);
  await assert.rejects(upload(false), /Pull the configured source/);
  config.push.enabled = false;
  save();
  await assert.rejects(upload(false), /disabled/);
  config.push.theme = '123';
  save();
  await assert.rejects(op('pull'), /Invalid/);
});

test('cross-theme new file requires full pull and a preview', async t => {
  const { op, edit, state } = split(t);
  const name = 'assets/new.js';
  await op('pull', { files: [file] });
  edit('new', name);
  await assert.rejects(op('push', { files: [name] }), /Full source/);
  await op('pull');
  await op('push', { files: [name] });
  await op('push', { files: [name], apply: true });
  assert.equal(state.destination.get(name).toString(), 'new');
});

test('README examples resolve the documented targets in both languages', async t => {
  const { directory, edit } = setup(t);
  const { workspacePolicy } = await import('../src/policy.js');
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const path of ['README.md', 'README.zh-CN.md']) {
    const doc = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    const installs = [...doc.matchAll(/npm install (?:-g )?theme-sync-fast@([\w.-]+)/g)];
    assert.ok(installs.length > 0, path);
    for (const [, pinned] of installs) assert.equal(pinned, version, path);
    const blocks = [...doc.matchAll(/\x60{3}json\n([^\x60]+)\x60{3}/g)];
    assert.equal(blocks.length, 5);
    const generated = JSON.parse(blocks.pop()[1]);
    assert.equal(generated.password, 'shptka_****A1B2');
    assert.equal(generated.store, '****.myshopify.com');
    for (const [i, match] of blocks.entries()) {
      edit(match[1], 'theme-sync-fast.json');
      const resolve = command => workspacePolicy(directory, { command });
      assert.equal(resolve('pull').theme, i === 1 ? '987654321' : '123456789');
      if (!i) assert.throws(() => resolve('push'), /disabled/);
      else assert.equal(resolve('push').theme, i === 3 ? '123456789' : '987654321');
    }
  }
});

test('automatic push previews and verifies changes without uploading project files', async t => {
  const { run, edit, remote, state } = setup(t);
  const auto = (apply = false) => run('push', { auto: true, apply });
  await run('pull', { files: [file] });
  await assert.rejects(auto(), /full pull/);
  await run('pull');
  assert.deepEqual((await auto()).changes, []);
  edit('edited');
  edit('new', 'assets/new.css');
  edit('source', 'assets/private.js.map');
  edit('local', 'assets/.hidden.js');
  edit('private', 'test.js');
  assert.deepEqual((await auto()).changes, [file, 'assets/new.css']);
  assert.deepEqual(state.writes, []);
  assert.equal((await auto(true)).verified, 2);
  assert.equal(remote.size, 2);
  assert.deepEqual((await auto()).changes, []);
  remote.set(file, Buffer.from('external'));
  assert.deepEqual((await auto()).changes, []);
  edit('collision');
  await assert.rejects(auto(true), /Remote conflict/);
  assert.equal(remote.get(file).toString(), 'external');
});

test('automatic cross-theme push still requires preview and honors disabled uploads', async t => {
  const { op, edit, config, save, state } = split(t);
  await op('pull');
  const auto = (apply = false) => op('push', { auto: true, apply });
  assert.deepEqual((await auto()).changes, []);
  edit('local');
  await assert.rejects(auto(true), /Preview/);
  assert.deepEqual((await auto()).changes, [file]);
  config.push.enabled = false;
  save();
  await assert.rejects(auto(true), /disabled/);
  assert.deepEqual(state.writes, []);
});

test('credential helpers use native prompts with no password argument', async () => {
  const { storedToken, maskToken, maskTheme, maskStore } = await import('../src/credentials.js');
  const store = 'example.myshopify.com';
  const value = 'shptka_fixture1234';
  assert.equal(maskStore(store), '****.myshopify.com');
  assert.equal(maskTheme('123456789'), '****6789');
  assert.equal(maskToken(value), 'shptka_****1234');
  assert.throws(() => storedToken('../bad', true), /store/);
  for (const platform of ['darwin', 'linux', ...(process.platform === 'win32' ? ['win32'] : [])]) {
    const calls = [];
    const run = (...args) => { calls.push(args); return { status: 0, stdout: value }; };
    assert.equal(storedToken(store, true, run, platform), value);
    assert.equal(calls.length, 2);
    assert.equal(calls[0][2].stdio, 'inherit');
    assert.ok(!JSON.stringify(calls).includes(value));
    assert.throws(() => storedToken(store, false, () => ({ status: 1 }), platform), /login/);
  }
});

test('protect verifies the profile before replacing configuration and masks both targets', async t => {
  const { protectWorkspace, workspacePolicy } = await import('../src/policy.js');
  const { directory, edit, read } = setup(t);
  const path = 'theme-sync-fast.json';
  const config = {
    store: 'example.myshopify.com',
    pull: { theme: '123456789', role: 'MAIN', enabled: true },
    push: { theme: '987654321', role: 'UNPUBLISHED', enabled: false }
  };
  edit(JSON.stringify(config), path);
  const secret = 'shptka_exampleA1B2';
  const records = new Map();
  const access = (key, value) => value ? records.set(key, value) : records.get(key);
  assert.throws(() => protectWorkspace(directory, secret, () => null), /readback/);
  assert.deepEqual(JSON.parse(read(path)), config);
  protectWorkspace(directory, secret, access);
  const visible = JSON.parse(read(path));
  assert.equal(visible.store, '****.myshopify.com');
  assert.equal(visible.password, 'shptka_****A1B2');
  assert.equal(visible.pull.theme, '****6789');
  assert.equal(visible.push.theme, '****4321');
  assert.doesNotMatch(read(path).toString(), /example|123456789|987654321/);
  const resolve = command => workspacePolicy(directory, { command }, access);
  assert.equal(resolve('status').theme, config.pull.theme);
  assert.equal(resolve('pull').token, secret);
  assert.ok(!JSON.stringify(resolve('pull')).includes(secret));
  assert.throws(() => resolve('push'), /disabled/);
  const legacy = structuredClone(visible);
  legacy.pull.theme = '12345****';
  legacy.push.theme = '98765****';
  edit(JSON.stringify(legacy), path);
  assert.equal(resolve('pull').theme, config.pull.theme);
  assert.throws(() => resolve('push'), /disabled/);
  protectWorkspace(directory, secret, access);
  assert.deepEqual(JSON.parse(read(path)), visible);
  assert.equal(records.size, 1);
  legacy.pull.theme = '****1111';
  edit(JSON.stringify(legacy), path);
  assert.throws(() => resolve('pull'), /does not match/);
  visible.push.enabled = true;
  edit(JSON.stringify(visible), path);
  assert.equal(resolve('push').theme, config.push.theme);
  visible.push.role = 'MAIN';
  edit(JSON.stringify(visible), path);
  assert.throws(() => resolve('push'), /does not match/);
  records.clear();
  assert.throws(() => resolve('status'), /Invalid/);
});

test('native profile pipe keeps secrets out of argv and errors', async () => {
  const { vault } = await import('../src/vault.js');
  const id = 'a'.repeat(32);
  const record = { token: 'shptka_fixture' };
  const payload = Buffer.from(JSON.stringify(record)).toString('base64url');
  for (const system of ['linux','darwin', ...(process.platform === 'win32' ? ['win32'] : [])]) {
    vault(id, record, (_,args,options) => {
      assert.ok(options.input.includes(payload));
      assert.ok(!args.join(' ').includes(payload));
      return { status: 0 };
    }, system);
    assert.deepEqual(vault(id, undefined, () => ({status: 0, stdout: payload}), system), record);
    assert.throws(() => vault(id, undefined, () => ({status: 1, stdout: payload}), system), /Cannot access/);
  }
  assert.throws(() => vault('../invalid'), /Cannot access/);
});
