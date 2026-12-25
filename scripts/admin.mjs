#!/usr/bin/env node
/**
 * The operator's tool. Run it on the server, beside the app, while the app runs:
 *
 *   node scripts/admin.mjs invite                    a link that makes one account, good for 14 days
 *
 * In the container: docker exec kineflare node scripts/admin.mjs <command>
 *
 * It works on the database in KINEFLARE_DATA_DIR (default ./data) and writes links with
 * KINEFLARE_ORIGIN. Both may come from .env.local, as they do for the app. Every command
 * leaves a line in the `admin_log` table. Codes are shown once and stored only as hashes.
 * Node's built-in SQLite only, no other dependencies.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local"); // never replaces what is already set

const DAY = 86_400_000;
const INVITE_DAYS = 14;

/** Says what is wrong and stops. Inside a command nothing has been changed yet. */
class Stop extends Error {}

const file = path.join(process.env.KINEFLARE_DATA_DIR || "data", "kineflare.db");
const now = Date.now();
let db;

const get = (sql, ...params) => db.prepare(sql).get(...params);
const run = (sql, ...params) => Number(db.prepare(sql).run(...params).changes);
const when = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const newCode = () => randomBytes(24).toString("base64url");
const hash = (code) => createHash("sha256").update(code).digest("hex");
const log = (action, target = null, detail = null) => run("INSERT INTO admin_log (at, action, target, detail) VALUES (?, ?, ?, ?)", now, action, target, detail);

function link(rest) {
  const raw = process.env.KINEFLARE_ORIGIN?.trim();
  return (raw ? new URL(raw).origin : "http://localhost:3000") + rest;
}

/** Each command runs in one transaction and returns the lines to print. */
const commands = {
  invite: {
    does() {
      const code = newCode();
      const until = now + INVITE_DAYS * DAY;
      run("INSERT INTO invites (code_hash, created_at, expires_at) VALUES (?, ?, ?)", hash(code), now, until);
      log("invite", null, `expires ${when(until)}`);
      return [link(`/join?invite=${code}`), `Works once, until ${when(until)}. It is not shown again.`];
    },
  },
};

const [name, ...args] = process.argv.slice(2);
const command = Object.hasOwn(commands, name ?? "") ? commands[name] : null;
if (!command || args.length !== (command.takes ? 1 : 0)) {
  console.error(`usage: node scripts/admin.mjs <command>\n${Object.entries(commands).map(([n, c]) => `  ${n}${c.takes ? ` <${c.takes}>` : ""}`).join("\n")}`);
  process.exit(2);
}
if (!fs.existsSync(file)) {
  console.error(`No database at ${path.resolve(file)}. Set KINEFLARE_DATA_DIR to the app's data folder.`);
  process.exit(1);
}

db = new DatabaseSync(file);
try {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;");
  if (!get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'admin_log'")) throw new Stop("This database is from an older version. Start the updated app once, then try again.");
  db.exec("BEGIN IMMEDIATE");
  const lines = command.does(args[0]);
  db.exec("COMMIT");
  console.log(lines.join("\n"));
} catch (err) {
  if (db.isTransaction) db.exec("ROLLBACK");
  console.error(err instanceof Stop ? err.message : err);
  process.exitCode = 1;
} finally {
  db.close();
}
