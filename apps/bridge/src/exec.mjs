import { execFile } from 'node:child_process';

/** Run a binary WITHOUT a shell (no injection possible). Resolves {code, stdout, stderr}. */
export function run(cmd, args, { timeout = 20_000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? err?.message ?? ''), missing: err?.code === 'ENOENT' });
    });
  });
}

export const fmt = (n) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('Invalid number');
  return n.toFixed(7);
};
