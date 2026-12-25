"use client";

import useSWR, { mutate } from "swr";
import { ApiError, api, fetcher, type SessionUser } from "./api";

export interface Session {
  /** Null when nobody is signed in. A guest is a real account with `isGuest: true`. */
  user: SessionUser | null;
  /** Millicredits. Format with `formatCredits` from "@/config/economy". */
  balance: number;
}

const KEY = "/api/auth/me";

/** Heard by the shell, which opens the sign-in window. */
export const ASK_SIGN_IN = "kineflare:sign-in";

/**
 * Who is using the app. Pages are static shells, so this is read in the browser.
 * `member` is the signed-up person, or null for guests and signed-out visitors: use it to
 * decide between "Login" and the avatar.
 */
export function useSession() {
  const { data, isLoading } = useSWR<Session>(KEY, fetcher, { revalidateOnFocus: true, dedupingInterval: 2000 });
  const user = data?.user ?? null;
  return {
    user,
    member: user && !user.isGuest ? user : null,
    balance: data?.balance ?? 0,
    /** True until the first answer arrives. Draw the signed-out look while this is true. */
    loading: isLoading,
  };
}

/** Puts a fresh `{ user, balance }` (the answer of any auth call) on screen everywhere. */
export function setSession(next: Session): Promise<unknown> {
  return mutate(KEY, next, { revalidate: false });
}

/** Re-reads the session, for example after something spent credits. */
export function refreshSession(): Promise<unknown> {
  return mutate(KEY);
}

/** Updates only the balance, from the `balance` field most write calls return. */
export function setBalance(balance: number): Promise<unknown> {
  return mutate(KEY, (prev: Session | undefined) => (prev ? { ...prev, balance } : prev), { revalidate: false });
}

/**
 * Puts a new session on screen. What was cached for another account goes. The same person coming
 * back after their session ended keeps their page as it was, with whatever they had typed.
 */
async function enter(next: Session) {
  let before: string | undefined;
  await mutate(KEY, (prev: Session | undefined) => ((before = prev?.user?.id), next), { revalidate: false });
  const others = (key: unknown) => typeof key === "string" && key !== KEY;
  if (before === next.user?.id) await mutate(others);
  else await mutate(others, undefined, { revalidate: true });
}

/**
 * Makes sure there is an account to work as: the signed-in one, or a new guest.
 * Call it before the first write a signed-out visitor makes (Generate, upload, like).
 * On a server by invitation there are no guests: this opens the sign-in window and fails
 * with the server's words, which the caller shows where it shows any other error.
 */
export async function ensureSession(): Promise<Session> {
  const me = await api<Session>(KEY);
  if (me.user) return me;
  try {
    const guest = await api<Session>("/api/auth/guest", { method: "POST" });
    await setSession(guest);
    return guest;
  } catch (e) {
    if (e instanceof ApiError && e.code === "invite_required") window.dispatchEvent(new Event(ASK_SIGN_IN));
    throw e;
  }
}

export async function signUp(input: { email: string; password: string; name?: string; invite?: string; ref?: string }): Promise<Session> {
  const s = await api<Session>("/api/auth/signup", { method: "POST", body: input });
  await enter(s);
  return s;
}

export async function logIn(input: { email: string; password: string }): Promise<Session> {
  const s = await api<Session>("/api/auth/login", { method: "POST", body: input });
  await enter(s);
  return s;
}

export async function logOut(): Promise<void> {
  await api("/api/auth/logout", { method: "POST" });
  await setSession({ user: null, balance: 0 });
  // Drop everything cached for the account that just left.
  await mutate((key) => typeof key === "string" && key !== KEY, undefined, { revalidate: false });
}
