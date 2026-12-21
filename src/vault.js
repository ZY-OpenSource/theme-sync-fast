import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const service = 'theme-sync-fast.profile';
const failure = () => { throw Error('Cannot access local theme profile. Check system credentials or recreate the configuration and log in.'); };

// Pass only an opaque random ID in argv. The encoded payload travels over pipes.
export function vault(id, value, run = spawnSync, platform = process.platform) {
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) failure();
  const save = value !== undefined;
  const payload = save ? Buffer.from(JSON.stringify(value)).toString('base64url') : undefined;
  let input = payload, exe, args;
  if (platform === 'darwin') {
    exe = '/usr/bin/security';
    const key = ['-s', service, '-a', id];
    args = save ? ['-i'] : ['find-generic-password', ...key, '-w'];
    if (save) input = 'add-generic-password ' + key.join(' ') + ' -w "' + payload + '"\n';
  } else if (platform === 'linux') {
    exe = '/usr/bin/secret-tool';
    args = [...(save ? ['store', '--label=theme-sync-fast profile'] : ['lookup']), 'service', service, 'profile', id];
  } else if (platform === 'win32') {
    exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const init = "$ErrorActionPreference='Stop'; $dir=Join-Path $env:LOCALAPPDATA 'theme-sync-fast'; " +
      "$file=Join-Path $dir 'profile-" + id + ".xml'; ";
    args = ['-NoProfile', '-NonInteractive', '-Command', init + (save ?
      "New-Item -ItemType Directory -Force -Path $dir | Out-Null; " +
      "ConvertTo-SecureString -String ([Console]::In.ReadToEnd()) -AsPlainText -Force | Export-Clixml -LiteralPath $file" :
      "$secret=Import-Clixml -LiteralPath $file; [Console]::Write([Net.NetworkCredential]::new('', $secret).Password)")];
  } else failure();
  const result = run(exe, args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'ignore'] });
  if (result.status !== 0) failure();
  if (!save) {
    try { return JSON.parse(Buffer.from(result.stdout.trim(), 'base64url').toString()); }
    catch { failure(); }
  }
}
