#!/usr/bin/env node
/**
 * Backs up a Kineflare data folder while the server keeps running.
 *
 *   node scripts/backup.mjs <data-dir> <backup-dir> [--keep 14]
 *
 * The database is copied with SQLite's `VACUUM INTO`, which writes one consistent snapshot
 * even while the server is writing (a plain file copy of a WAL database can be torn). Each
 * run adds `db/kineflare-<UTC time>.db` and keeps the newest `--keep` snapshots (default 14).
 *
 * Media files never change once written (every file has its own id), so `assets/` is copied
 * incrementally: files already in the backup are skipped. Deleted media stays in the backup.
 *
 * To restore: stop the server, copy one snapshot to <data-dir>/kineflare.db (remove any
 * kineflare.db-wal and kineflare.db-shm next to it), copy assets/ back, start the server.
 * Node's built-in SQLite only, no other dependencies.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const keepAt = args.indexOf("--keep");
const keep = keepAt >= 0 ? Number(args.splice(keepAt, 2)[1]) : 14;
const [dataDir, backupDir] = args;
if (!dataDir || !backupDir || !Number.isInteger(keep) || keep < 1) {
  console.error("usage: node scripts/backup.mjs <data-dir> <backup-dir> [--keep 14]");
  process.exit(2);
}

const source = path.join(dataDir, "kineflare.db");
if (!fs.existsSync(source)) {
  console.error(`no database at ${source}`);
  process.exit(1);
}

// 1. The database: one consistent snapshot.
const dbDir = path.join(backupDir, "db");
fs.mkdirSync(dbDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "Z");
const target = path.join(dbDir, `kineflare-${stamp}.db`);
const db = new DatabaseSync(source);
try {
  db.exec("PRAGMA busy_timeout = 10000");
  db.prepare("VACUUM INTO ?").run(target);
} finally {
  db.close();
}
const check = new DatabaseSync(target, { readOnly: true });
const verdict = check.prepare("PRAGMA integrity_check").get();
check.close();
if (Object.values(verdict ?? {})[0] !== "ok") {
  console.error(`the snapshot ${target} failed its integrity check`);
  process.exit(1);
}
fs.chmodSync(target, 0o600);

// 2. Old snapshots beyond --keep.
const snapshots = fs.readdirSync(dbDir).filter((f) => /^kineflare-\d{8}T\d{6}Z\.db$/.test(f)).sort();
for (const old of snapshots.slice(0, Math.max(0, snapshots.length - keep))) fs.rmSync(path.join(dbDir, old));

// 3. Media, incrementally.
let copied = 0;
const assets = path.join(dataDir, "assets");
if (fs.existsSync(assets)) {
  fs.cpSync(assets, path.join(backupDir, "assets"), {
    recursive: true,
    force: false,
    errorOnExist: false,
    filter: (src) => {
      const dest = path.join(backupDir, "assets", path.relative(assets, src));
      const fresh = !fs.existsSync(dest);
      if (fresh && fs.statSync(src).isFile()) copied++;
      return fresh || fs.statSync(src).isDirectory();
    },
  });
}

console.log(`backed up ${path.basename(target)} (${fs.statSync(target).size} bytes), ${copied} new media files, ${Math.min(snapshots.length, keep)} snapshots kept`);
