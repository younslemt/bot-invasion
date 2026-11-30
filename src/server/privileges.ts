/**
 * Start as root only long enough to prepare the persistent data directory
 * (platform volumes such as Railway's are mounted root-owned), then drop to an
 * unprivileged user for the whole life of the server. Fails closed: if the
 * drop cannot be completed, the process exits instead of serving as root.
 */
import { chownSync, existsSync, mkdirSync, readFileSync } from 'node:fs';

export interface DropResult {
  dropped: boolean;
  uid: number;
  gid: number;
}

function lookupUser(name: string): { uid: number; gid: number } {
  const line = readFileSync('/etc/passwd', 'utf8')
    .split('\n')
    .find((l) => l.split(':')[0] === name);
  if (!line) throw new Error(`user "${name}" not found in /etc/passwd`);
  const f = line.split(':');
  return { uid: Number(f[2]), gid: Number(f[3]) };
}

/** `dataPaths`: directories (and files inside them) the unprivileged user must be able to write. */
export function dropPrivileges(user: string, dataDirs: string[], files: string[] = []): DropResult {
  const getuid = process.getuid?.bind(process);
  if (!getuid || getuid() !== 0) return { dropped: false, uid: getuid?.() ?? -1, gid: process.getgid?.() ?? -1 };
  const { uid, gid } = lookupUser(user);
  if (uid === 0) throw new Error('refusing to "drop" to another root account');
  for (const dir of dataDirs) {
    mkdirSync(dir, { recursive: true });
    chownSync(dir, uid, gid);
  }
  for (const f of files) if (existsSync(f)) chownSync(f, uid, gid);
  // Supplementary groups: only the user's primary group (no inherited root groups).
  process.setgroups?.([gid]);
  process.setgid!(gid);
  process.setuid!(uid);
  if (process.getuid!() !== uid || process.getgid!() !== gid) throw new Error('privilege drop did not take effect');
  return { dropped: true, uid, gid };
}
