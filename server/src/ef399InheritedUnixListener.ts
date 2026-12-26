import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';

// Node's listen({fd}) does not retain the private UNIX pathname in address().
// Ask the Linux kernel about the exact descriptor adopted by this process.
const checkListener = `import socket,sys
try:
  with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM, fileno=3) as s:
    domain = s.getsockopt(socket.SOL_SOCKET, getattr(socket, 'SO_DOMAIN', 39))
    ok = (domain == socket.AF_UNIX and
          s.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN) == 1 and
          s.getsockname() == sys.argv[1])
    sys.exit(0 if ok else 1)
except (OSError, ValueError, AttributeError):
  sys.exit(1)`;

export function verifyInheritedUnixListener(fd: number | undefined, expectedPath: string): boolean {
  if (process.platform !== 'linux' || typeof fd !== 'number' || !Number.isSafeInteger(fd)
      || fd < 3 || !isAbsolute(expectedPath)) return false;
  try {
    const { status, error, signal } = spawnSync('/usr/bin/python3',
      ['-I', '-c', checkListener, expectedPath],
      { stdio: ['ignore', 'ignore', 'ignore', fd], env: {}, timeout: 800 });
    return status === 0 && !error && !signal;
  } catch {
    return false;
  }
}
