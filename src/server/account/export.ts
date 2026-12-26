import "server-only";

import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { brand } from "@/config/brand";
import { assetFile, type AssetRow } from "@/server/assets";
import { hashToken, requirePassword, type User } from "@/server/auth";
import { all, get, run, tx } from "@/server/db";
import { ApiError } from "@/server/errors";
import { recheck } from "@/server/recheck";
import { zip, type ZipEntry } from "@/server/zip";

/**
 * Everything the app holds about one member, as a zip: `data.json` with their rows from every
 * table, and their files.
 *
 * The tables are read from the database itself, so a new feature's table is in the download
 * from the day it is added. What must stay out is named here.
 */

/** The column that says whose row it is, most telling first. A row about someone else's act is theirs. */
const OWNER = ["user_id", "reporter_id", "follower_id", "invitee_id", "used_by"];
/** Tables without such a column, that belong to a row which has one. */
const PARTS: Record<string, [column: string, parent: string]> = {
  element_assets: ["element_id", "elements"],
  community_post_tags: ["post_id", "community_posts"],
  super_rows: ["chat_id", "super_chats"],
  super_llm: ["chat_id", "super_chats"],
};
/** Keys to the account, and our own bookkeeping about them. */
const LEFT_OUT = new Set(["password_resets", "account_links", "login_devices", "dev_idempotency"]);
const SECRET = /(_hash|secret|token)$|^(remote_|treg_|provider_|external_id|path$|poster_path$|est_usd$|cost_unknown$)/;

type Row = Record<string, unknown>;
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function clean(row: Row): Row {
  return Object.fromEntries(Object.entries(row).filter(([k, v]) => !SECRET.test(k) && !(v instanceof Uint8Array)));
}

function tables(userId: string): Record<string, Row[]> {
  const out: Record<string, Row[]> = {};
  const names = all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name);
  for (const table of names) {
    if (LEFT_OUT.has(table)) continue;
    const owners = all<{ col: string }>(`SELECT "from" AS col FROM pragma_foreign_key_list(?) WHERE "table" = 'users'`, table).map((f) => f.col);
    const owner = OWNER.find((c) => owners.includes(c));
    const part = PARTS[table];
    const rows = owner
      ? all<Row>(`SELECT * FROM ${quoted(table)} WHERE ${quoted(owner)} = ?`, userId)
      : part
        ? all<Row>(`SELECT * FROM ${quoted(table)} WHERE ${quoted(part[0])} IN (SELECT id FROM ${quoted(part[1])} WHERE user_id = ?)`, userId)
        : [];
    if (rows.length > 0) out[table] = rows.map(clean);
  }
  return out;
}

const ENDING: Record<string, string> = { "image/jpeg": "jpg", "audio/mpeg": "mp3", "video/quicktime": "mov", "image/svg+xml": "svg" };

function* entries(user: User): Generator<ZipEntry> {
  const now = Date.now();
  const files = all<AssetRow>("SELECT * FROM assets WHERE user_id = ? AND deleted_at IS NULL ORDER BY seq", user.id);
  const names = new Map<string, string>();
  const missing: string[] = [];
  for (const row of files) {
    if (fs.existsSync(assetFile(row))) names.set(row.id, `files/${row.id}.${ENDING[row.mime] ?? row.path.split(".").at(-1) ?? "bin"}`);
    else missing.push(row.id);
  }
  const data = tables(user.id);
  for (const row of data.assets ?? []) row.file = names.get(String(row.id)) ?? null;
  const about = `Your ${brand.name} account. Times are Unix milliseconds, credits are thousandths.`;
  const account = clean(get<Row>("SELECT * FROM users WHERE id = ?", user.id) ?? {});
  yield { name: "data.json", at: now, text: JSON.stringify({ about, madeAt: now, account, missingFiles: missing, ...data }, null, 2) };
  for (const row of files) {
    const name = names.get(row.id);
    if (name) yield { name, at: row.created_at, file: assetFile(row) };
  }
}

const TICKET_MS = 5 * 60_000;

/** Checks the password and returns a code that opens the download once, in the next five minutes. */
export async function exportTicket(user: User, password: unknown): Promise<string> {
  if (!user.isGuest) await requirePassword(user.id, password);
  const code = randomBytes(24).toString("base64url");
  const now = Date.now();
  tx(() => {
    recheck(user);
    run("DELETE FROM account_links WHERE expires_at < ? OR (user_id = ? AND kind = 'export')", now, user.id);
    run("INSERT INTO account_links (code_hash, kind, user_id, created_at, expires_at) VALUES (?, 'export', ?, ?, ?)", hashToken(code), user.id, now, now + TICKET_MS);
  });
  return code;
}

/** The download itself. The code works only for the member who asked, so a leaked address opens nothing. */
export function exportResponse(user: User, code: string): Response {
  const used = run("DELETE FROM account_links WHERE code_hash = ? AND kind = 'export' AND user_id = ? AND expires_at > ?", hashToken(code.slice(0, 200)), user.id, Date.now()).changes;
  if (used !== 1) throw new ApiError(410, "link_expired", "This download link was used already, or is too old. Ask for your data again in settings.");
  const day = new Date().toISOString().slice(0, 10);
  const stream = Readable.toWeb(Readable.from(zip(entries(user)), { objectMode: false })) as ReadableStream<Uint8Array>;
  return new Response(stream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${brand.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${user.handle}-${day}.zip"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
