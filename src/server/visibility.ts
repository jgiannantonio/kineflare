import "server-only";

import { publishingOn } from "./config";
import { get } from "./db";
import { ApiError } from "./errors";

/**
 * Who other people may see. Every read that shows one member's work, name or picture to
 * someone else goes through `shownMember`, and every write that would make something visible
 * starts with `requirePublishing`. Nothing is changed in the database when publishing is
 * switched off, so switching it on again brings everything back.
 */

/**
 * SQL that is true when the member in table alias `u` may be shown to others: never while
 * suspended, and only the sample accounts while publishing is closed.
 */
export function shownMember(u: string): string {
  return publishingOn() ? `${u}.suspended_at IS NULL` : `(${u}.suspended_at IS NULL AND ${u}.is_sample = 1)`;
}

/** The same rule for one member id. */
export function isShown(userId: string): boolean {
  return !!get(`SELECT 1 FROM users u WHERE u.id = ? AND ${shownMember("u")}`, userId);
}

/** Call before anything else, so the answer never depends on whether an id exists. */
export function requirePublishing() {
  if (!publishingOn()) throw new ApiError(403, "publishing_closed", "Publishing is closed on this site. What you make stays private to you.");
}
