import "server-only";

import type { User } from "@/server/auth";
import { all, get, run } from "@/server/db";
import { badRequest, notFound } from "@/server/errors";
import { requirePublishing, shownMember } from "@/server/visibility";
import { authorOf, type Author } from "./posts";
import { decodeCursor, encodeCursor, nameOf, requireAccount, tell } from "./shared";

/** Public profiles, follows and hides. Guest accounts have no public profile. */

interface ProfileRow {
  id: string;
  handle: string;
  name: string;
  bio: string;
  avatar_asset_id: string | null;
  created_at: number;
  is_sample: number;
}

export interface Profile {
  id: string;
  handle: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  /** A made-up person from the demo seed. */
  isSample: boolean;
  joinedAt: number;
  counts: { posts: number; followers: number; following: number; likes: number; views: number };
  /** Null when signed out. */
  viewer: { isSelf: boolean; following: boolean; followsYou: boolean; hidden: boolean } | null;
}

/** A full (non-guest) member by handle whom this viewer may see, or a 404. Everyone may see themselves. */
export function memberByHandle(handle: string, viewer: User | null): ProfileRow {
  const clean = handle.trim().toLowerCase().replace(/^@/, "");
  const row = clean.length <= 40 ? get<ProfileRow>(`SELECT id, handle, name, bio, avatar_asset_id, created_at, is_sample FROM users u WHERE handle = ? AND is_guest = 0 AND (u.id = ? OR ${shownMember("u")})`, clean, viewer?.id ?? null) : undefined;
  if (!row) throw notFound("That member does not exist.");
  return row;
}

export function getProfile(viewer: User | null, handle: string): Profile {
  const u = memberByHandle(handle, viewer);
  const stats = get<{ posts: number; likes: number; views: number }>(
    `SELECT COUNT(*) AS posts, COALESCE(SUM(p.like_count), 0) AS likes, COALESCE(SUM(p.view_count), 0) AS views
       FROM community_posts p JOIN assets a ON a.id = p.asset_id AND a.deleted_at IS NULL AND a.is_public = 1
      WHERE p.user_id = ?`,
    u.id,
  )!;
  const followers = countFollows(u.id, "followers");
  const following = countFollows(u.id, "following");
  return {
    id: u.id,
    handle: u.handle,
    name: u.name,
    bio: u.bio,
    avatarUrl: u.avatar_asset_id ? `/api/assets/${u.avatar_asset_id}/file` : null,
    isSample: u.is_sample === 1,
    joinedAt: u.created_at,
    counts: { posts: stats.posts, followers, following, likes: stats.likes, views: stats.views },
    viewer: viewer
      ? {
          isSelf: viewer.id === u.id,
          following: !!get("SELECT 1 FROM community_follows WHERE follower_id = ? AND followee_id = ?", viewer.id, u.id),
          followsYou: !!get("SELECT 1 FROM community_follows WHERE follower_id = ? AND followee_id = ?", u.id, viewer.id),
          hidden: !!get("SELECT 1 FROM community_hides WHERE user_id = ? AND hidden_user_id = ?", viewer.id, u.id),
        }
      : null,
  };
}

/* --------------------------------- follows -------------------------------- */

const FOLLOW_COLUMNS = { followers: ["followee_id", "follower_id"], following: ["follower_id", "followee_id"] } as const;

/** Counts the same members `listFollows` lists. */
function countFollows(userId: string, which: "followers" | "following"): number {
  const [me, them] = FOLLOW_COLUMNS[which];
  return get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM community_follows f JOIN users u ON u.id = f.${them} AND u.is_guest = 0 AND ${shownMember("u")} WHERE f.${me} = ?`,
    userId,
  )!.n;
}

export function setFollow(user: User, handle: string, on: boolean): { following: boolean; followers: number } {
  // Following puts the member's name on a public list. Unfollowing is always allowed.
  if (on) requirePublishing();
  requireAccount(user, "follow people");
  const target = memberByHandle(handle, user);
  if (target.id === user.id) throw badRequest("You cannot follow yourself.");
  if (on) {
    const added = run("INSERT OR IGNORE INTO community_follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)", user.id, target.id, Date.now()).changes;
    if (Number(added) > 0) {
      tell(target.id, user, "follow", `follow:${target.id}:${user.id}`, { title: `${nameOf(user)} followed you`, link: `/u/${user.handle}` });
    }
  } else run("DELETE FROM community_follows WHERE follower_id = ? AND followee_id = ?", user.id, target.id);
  return { following: on, followers: countFollows(target.id, "followers") };
}

/** Followers of a member, or the members they follow. Newest first. Guests are left out. Paged by time and member id: two follows can share a millisecond. */
export function listFollows(viewer: User | null, handle: string, which: "followers" | "following", limit: number, cursor: string | null): { members: Author[]; nextCursor: string | null } {
  const u = memberByHandle(handle, viewer);
  const c = decodeCursor(cursor);
  const [me, them] = FOLLOW_COLUMNS[which];
  const rows = all<{ user_id: string; handle: string; name: string; avatar_asset_id: string | null; author_sample: number; created_at: number }>(
    `SELECT u.id AS user_id, u.handle, u.name, u.avatar_asset_id, u.is_sample AS author_sample, f.created_at
       FROM community_follows f JOIN users u ON u.id = f.${them} AND u.is_guest = 0 AND ${shownMember("u")}
      WHERE f.${me} = ? AND (f.created_at, u.id) < (?, ?)
      ORDER BY f.created_at DESC, u.id DESC LIMIT ?`,
    u.id,
    c.s ?? Number.MAX_SAFE_INTEGER,
    c.id ?? "",
    limit + 1,
  );
  const page = rows.slice(0, limit);
  return { members: page.map(authorOf), nextCursor: rows.length > limit ? encodeCursor({ s: page[page.length - 1].created_at, id: page[page.length - 1].user_id }) : null };
}

/* ---------------------------------- hides --------------------------------- */

/** Hides (or shows again) a member's posts in the viewer's own feeds. Nobody else is told. */
export function setHidden(user: User, handle: string, on: boolean): { hidden: boolean } {
  const target = memberByHandle(handle, user);
  if (target.id === user.id) throw badRequest("You cannot hide your own posts.");
  if (on) run("INSERT OR IGNORE INTO community_hides (user_id, hidden_user_id, created_at) VALUES (?, ?, ?)", user.id, target.id, Date.now());
  else run("DELETE FROM community_hides WHERE user_id = ? AND hidden_user_id = ?", user.id, target.id);
  return { hidden: on };
}

export function listHidden(user: User): Author[] {
  return all<{ user_id: string; handle: string; name: string; avatar_asset_id: string | null; author_sample: number }>(
    `SELECT u.id AS user_id, u.handle, u.name, u.avatar_asset_id, u.is_sample AS author_sample
       FROM community_hides h JOIN users u ON u.id = h.hidden_user_id AND ${shownMember("u")}
      WHERE h.user_id = ? ORDER BY h.created_at DESC`,
    user.id,
  ).map(authorOf);
}
