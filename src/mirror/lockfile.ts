import fs from "fs";
import path from "path";

const LOCK_FILENAME = ".codepenmcp.lock";

interface LockData {
  pid: number;
  timestamp: string;
}

function lockPath(dir: string): string {
  return path.join(dir, LOCK_FILENAME);
}

function readLock(dir: string): LockData | null {
  try {
    const raw = fs.readFileSync(lockPath(dir), "utf8");
    return JSON.parse(raw) as LockData;
  } catch {
    return null;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    // signal 0 checks existence without sending a real signal
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function isLocked(dir: string): boolean {
  const lock = readLock(dir);
  if (!lock) return false;
  return isProcessAlive(lock.pid);
}

export function acquireLock(dir: string): void {
  const existing = readLock(dir);

  if (existing) {
    if (isProcessAlive(existing.pid)) {
      throw new Error(
        `Folder "${dir}" is already being watched by PID ${existing.pid} (started ${existing.timestamp}). ` +
        `Run mirror_stop first, or delete ${LOCK_FILENAME} if that process is gone.`,
      );
    }
    // Stale lock — steal it
  }

  const data: LockData = {
    pid: process.pid,
    timestamp: new Date().toISOString(),
  };

  fs.writeFileSync(lockPath(dir), JSON.stringify(data, null, 2), "utf8");
}

export function releaseLock(dir: string): void {
  const lock = readLock(dir);
  // Only remove if we own the lock
  if (lock && lock.pid === process.pid) {
    try {
      fs.unlinkSync(lockPath(dir));
    } catch {
      // Already gone — fine
    }
  }
}
