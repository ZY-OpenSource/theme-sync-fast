import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const service = 'theme-sync-fast';

export function maskToken(token) {
  return 'shptka_****' + (token.length > 11 ? token.slice(-4) : '');
}

export function maskStore(store) {
  return store?.replace(/^[^.]+/, '****');
}

export function maskTheme(id) {
  return id.slice(0, -4) + '****';
}

// Native prompts keep secrets out of argv, shell history and workspace files.
export function storedToken(store, save = false, run = spawnSync, platform = process.platform) {
  if (typeof store !== 'string' || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(store))
    throw Error('Configure store in theme-sync-fast.json or supply --store');
  let executable, put, get;
  if (platform === 'darwin') {
    executable = '/usr/bin/security';
    const key = ['-a', store, '-s', service];
    put = ['add-generic-password', ...key, '-U', '-w'];
    get = ['find-generic-password', ...key, '-w'];
  } else if (platform === 'linux') {
    executable = '/usr/bin/secret-tool';
    const key = ['service', service, 'store', store];
    put = ['store', '--label=theme-sync-fast ' + store, ...key];
    get = ['lookup', ...key];
  } else if (platform === 'win32') {
    executable = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const args = ['-NoProfile', '-Command'];
    const init = "$ErrorActionPreference='Stop'; $dir=Join-Path $env:LOCALAPPDATA 'theme-sync-fast'; " +
      "$file=Join-Path $dir '" + store + ".xml'; ";
    put = [...args, init + "New-Item -ItemType Directory -Force -Path $dir | Out-Null; " +
      "$secret=Read-Host 'Theme Access password' -AsSecureString; " +
      "if (!$secret.Length) {throw 'Empty password'}; $secret | Export-Clixml -LiteralPath $file"];
    get = [...args, init + "$secret=Import-Clixml -LiteralPath $file; " +
      "[Console]::Write([Net.NetworkCredential]::new('', $secret).Password)"];
  } else throw Error('Set SHOPIFY_CLI_THEME_TOKEN on this system');

  if (save && run(executable, put, { stdio: 'inherit' }).status !== 0)
    throw Error('Could not save password. Check system credential storage or use SHOPIFY_CLI_THEME_TOKEN');
  const result = run(executable, get, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const token = result.stdout?.trim();
  if (result.status !== 0 || !/^shptka_\S+$/.test(token))
    throw Error('No valid password found. Run theme-sync-fast login or set SHOPIFY_CLI_THEME_TOKEN');
  return token;
}
