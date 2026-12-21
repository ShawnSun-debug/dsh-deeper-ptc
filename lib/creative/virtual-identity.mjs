// Proves a pid read back from a state file still belongs to this virtual DSH before it is signalled.
//
// A pid alone is not proof of identity: after a crash or reboot the number can belong to any other
// process. A start-time token is recorded with every pid we may later signal, and a legacy state
// without one is only trusted on Linux where the virtual home can be read from the process itself.
// A file of its own: after a live update, modules of an older version import no names from here.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alive, killTree } from './virtual-cleanup.mjs';

export function processToken(pid, platform = process.platform) {
  if (!alive(pid)) return undefined;
  try {
    if (platform === 'linux') {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const close = stat.lastIndexOf(')');
      if (close < 0) return undefined;
      const start = stat.slice(close + 2).split(' ')[19];
      return start ? `linux:${start}` : undefined;
    }
    if (platform === 'darwin') {
      const out = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', windowsHide: true });
      const text = String(out.stdout ?? '').trim();
      return text === '' ? undefined : `ps:${text}`;
    }
    if (platform === 'win32') {
      const out = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
        `(Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime.ToFileTimeUtc()`], { encoding: 'utf8', windowsHide: true });
      const text = String(out.stdout ?? '').trim();
      return /^\d+$/u.test(text) ? `win:${text}` : undefined;
    }
  } catch { /* gone or unreadable */ }
  return undefined;
}

export function sameProcess(pid, token, platform = process.platform) {
  if (!alive(pid) || typeof token !== 'string' || token === '') return false;
  return processToken(pid, platform) === token;
}

function commandLine(pid, platform) {
  try {
    if (platform === 'darwin') {
      const out = spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      return String(out.stdout ?? '').trim();
    }
    if (platform === 'win32') {
      const out = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
        `(Get-CimInstance Win32_Process -Filter "ProcessId = ${Number(pid)}").CommandLine`], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      return String(out.stdout ?? '').trim();
    }
  } catch { /* gone or not readable */ }
  return '';
}

function looksLikeVirtualPreview(text) {
  return text.includes('preview.mjs') && text.includes('--state') && text.includes('deeper-ptc-virtual-dsh.json');
}

function carriesVirtualMark(pid, root, platform) {
  if (platform === 'linux') {
    if (typeof root === 'string' && root !== '') {
      try {
        const env = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
        if (env.includes(`DSH_HOME=${join(root, '.dsh')}`)) return true;
      } catch { /* gone or not readable */ }
    }
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (cmd.some(part => part.endsWith('preview.mjs')) && cmd.includes('--state')
        && cmd.some(part => part.endsWith('deeper-ptc-virtual-dsh.json'))) return true;
    } catch { /* gone or not readable */ }
    return false;
  }
  // A legacy state file without a start token is trusted only when its command line is the launcher's.
  return platform === 'darwin' || platform === 'win32' ? looksLikeVirtualPreview(commandLine(pid, platform)) : false;
}

/** Whether `pid`, read from a persisted state, is still the process that wrote it. */
export function owned(pid, token, root, { platform = process.platform } = {}) {
  if (!alive(pid)) return false;
  if (typeof token === 'string' && token !== '') return sameProcess(pid, token, platform);
  return carriesVirtualMark(pid, root, platform);
}

/** Signal a persisted process only after proving it still belongs to the virtual DSH. */
export function killOwned(pid, token, root, options = {}) {
  if (!owned(pid, token, root, options)) return false;
  killTree(pid);
  return true;
}
