#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { sync } from '../src/sync.js';

const help = `theme-sync-fast <status|pull|push> --path DIR [--store SHOP.myshopify.com --theme ID] [options]

  --only FILE       Exact theme path, repeatable. Required for push.
  --concurrency N   Maximum simultaneous requests (1–8, default 8).
  --apply           Execute a push. Without it push is a preview.
  --help            Show this message.

Configure store, theme, role, pull and push in DIR/theme-sync-fast.json.
Without it, both roles allow pulls and only drafts allow pushes.
Live uploads require role MAIN and push enabled. Changes affect the store immediately.
Pull/status use the source. Preview each new cross-theme file before --apply.
Supply SHOPIFY_CLI_THEME_TOKEN through
the environment. Pull before editing. No remote deletion or publishing.`;

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    store: { type: 'string' }, theme: { type: 'string' }, path: { type: 'string' },
    only: { type: 'string', multiple: true }, apply: { type: 'boolean' },
    concurrency: { type: 'string' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help || !process.argv.slice(2).length) console.log(help);
  else {
    if (positionals.length !== 1) throw Error('Expected one command. See --help');
    const start = performance.now();
    const result = await sync({ command: positionals[0], store: values.store, theme: values.theme,
      token: process.env.SHOPIFY_CLI_THEME_TOKEN, directory: values.path, files: values.only,
      apply: values.apply, concurrency: Number(values.concurrency ?? 8) });
    console.log(JSON.stringify({ ...result, elapsedMs: Math.round(performance.now() - start) }, null, 2));
  }
} catch (error) {
  const token = process.env.SHOPIFY_CLI_THEME_TOKEN;
  console.error(token ? error.message.replaceAll(token, '[redacted]') : error.message);
  process.exitCode = 1;
}
