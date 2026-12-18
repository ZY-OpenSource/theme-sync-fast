# theme-sync-fast

An npm CLI and Node.js library for incremental transfers to and from **unpublished Shopify themes**. It uses a Theme Access password, has no runtime dependencies and runs without Shopify CLI.

[简体中文](README.zh-CN.md) · [Theme Access setup](https://shopify.dev/docs/storefronts/themes/tools/theme-access)

## Install

Use Node.js 22 or newer.

```sh
npm install -g theme-sync-fast
theme-sync-fast --help
```

For the library use `npm install theme-sync-fast` in your application.

## Try the local build

From the extracted project, run:

```sh
npm test
npm pack --offline
npm install --offline --prefix ../demo ./theme-sync-fast-0.1.0.tgz
../demo/node_modules/.bin/theme-sync-fast --help
```

Use a separate directory for your theme. Set `SHOPIFY_CLI_THEME_TOKEN` in your environment with a password manager or a masked CI secret. The name is compatible with Shopify CLI. The CLI itself is optional. Never put the password in a command argument, theme file, issue or commit.

For a local Bash session, you can use a hidden prompt:

```bash
read -rsp 'Theme Access password: ' SHOPIFY_CLI_THEME_TOKEN
export SHOPIFY_CLI_THEME_TOKEN
echo
```

## Pull, inspect, then push

Replace the example domain and numeric theme ID. The example uses the global command and Bash arrays. For a local build, set the tool variable to the local executable path instead.

```bash
tool=theme-sync-fast
target=(--store example.myshopify.com --theme 123456789 --path ../my-draft)
"$tool" pull "${target[@]}"
"$tool" status "${target[@]}"
# Edit a file in ../my-draft, then preview the upload.
"$tool" push "${target[@]}" --only assets/base.css
# Run this only after reviewing the target and change.
"$tool" push "${target[@]}" --only assets/base.css --apply
unset SHOPIFY_CLI_THEME_TOKEN
```

| Command | Behavior |
| --- | --- |
| status | Compare remote metadata with the local workspace. No writes. |
| pull | Download new and changed files. Preserve local edits and stop on conflicting versions. |
| push | Preview named local files. Existing remote files need a matching baseline from a prior pull. |
| push --apply | Recheck, back up, upload and verify each named change. |

Use `--only` repeatedly for exact paths relative to the theme root, using forward slashes. Globs are rejected. Use `--concurrency 4` to lower the maximum. The default and maximum are 8. Pull and status start with remote inventory, so locally created files appear only when explicitly selected for push. No mode deletes or publishes theme files. The tool transfers built files and does not run a build or Theme Check.

Output is JSON on stdout. Diagnostics go to stderr. Exit code 1 signals failure. For reads, `changes` lists remote candidates and `preserved` lists known local edits. For writes, `changes` lists upload candidates. A successful preview has `preview: true`.

## Library

```js
import { sync } from 'theme-sync-fast';

const report = await sync({
  command: 'pull',
  store: 'example.myshopify.com',
  theme: '123456789',
  directory: './my-draft',
  token: process.env.SHOPIFY_CLI_THEME_TOKEN,
  concurrency: 4,
  files: ['assets/base.css']
});
console.log(report);
```

The same function accepts `status` and `push`. A push requires a nonempty `files` array and writes only with the boolean `apply: true`.

## Safety and recovery

- Use a trusted directory dedicated to one store and draft. Exclude `.theme-sync-fast/` in **your theme repository**. It contains a hash snapshot, backups and transfer journals. Keep it private. Do not commit or package it. Clear old backups manually after verification.
- Each request verifies the requested draft identity on theme reads. Full refreshes paginate inventory. Content requests fetch up to 10 paths per batch. Uploads use up to 50 files and about 8 MiB of encoded file data per batch. The tool buffers changed files in memory.
- The shared request cap halves on HTTP 429 or GraphQL throttling, down to one. Downloads retry transient failures. Signed asset URLs must use the supported Shopify storage host and never receive store credentials.
- Before writing, the tool compares remote bytes with the verified snapshot. It stops if the target is no longer a draft. Checks and writes are separate requests. Avoid concurrent edits and publishing during sync.
- Uploads can partially succeed. A timeout never triggers automatic write replay. Check the backup journal and pull into a new directory to inspect remote changes before retrying. SHA-256 readback must match before the snapshot advances. Server rewriting of JSON can cause a mismatch.
- If a process is killed, check that no other sync is running before removing the empty `.theme-sync-fast/lock` directory. If the snapshot is damaged, pull into a fresh directory and reconcile your changes.
- This independent tool uses the Theme Access gateway with API version 2026-04. Gateway behavior can change. Test on a disposable draft before relying on it. This is a community project, unaffiliated with Shopify.

## License

MIT. See [LICENSE](LICENSE).
