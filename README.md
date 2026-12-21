# theme-sync-fast

Pull **live and unpublished Shopify themes** into separate local folders. Configure downloads and uploads independently for each workspace. Available as a CLI and a Node.js library with no runtime dependencies. Shopify CLI is optional.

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

## 2. Install and pull

Run the commands one at a time in a trusted working directory. Replace the domain and IDs. The examples use `123456789` for live and `987654321` for draft. Skip the other pull if you only need one theme. Use an empty folder for the first pull. At the password prompt paste your Theme Access password. Input is hidden. Never put it in a command argument or a tracked file.

### macOS (zsh)

```zsh
npm install -g theme-sync-fast@0.4.0
theme-sync-fast --help
read -rs 'SHOPIFY_CLI_THEME_TOKEN?Theme Access password: '
echo
export SHOPIFY_CLI_THEME_TOKEN
theme-sync-fast pull --store example.myshopify.com --theme 123456789 --path ./live
theme-sync-fast pull --store example.myshopify.com --theme 987654321 --path ./draft
theme-sync-fast status --store example.myshopify.com --theme 123456789 --path ./live
```

### Windows (PowerShell)

```powershell
npm.cmd install -g theme-sync-fast@0.4.0
theme-sync-fast.cmd --help
$secret = Read-Host 'Theme Access password' -AsSecureString
$env:SHOPIFY_CLI_THEME_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
$secret.Dispose()
theme-sync-fast.cmd pull --store example.myshopify.com --theme 123456789 --path ./live
theme-sync-fast.cmd pull --store example.myshopify.com --theme 987654321 --path ./draft
theme-sync-fast.cmd status --store example.myshopify.com --theme 123456789 --path ./live
```

The password is available to processes launched from this shell. When finished, run `unset SHOPIFY_CLI_THEME_TOKEN` in zsh or `Remove-Item Env:SHOPIFY_CLI_THEME_TOKEN` in PowerShell. For unattended use, inject the variable through a secret manager.

## 3. Configure a workspace

Create `theme-sync-fast.json` in an empty folder named `work`. Copy one complete example and replace the domain and IDs. Set the password as in section 2 and keep it out of JSON. Point the CLI's `--path` or the library's `directory` at this folder.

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

From the parent of `work`, run these commands for any example. You can omit `--store` and `--theme`. If supplied, they must match the configured direction. Status always checks the pull source.

```sh
theme-sync-fast pull --path ./work
theme-sync-fast status --path ./work
```

Stop here for example 1. For examples 2 and 3, edit `work/assets/base.css` (substitute an existing file) and preview.

```sh
theme-sync-fast push --path ./work --only assets/base.css
```

Example 3 keeps separate snapshots. Preview each edited file before its first cross-theme upload to record the destination state locally. Files unchanged since the source pull are skipped under `sourceUnchanged`. New files require a full source pull first.

**Uploads replace entire files.** Paths in `targetDifferences` already differ from the pulled source. Compare them and manually merge any draft edits you want to keep. Review `changes`, confirm the draft ID in `theme` and check that `role` is `UNPUBLISHED` before applying. A destination file changed after preview blocks its upload.

```sh
theme-sync-fast push --path ./work --only assets/base.css --apply
```

### Legacy single-theme configuration with live uploads

The five-field format still works. The following example explicitly enables live uploads in `./live/theme-sync-fast.json`.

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

**Live writes immediately affect the storefront.** Pull first, edit the file, run the first command and review the role and changed paths before running the second.

```sh
theme-sync-fast push --store example.myshopify.com --theme 123456789 --path ./live --only assets/base.css
theme-sync-fast push --store example.myshopify.com --theme 123456789 --path ./live --only assets/base.css --apply
```

## 4. Pull one file or update a draft

The first command retrieves a single file. For the second, edit an existing file in the draft folder and preview the change. Replace `assets/base.css` with an actual file. Run the third command only after reviewing the preview. Use `theme-sync-fast.cmd` in PowerShell.

```sh
theme-sync-fast pull --store example.myshopify.com --theme 123456789 --path ./live --only assets/base.css
theme-sync-fast push --store example.myshopify.com --theme 987654321 --path ./draft --only assets/base.css
theme-sync-fast push --store example.myshopify.com --theme 987654321 --path ./draft --only assets/base.css --apply
```

## Measurements

In one comparison on the same machine and draft, two Shopify CLI full pulls stopped at 150 of 441 files after 189.44 s and 212.96 s with premature connection closure. The original direct reader finished in 13.68 s. These are observations from one environment. Neither CLI attempt completed, so there is no valid full-download speed ratio.

## Commands

| Command | Behavior |
| --- | --- |
| status | Compare remote metadata with the local workspace. No writes. |
| pull | Download new and changed files. Preserve local edits and stop on conflicting versions. |
| push | Preview named local files. Cross-theme previews record destination hashes locally. |
| push --apply | Recheck, back up, upload and verify each named change. |

Use `--only` repeatedly for exact paths relative to the theme root, using forward slashes. Globs are rejected. Use `--concurrency 4` to lower the maximum. The default and maximum are 8. Pull and status start with remote inventory, so locally created files appear only when explicitly selected for push. The tool never switches the published theme or deletes remote files. The tool transfers built files and does not run a build or Theme Check.

Output is JSON on stdout. Diagnostics go to stderr. Exit code 1 signals failure. For reads, `changes` lists remote candidates and `preserved` lists known local edits. For writes, `changes` lists upload candidates. A successful preview has `preview: true`.

## Library

Install locally with `npm install theme-sync-fast@0.4.0`.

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

The same function accepts `status` and `push`. A push requires a nonempty `files` array and writes only with the boolean `apply: true`.

## Safety and recovery

- Use a trusted directory dedicated to one store and one pull source. Exclude `.theme-sync-fast/` in **your theme repository**. It contains a hash snapshot, backups and transfer journals. Keep it private. Do not commit or package it. Clear old backups manually after verification.
- Each request verifies the requested theme ID and role on theme reads. Full refreshes paginate inventory. Content requests fetch up to 10 paths per batch. Uploads use up to 50 files and about 8 MiB of encoded file data per batch. The tool buffers changed files in memory.
- The shared request cap halves on HTTP 429 or GraphQL throttling, down to one. Downloads retry transient failures. Signed asset URLs must use the supported Shopify storage host and never receive store credentials.
- Before writing, the tool compares remote bytes with the verified snapshot. It stops if a theme read detects a role change. Checks and writes are separate requests. Avoid concurrent edits and publishing during sync.
- Uploads can partially succeed. A timeout never triggers automatic write replay. Check the backup journal and pull into a new directory to inspect remote changes before retrying. SHA-256 readback must match before the snapshot advances. Server rewriting of JSON can cause a mismatch.
- If a process is killed, check that no other sync is running before removing the empty `.theme-sync-fast/lock` directory. If the snapshot is damaged, pull into a fresh directory and reconcile your changes.
- This independent tool uses the Theme Access gateway with API version 2026-04. Gateway behavior can change. Test on a disposable draft before relying on it. This is a community project, unaffiliated with Shopify.

## License

MIT. See [LICENSE](https://github.com/ZY-OpenSource/theme-sync-fast/blob/main/LICENSE).
