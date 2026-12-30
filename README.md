# theme-sync-fast

## Quick start for new users

**Run `login` once after creating your configuration. It masks the file automatically, so you can skip `protect`.**

1. **Gather your details.** Install Node.js 22 or later. Follow [section 1](#1-get-your-credentials-and-ids) to get your Shopify Theme Access password, original store domain and theme IDs.
2. **Install the tool.** Run `npm install -g theme-sync-fast@0.6.2`.
3. **Create the configuration first.** Open your theme root in the terminal. Start with an empty directory for your first pull. Create `theme-sync-fast.json` using one example from [section 3](#3-configure-a-workspace). Enter the full domain and theme IDs. Leave out the password and any masking characters.
4. **Log in.** In the same directory, run `theme-sync-fast login` and enter your Theme Access password when prompted. The tool saves and verifies the full values in local credential storage, then masks the domain, password and both theme IDs in the file.
5. **Check access and download.** Run `theme-sync-fast status` to verify access, then `theme-sync-fast pull` to download the theme. Stop here for a read-only project.
6. **Upload if enabled.** After editing files, run `theme-sync-fast push` to preview changes. Review the destination and file list before running `theme-sync-fast push --apply` to upload.

**When would I use `protect` on its own?** You might have saved the password before creating the configuration, or you might want to refresh the masking format in an older file. If this store's password is already saved locally or available through `SHOPIFY_CLI_THEME_TOKEN`, run `theme-sync-fast protect` in the configured directory without re-entering it.

## Overview

**New in 0.6.2** — Small uploads now use available workers automatically. For example, 11 small files use 8 batches by default. Use `--concurrency 4` to limit this to 4 batches.

Sync **live and unpublished Shopify themes** from the current directory. Configure downloads and uploads independently for each workspace. Available as a CLI and a Node.js library with no runtime dependencies. Shopify CLI is optional.

[简体中文](https://github.com/ZY-OpenSource/theme-sync-fast/blob/main/README.zh-CN.md) · [npm](https://www.npmjs.com/package/theme-sync-fast)

| Shopify role | pull | status | push preview | push --apply |
| --- | --- | --- | --- | --- |
| Live (MAIN) | Configurable | Yes | Configurable | Configurable |
| Draft (UNPUBLISHED) | Configurable | Yes | Configurable | Configurable |

Without a configuration file, both roles allow pulls and only drafts allow pushes. The numeric ID selects a specific theme. If the merchant publishes a different theme, get its ID and use a new directory. Check the returned `role` to see which theme you read. No automatic switch to the latest live ID.

## 1. Get your credentials and IDs

1. Install [Node.js](https://nodejs.org/) 22 or newer. Run `node -v` to check.
2. In the correct Shopify admin, install or open [Theme Access](https://apps.shopify.com/theme-access). Click **Create theme password**, enter the developer name and email, then **Create password**. Open the email link within seven days and save the password in a password manager. It is shown once. [Shopify instructions](https://shopify.dev/docs/storefronts/themes/tools/theme-access)
3. Under **Settings → Domains**, copy the store's original `*.myshopify.com` domain. Use the hostname without https, a trailing slash or a custom storefront domain.
4. Under **Online Store → Themes**, open the theme editor for the current theme or a theme in the library. In `admin.shopify.com/store/example/themes/123456789/editor`, the ID is `123456789`. Check the theme name before copying it.

## 2. Install

```sh
npm install -g theme-sync-fast@0.6.2
```

Use the same commands on macOS, Windows and Linux. In PowerShell use `theme-sync-fast.cmd` if script execution is restricted. Existing 0.4.0 or 0.5.0 workspaces can skip to section 4.

## 3. Configure a workspace

Enter your theme root. Start with an empty folder for a first pull. Create `theme-sync-fast.json`, copy one example and substitute the full domain and IDs from section 1. The examples use `123456789` for live and `987654321` for draft. Omit the password from initial configuration. Use `login` in section 4 to save the password separately.

To keep the full store and IDs private, ignore `theme-sync-fast.json` and `.theme-sync-fast/` in Git before committing. Git still tracks previously committed files.

| Field | Value |
| --- | --- |
| `theme` | The quoted numeric ID selects a specific theme. |
| `role` | The expected Shopify state. Use `MAIN` for the current live theme or `UNPUBLISHED` for a draft. |
| `enabled` | Set each direction to `true` or `false`. Disabling push also disables previews. Include all three fields even when disabled. |

**Why check the role?** Publishing a draft changes its role to `MAIN` while keeping its ID. Reading that target with `UNPUBLISHED` configured stops the operation before an accidental live upload. Check the new draft ID. Setting a role neither publishes a theme nor grants write access.

### Example 1. Download the live theme and block uploads

```json
{
  "store": "example.myshopify.com",
  "pull": { "enabled": true, "theme": "123456789", "role": "MAIN" },
  "push": { "enabled": false, "theme": "123456789", "role": "MAIN" }
}
```

### Example 2. Pull and push the same draft

```json
{
  "store": "example.myshopify.com",
  "pull": { "enabled": true, "theme": "987654321", "role": "UNPUBLISHED" },
  "push": { "enabled": true, "theme": "987654321", "role": "UNPUBLISHED" }
}
```

### Example 3. Pull from live and push to a draft

```json
{
  "store": "example.myshopify.com",
  "pull": { "enabled": true, "theme": "123456789", "role": "MAIN" },
  "push": { "enabled": true, "theme": "987654321", "role": "UNPUBLISHED" }
}
```

Example 3 keeps separate snapshots for the source and destination. See section 4 before overwriting draft changes.

### Legacy single-theme configuration with live uploads

The five-field format still works. The following example explicitly enables live uploads in `theme-sync-fast.json`.

```json
{
  "store": "example.myshopify.com",
  "theme": "123456789",
  "role": "MAIN",
  "pull": true,
  "push": true
}
```

Supply all five fields. The store, numeric ID string and Shopify role must match. For a draft use `UNPUBLISHED` and its own ID. Set `push` to false to disable previews and uploads. Set `pull` to false to disable downloads to disk. Status and the remote checks required for uploads still read Shopify. These settings govern this tool in this directory only. They do not change Shopify account permissions.

**Live uploads immediately affect the storefront.** Verify the full ID before protection and review the preview before uploading.

## 4. Log in once and use short commands

Run this from the configured directory. Paste the Theme Access password at the hidden prompt. Repeat to replace it.

```sh
theme-sync-fast login
```

**For standalone masking only**, use the following command instead if the store password is already saved locally or set in `SHOPIFY_CLI_THEME_TOKEN`. Skip this command if you just ran `login`.

```sh
theme-sync-fast protect
```

With a configuration present, both commands save the full domain, theme IDs and password outside the project. They verify the saved values before replacing `theme-sync-fast.json`. Storage uses macOS Keychain, Windows user-bound DPAPI encryption or Linux Secret Service (requires `/usr/bin/secret-tool`). Run `status` to verify access.

**Example 3 after protection. This is generated output. Use section 3 for initial setup.**

```json
{
  "profile": "0123456789abcdef0123456789abcdef",
  "store": "****.myshopify.com",
  "password": "shptka_****A1B2",
  "pull": { "enabled": true, "theme": "****6789", "role": "MAIN" },
  "push": { "enabled": true, "theme": "****4321", "role": "UNPUBLISHED" }
}
```

- `password` shows a masked hint for the **Shopify Theme Access password**. Only the `shptka_` prefix and the last four characters are visible. To set or replace the password, run `theme-sync-fast login` and enter the full password generated by the Theme Access app when prompted. Do not enter your Shopify account password or edit this field manually.
- `profile` is a random local credential identifier. The first store label is masked. Only the final four digits of each theme ID are visible. Run `theme-sync-fast protect` once to refresh a 0.6.0 configuration with the saved credentials.
- Edit `enabled` to control each direction. Leave the identifier, hints and roles intact. To change themes, move computers or recover lost credentials, recreate the full section 3 configuration and run `login`. Old credentials are not automatically revoked.
- Missing local profiles block sync. The environment token overrides the request password but cannot restore hidden targets. CI can use an unmasked local config and the environment variable.
- Masking leaves Git history and snapshots intact. Ignore the config file and `.theme-sync-fast/`. Never put a complete password in JSON or Git.

### Pull and check the source

```sh
theme-sync-fast pull
theme-sync-fast status
```

The CLI defaults to the current directory. Use `--path ./work` to select another. Optional `--store` and `--theme` must match the configured direction. Status checks the pull source. CLI reports show `****.myshopify.com` and `****6789`. Protected configs also mask identifiers. Snapshots and library results retain full values.

### Preview and upload

Stop here for read-only projects. Otherwise run a full pull once, edit local files and preview.

```sh
theme-sync-fast push
```

Automatic discovery scans the eight theme folders for changed and new common theme files including Liquid, JSON, JS, CSS, images and fonts. It skips root configuration, hidden files and source maps. Git ignore rules do not filter uploads. Review `changes`, `role` and the intended destination.

Cross-theme pushes skip unedited source files under `sourceUnchanged`. Preview each changed file before its first upload to record the destination state. Files in `targetDifferences` differ from the source snapshot. **Uploads replace entire files.** Manually merge any destination edits you need to keep. A target file changed after preview blocks its upload.

After review, run the following command. It scans again, so edits made since the preview may also be uploaded.

```sh
theme-sync-fast push --apply
```

To limit the operation to a specific file, use `--only`. For example, preview a single stylesheet.

```sh
theme-sync-fast push --only assets/base.css
```

## Measurements

In one comparison on the same machine and draft, two Shopify CLI full pulls stopped at 150 of 441 files after 189.44 s and 212.96 s with premature connection closure. The original direct reader finished in 13.68 s. These are observations from one environment. Neither CLI attempt completed, so there is no valid full-download speed ratio.

## Commands

| Command | Behavior |
| --- | --- |
| status | Compare remote metadata with the local workspace. No writes. |
| pull | Download new and changed files. Preserve local edits and stop on conflicting versions. |
| push | Preview new and modified theme files. Cross-theme previews record destination hashes locally. |
| push --apply | Recheck, back up, upload and verify each change. |

Use `--only` repeatedly for exact paths relative to the theme root, using forward slashes. Globs are rejected. Use `--concurrency 4` to lower the maximum. The default and maximum are 8. Pull and status start with remote inventory, so use push to preview new local files. The tool never switches the published theme or deletes remote files. The tool transfers built files and does not run a build or Theme Check.

Output is JSON on stdout. Diagnostics go to stderr. Exit code 1 signals failure. For reads, `changes` lists remote candidates and `preserved` lists known local edits. For writes, `changes` lists upload candidates. A successful preview has `preview: true`.

## Library

Install locally with `npm install theme-sync-fast@0.6.2`.

```js
import { sync } from 'theme-sync-fast';

const report = await sync({
  command: 'pull',
  store: 'example.myshopify.com',
  theme: '123456789',
  directory: './live',
  token: process.env.SHOPIFY_CLI_THEME_TOKEN,
  concurrency: 4,
  files: ['assets/base.css']
});
console.log(report);
```

The same function accepts `status` and `push`. A library push requires a nonempty `files` array or `auto: true` and writes only with the boolean `apply: true`.

## Safety and recovery

- Use a trusted directory dedicated to one store and one pull source. Exclude `.theme-sync-fast/` in **your theme repository**. It contains a hash snapshot, backups and transfer journals. Keep it private. Do not commit or package it. Clear old backups manually after verification.
- Each request verifies the requested theme ID and role on theme reads. Full refreshes paginate inventory. Content requests fetch up to 10 paths per batch. Uploads use up to 50 files and about 8 MiB of encoded file data per batch. The tool buffers changed files in memory.
- When packed uploads would leave workers idle, the planner distributes files by encoded size, largest first. For example, 11 small files use 8 batches by default or 4 with `--concurrency 4`. Each batch rechecks its files before writing. Reads and writes share the same concurrency limit.
- The shared request cap halves on HTTP 429 or GraphQL throttling, down to one. Downloads retry transient failures. Signed asset URLs must use the supported Shopify storage host and never receive store credentials.
- Before writing, the tool compares remote bytes with the verified snapshot. It stops if a theme read detects a role change. Checks and writes are separate requests. Avoid concurrent edits and publishing during sync.
- Uploads can partially succeed. A timeout never triggers automatic write replay. Check the backup journal and pull into a new directory to inspect remote changes before retrying. SHA-256 readback must match before the snapshot advances. Server rewriting of JSON can cause a mismatch.
- If a process is killed, check that no other sync is running before removing the empty `.theme-sync-fast/lock` directory. If the snapshot is damaged, pull into a fresh directory and reconcile your changes.
- This independent tool uses the Theme Access gateway with API version 2026-04. Gateway behavior can change. Test on a disposable draft before relying on it. This is a community project, unaffiliated with Shopify.

## License

MIT. See [LICENSE](https://github.com/ZY-OpenSource/theme-sync-fast/blob/main/LICENSE).
