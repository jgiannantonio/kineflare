#!/usr/bin/env node
/**
 * The operator's tool. Run it on the server, beside the app, while the app runs:
 *
 *   node scripts/admin.mjs invite                    a link that makes one account, good for 14 days
 *   node scripts/admin.mjs accounts                  everyone with an account
 *   node scripts/admin.mjs suspend <email>           ends sessions, API keys, webhooks and queued jobs,
 *                                                    blocks log-in and hides everything they published
 *   node scripts/admin.mjs unsuspend <email>         undoes that; they log in again, make new keys
 *                                                    and switch their webhooks on themselves
 *   node scripts/admin.mjs reset-password <email>    a link to set a new password, good for one hour
 *   node scripts/admin.mjs takedown <id>             a post or a file: nobody but its owner sees it again
 *   node scripts/admin.mjs reports                   posts that members reported, oldest first
 *   node scripts/admin.mjs resolve <report id>       closes a report without taking anything down
 *
 * In the container: docker exec kineflare node scripts/admin.mjs <command>
 *
 * It works on the database in KINEFLARE_DATA_DIR (default ./data) and writes links with
 * KINEFLARE_ORIGIN. Both may come from .env.local, as they do for the app. Every command
 * leaves a line in the `admin_log` table, in the same transaction as what it did. Codes are shown once and stored only as hashes.
 * Node's built-in SQLite only, no other dependencies.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local"); // never replaces what is already set

const DAY = 86_400_000;
const HOUR = 3_600_000;
const INVITE_DAYS = 14;

/** Says what is wrong and stops. Inside a command nothing has been changed yet. */
class Stop extends Error {}

const file = path.join(process.env.KINEFLARE_DATA_DIR || "data", "kineflare.db");
const now = Date.now();
let db;

const get = (sql, ...params) => db.prepare(sql).get(...params);
const all = (sql, ...params) => db.prepare(sql).all(...params);
const run = (sql, ...params) => Number(db.prepare(sql).run(...params).changes);
const when = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const newCode = () => randomBytes(24).toString("base64url");
const hash = (code) => createHash("sha256").update(code).digest("hex");
const log = (action, target = null, detail = null) => run("INSERT INTO admin_log (at, action, target, detail) VALUES (?, ?, ?, ?)", now, action, target, detail);

/** Members write names, titles and notes. Control characters could redraw the operator's terminal. */
const plain = (text, max = 200) => String(text ?? "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, max);

function table(head, rows) {
  const cells = [head, ...rows].map((r) => r.map(String));
  const wide = head.map((_, i) => Math.max(...cells.map((r) => r[i].length)));
  return cells.map((r) => r.map((c, i) => c.padEnd(wide[i])).join("  ").trimEnd());
}

function member(email) {
  const key = email.trim().toLowerCase();
  const cols = "id, COALESCE(email, pending_email) AS email, suspended_at";
  const u = get(`SELECT ${cols} FROM users WHERE email = ?`, key);
  if (u) return u;
  // Nobody has proven this address. Several accounts may be waiting for it, so a handle settles it.
  const waiting = all(`SELECT ${cols}, handle FROM users WHERE is_guest = 0 AND pending_email IS NOT NULL AND email IS NULL AND (pending_email = ? OR '@' || handle = ?)`, key, key);
  if (waiting.length > 1) throw new Stop(`${waiting.length} accounts wait to confirm ${plain(email)}. Name one by its handle: ${waiting.map((w) => `@${w.handle}`).join(", ")}`);
  if (waiting.length === 0) throw new Stop(`No account has the email ${plain(email)}.`);
  return waiting[0];
}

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

  accounts: {
    does() {
      const rows = all(
        `SELECT COALESCE(u.email, u.pending_email) AS email, u.email IS NULL AS waiting, u.handle, u.created_at, u.suspended_at,
                (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS seen,
                (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id AND j.created_at > ?) AS jobs
           FROM users u WHERE COALESCE(u.email, u.pending_email) IS NOT NULL ORDER BY u.created_at`,
        now - DAY,
      );
      const guests = get("SELECT COUNT(*) AS n FROM users WHERE is_guest = 1").n;
      log("accounts");
      return [
        ...table(
          ["EMAIL", "HANDLE", "JOINED", "LAST SEEN", "MADE IN 24 H", "STATE"],
          rows.map((r) => [plain(r.email), plain(r.handle), when(r.created_at), r.seen ? when(r.seen) : "-", r.jobs, r.suspended_at ? "suspended" : r.waiting ? "not confirmed" : "active"]),
        ),
        `${rows.length} ${rows.length === 1 ? "account" : "accounts"}, ${guests} ${guests === 1 ? "guest" : "guests"}`,
      ];
    },
  },

  suspend: {
    takes: "email",
    does(email) {
      const u = member(email);
      if (u.suspended_at) throw new Stop(`${u.email} is already suspended.`);
      run("UPDATE users SET suspended_at = ? WHERE id = ?", now, u.id);
      const sessions = run("DELETE FROM sessions WHERE user_id = ?", u.id);
      run("DELETE FROM password_resets WHERE user_id = ?", u.id);
      const keys = run("UPDATE dev_api_keys SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", now, u.id);
      const webhooks = run("UPDATE dev_webhooks SET enabled = 0 WHERE user_id = ? AND enabled = 1", u.id);
      // As removeJob and release do in the app: the job ends and its credits go back.
      const queued = all("SELECT id FROM jobs WHERE user_id = ? AND status = 'queued'", u.id);
      for (const { id } of queued) {
        run("UPDATE jobs SET status = 'canceled', finished_at = ? WHERE id = ?", now, id);
        run(
          `INSERT INTO ledger (user_id, kind, amount, job_id, note, created_at)
           SELECT user_id, 'release', -amount, job_id, 'Canceled', ? FROM ledger h WHERE job_id = ? AND kind = 'hold'
              AND NOT EXISTS (SELECT 1 FROM ledger r WHERE r.job_id = h.job_id AND r.kind = 'release')`,
          now,
          id,
        );
      }
      const messages = run("UPDATE super_turns SET status = 'stopped', finished_at = ? WHERE user_id = ? AND status = 'queued'", now, u.id);
      const did = `ended ${sessions} sessions, ${keys} API keys, ${webhooks} webhooks, ${queued.length} queued jobs, ${messages} waiting messages`;
      log("suspend", u.id, did);
      return [`Suspended ${u.email}: ${did}. What they published is hidden.`];
    },
  },

  unsuspend: {
    takes: "email",
    does(email) {
      const u = member(email);
      if (!u.suspended_at) throw new Stop(`${u.email} is not suspended.`);
      run("UPDATE users SET suspended_at = NULL WHERE id = ?", u.id);
      log("unsuspend", u.id);
      return [`${u.email} can log in again. Their API keys stay off; they can make new ones.`];
    },
  },

  "reset-password": {
    takes: "email",
    does(email) {
      const u = member(email);
      if (u.suspended_at) throw new Stop(`${u.email} is suspended. Unsuspend the account first.`);
      const code = newCode();
      run("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?", u.id, now); // only the newest link works
      run("INSERT INTO password_resets (code_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", hash(code), u.id, now, now + HOUR);
      log("reset-password", u.id);
      return [link(`/reset?code=${code}`), `For ${u.email}. Works once, until ${when(now + HOUR)}. It is not shown again.`];
    },
  },

  takedown: {
    takes: "post or asset id",
    does(id) {
      const post = get("SELECT id, asset_id FROM community_posts WHERE id = ? OR asset_id = ?", id, id);
      const asset = get("SELECT id, user_id, title FROM assets WHERE id = ?", post?.asset_id ?? id);
      if (!asset) throw new Stop(`No post or file has the id ${plain(id)}.`);
      const reports = post ? get("SELECT COUNT(*) AS n FROM community_reports WHERE post_id = ? AND status = 'open'", post.id).n : 0;
      if (post) run("DELETE FROM community_posts WHERE id = ?", post.id); // comments, likes, entries and reports go with it
      run("UPDATE assets SET is_public = 0, published_at = NULL, taken_down_at = ? WHERE id = ?", now, asset.id);
      run("UPDATE users SET avatar_asset_id = NULL WHERE avatar_asset_id = ?", asset.id);
      log("takedown", asset.id, `member ${asset.user_id}, ${post ? `post ${post.id}` : "no post"}, ${reports} open reports closed`);
      return [`Taken down: ${asset.id}${post ? ` and its post ${post.id}` : ""}. Only its owner can open it now, and it cannot be published again.`];
    },
  },

  reports: {
    does() {
      const rows = all(
        `SELECT r.id, r.reason, r.note, r.created_at, p.id AS post_id, p.title, u.handle, COALESCE(u.email, u.pending_email) AS email
           FROM community_reports r JOIN community_posts p ON p.id = r.post_id JOIN users u ON u.id = p.user_id
          WHERE r.status = 'open' ORDER BY r.created_at`,
      );
      log("reports");
      if (rows.length === 0) return ["No open reports."];
      return rows.flatMap((r) => [
        `${r.id}  ${when(r.created_at)}  ${plain(r.reason)}`,
        `  post ${r.post_id} "${plain(r.title)}" by @${plain(r.handle)}${r.email ? ` (${plain(r.email)})` : " (sample)"}`,
        `  ${link(`/community/post/${r.post_id}`)}`,
        ...(r.note ? [`  note: ${plain(r.note, 500)}`] : []),
      ]);
    },
  },

  resolve: {
    takes: "report id",
    does(id) {
      const r = get("SELECT id, post_id, status FROM community_reports WHERE id = ?", id);
      if (!r) throw new Stop(`No report has the id ${plain(id)}.`);
      if (r.status !== "open") throw new Stop("That report is already closed.");
      run("UPDATE community_reports SET status = 'resolved' WHERE id = ?", id);
      log("resolve", r.id, `post ${r.post_id}`);
      return [`Closed report ${r.id}. The post stays up.`];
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
let open = false;
try {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;");
  if (!get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'password_resets'")) throw new Stop("This database is from an older version. Start the updated app once, then try again.");
  db.exec("BEGIN IMMEDIATE");
  open = true;
  const lines = command.does(args[0]);
  db.exec("COMMIT");
  open = false;
  console.log(lines.join("\n"));
} catch (err) {
  if (open) db.exec("ROLLBACK");
  console.error(err instanceof Stop ? err.message : err);
  process.exitCode = 1;
} finally {
  db.close();
}
