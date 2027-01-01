import "server-only";

import { randomHandle } from "@/server/auth";
import { mailOn } from "@/server/config";
import { all, run, tx } from "@/server/db";

/**
 * Sign-up used to make the handle from the address, so "that handle is taken" told a stranger that
 * the address has an account. Accounts whose handle still looks like that get a random one, once.
 * A handle that a member chose is theirs. Without mail, sign-up has to say that an address is taken
 * anyway, so nothing changes there.
 */
export function replaceAddressHandles() {
  if (!mailOn()) return;
  const changed = tx(() => {
    const rows = all<{ id: string; handle: string; email: string }>("SELECT id, handle, COALESCE(email, pending_email) AS email FROM users WHERE handle_from_address = 1 AND COALESCE(email, pending_email) IS NOT NULL");
    const telling = rows.filter((r) => fromAddress(r.handle, r.email));
    for (const r of telling) run("UPDATE users SET handle = ? WHERE id = ?", randomHandle(), r.id);
    run("UPDATE users SET handle_from_address = 0 WHERE handle_from_address = 1");
    return telling.length;
  });
  if (changed) console.log(`[accounts] ${changed} ${changed === 1 ? "handle" : "handles"} made from an address replaced by a random one`);
}

/** The rule sign-up had: the part before the @, and four or ten random characters when that was taken. */
function fromAddress(handle: string, email: string): boolean {
  const base = email.split("@")[0].replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20);
  return base !== "" && handle.startsWith(base) && /^(-[0-9a-f]{4}|-[0-9a-f]{10})?$/.test(handle.slice(base.length));
}
