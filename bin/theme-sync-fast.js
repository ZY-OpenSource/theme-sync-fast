#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { workspacePolicy, protectWorkspace } from '../src/policy.js';
import { maskStore, maskTheme, maskToken, storedToken } from '../src/credentials.js';
import { sync } from '../src/sync.js';

const help = `theme-sync-fast <login|protect|status|pull|push> [--path DIR] [--store SHOP.myshopify.com --theme ID] [options]

  login             Save a Theme Access password for the configured store.
  protect           Mask an existing configuration using a saved password.
  --path DIR        Workspace (default: current directory).
  --only FILE       Exact theme path, repeatable. Omit to scan theme files.
  --concurrency N   Maximum simultaneous requests (1-8, default 8).
  --apply           Execute a push. Without it push is a preview.
  --help            Show this message.

Configure targets in theme-sync-fast.json. Run login once or set SHOPIFY_CLI_THEME_TOKEN.
Without configuration, both roles allow pulls and only drafts allow pushes.
Live uploads require role MAIN and push enabled. Changes affect the store immediately.
Pull/status use the source. Run a full pull before automatic push.
Preview each new cross-theme file before --apply. No remote deletion or publishing.`;

let token = process.env.SHOPIFY_CLI_THEME_TOKEN;
try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    store: { type: 'string' }, theme: { type: 'string' }, path: { type: 'string' },
    only: { type: 'string', multiple: true }, apply: { type: 'boolean' },
    concurrency: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help || !process.argv.slice(2).length) console.log(help);
  else {
    const [command] = positionals;
    if (positionals.length !== 1 || !['login', 'protect', 'pull', 'status', 'push'].includes(command))
      throw Error('Expected one command. See --help');
    const directory = values.path ?? process.cwd();
    const setup = command === 'login' || command === 'protect';
    const policy = workspacePolicy(directory, { store: values.store, theme: values.theme,
      command: setup ? 'status' : command });
    if (setup) {
      if (values.apply || values.only || values.theme || values.concurrency)
        throw Error('Login accepts only --path and --store');
      if (command === 'protect' && !policy.source) throw Error('Create theme-sync-fast.json first');
      if (command === 'login' && !process.stdin.isTTY) throw Error('Use an interactive terminal or set SHOPIFY_CLI_THEME_TOKEN');
      if (command === 'login') console.error('Enter the Theme Access password for ' + maskStore(policy.store));
      token = command === 'login' ? storedToken(policy.store, true) :
        (token || policy.token || storedToken(policy.store));
      if (policy.source) protectWorkspace(directory, token);
      console.log('Saved ' + maskToken(token) + '. Run status to check access.');
    } else {
      const start = performance.now();
      token ||= policy.token || storedToken(policy.store);
      const result = await sync({ command, store: policy.store, theme: policy.theme, token, directory,
        files: values.only, auto: command === 'push' && !values.only,
        apply: values.apply, concurrency: Number(values.concurrency ?? 8) });
      result.store = maskStore(result.store);
      result.theme = maskTheme(result.theme);
      if (result.sourceTheme) result.sourceTheme = maskTheme(result.sourceTheme);
      console.log(JSON.stringify({ ...result, elapsedMs: Math.round(performance.now() - start) }, null, 2));
    }
  }
} catch (error) {
  console.error(token ? error.message.replaceAll(token, '[redacted]') : error.message);
  process.exitCode = 1;
}
