// Safe file writing for saves.
import fsp from 'node:fs/promises';
import path from 'node:path';

/** Errors that mean another program (or a virus scanner) holds the file for a moment. */
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES']);

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Writes `bytes` to `target` in one step: first to a temporary file next to it, then a rename
 * replaces the original. The original is never half-written. On Windows a rename can fail for a
 * moment while a virus scanner or indexer looks at the new file, so it is retried for about two
 * seconds. If it still fails (the file is open in another program), the original is left as it
 * was and the error is thrown, so the user can save a copy instead.
 */
export async function writeAtomic(target: string, bytes: Uint8Array, rename: (a: string, b: string) => Promise<void> = fsp.rename): Promise<void> {
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.tmp`);
  try {
    await fsp.writeFile(tmp, bytes);
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmp, target);
        return;
      } catch (err: any) {
        if (!BUSY.has(err?.code) || attempt >= 9) throw err;
        await sleep(50 + attempt * 40);
      }
    }
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** A message for the user when a save failed. */
export function saveErrorMessage(err: any): string {
  return BUSY.has(err?.code) ? 'The file is open in another program or is read-only.' : String(err?.message ?? err);
}
