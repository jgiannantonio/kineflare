import "server-only";

import fs from "node:fs";
import path from "node:path";
import { all, dataDir, run } from "./db";

/**
 * Takes files off the disk and does not forget the ones that would not go. The list is written
 * in the same transaction as the delete, so a crash in between, or a disk that refuses, leaves
 * a row here that is tried again until the file is gone.
 */

const EVERY = 30_000;
const SLOWEST = 60 * 60_000;

const state = ((globalThis as unknown as { __kineflareRemovals?: { timer?: NodeJS.Timeout; busy?: boolean } }).__kineflareRemovals ??= {});

/** Call inside the transaction that deletes the rows. `rels` are paths as stored: "assets/<user>/<file>". */
export function removeFilesLater(rels: (string | null | undefined)[]) {
  for (const rel of rels) if (rel) run("INSERT OR IGNORE INTO file_removals (path, next_at) VALUES (?, ?)", rel, Date.now());
  setImmediate(() => void sweep());
}

/** Starts the loop. Safe to call again. */
export function ensureRemovals() {
  if (state.timer) return;
  state.timer = setInterval(() => void sweep(), EVERY);
  state.timer.unref?.();
  void sweep();
}

/** Only ever something inside the assets folder. A bad path is dropped from the list, never followed. */
function inside(rel: string): string | null {
  const root = path.resolve(dataDir(), "assets");
  const abs = path.resolve(dataDir(), rel);
  return abs.startsWith(root + path.sep) ? abs : null;
}

async function sweep() {
  if (state.busy) return;
  state.busy = true;
  try {
    for (;;) {
      const due = all<{ path: string; tries: number }>("SELECT path, tries FROM file_removals WHERE next_at <= ? ORDER BY next_at LIMIT 100", Date.now());
      if (due.length === 0) return;
      for (const row of due) {
        const abs = inside(row.path);
        try {
          if (abs) await fs.promises.rm(abs, { recursive: true, force: true });
          run("DELETE FROM file_removals WHERE path = ?", row.path);
        } catch (err) {
          const why = (err as NodeJS.ErrnoException).code ?? "unknown";
          const wait = Math.min(SLOWEST, EVERY * 2 ** Math.min(row.tries, 10));
          run("UPDATE file_removals SET tries = tries + 1, next_at = ?, last_error = ? WHERE path = ?", Date.now() + wait, why, row.path);
          console.error(`[files] could not remove ${row.path} (${why}), try ${row.tries + 1}. Trying again in ${Math.round(wait / 1000)} s.`);
        }
      }
    }
  } catch (err) {
    console.error("[files] the removal loop stopped early:", err instanceof Error ? err.message : err);
  } finally {
    state.busy = false;
  }
}
