import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

test('CLI uses cwd, masks identifiers and never writes on plain push', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'fast-cli-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const store = 'example.myshopify.com';
  const theme = '123456789';
  const pull = { enabled: true, theme, role: 'UNPUBLISHED' };
  const config = join(cwd, 'theme-sync-fast.json');
  writeFileSync(config, JSON.stringify({ store, pull, push: pull }));
  const mock = join(cwd, 'mock.mjs');
  writeFileSync(mock, `
    globalThis.fetch = async (_, { body, headers }) => {
      const { variables: v } = JSON.parse(body);
      if (v.files || !v.id.endsWith('/123456789') || headers['X-Shopify-Shop'] !== 'example.myshopify.com')
        throw Error('Unexpected request');
      const nodes = [{ filename: 'assets/test.js', body: { content: 'old' } }];
      return Response.json({ data: { theme: { id: v.id, role: 'UNPUBLISHED',
        files: { nodes, pageInfo: { hasNextPage: false } } } } });
    };
  `);
  const bin = fileURLToPath(new URL('../bin/theme-sync-fast.js', import.meta.url));
  function cli(...args) {
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, bin, ...args], {
      cwd, encoding: 'utf8', env: { ...process.env, SHOPIFY_CLI_THEME_TOKEN: 'shptka_fixture' }
    });
    assert.doesNotMatch(result.stdout + result.stderr, /123456789|example\.myshopify|shptka_/);
    return result;
  }
  for (const command of ['pull', 'status', 'push']) {
    if (command === 'push') writeFileSync(join(cwd, 'assets/test.js'), 'edit');
    const { status, stdout, stderr } = cli(command);
    assert.equal(status, 0, stderr);
    const report = JSON.parse(stdout);
    assert.equal(report.store, '****.myshopify.com');
    assert.equal(report.theme, '12345****');
    if (command === 'push') {
      assert.equal(report.preview, true);
      assert.deepEqual(report.changes, ['assets/test.js']);
    }
  }
  assert.equal(cli('status', '--path', cwd, '--theme', theme, '--store', store).status, 0);
  writeFileSync(config, JSON.stringify({ store, pull, push: { ...pull, enabled: false } }));
  assert.match(cli('push', '--apply').stderr, /disabled/);
});
