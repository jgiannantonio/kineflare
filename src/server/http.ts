import "server-only";

import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, sessionAlive, userFromToken, type User } from "./auth";
import { isPublicDeployment } from "./config";
import { ApiError, badRequest } from "./errors";
import { sameOrigin } from "./origin";
import { recheck, recheckWith } from "./recheck";
import { ensureWorker } from "./worker";

/**
 * Every API route goes through `route()`. It reads the session, guards against
 * cross-site writes, and turns thrown `ApiError`s into one error shape:
 *
 *   { "error": { "code": "insufficient_credits", "message": "..." } }
 */

export { ApiError, badRequest, notFound } from "./errors";

export interface Ctx<P> {
  req: NextRequest;
  user: User | null;
  params: P;
}

export interface AuthedCtx<P> extends Ctx<P> {
  user: User;
}

type Result = Response | Record<string, unknown> | unknown[];

function respond(result: Result): Response {
  return result instanceof Response ? result : NextResponse.json(result);
}

function fail(err: unknown): Response {
  if (err instanceof ApiError) {
    const wait = err.retryAfter;
    return NextResponse.json(
      { error: { code: err.code, message: err.message, ...(wait ? { retryAfter: wait } : {}) } },
      { status: err.status, headers: wait ? { "Retry-After": String(wait) } : undefined },
    );
  }
  console.error("[api] unexpected error:", err instanceof Error ? err.stack ?? err.message : err);
  return NextResponse.json({ error: { code: "server_error", message: "Something went wrong on our side." } }, { status: 500 });
}

const signedOut = () => new ApiError(401, "unauthorized", "Sign in to continue.");

type Jar = Awaited<ReturnType<typeof cookies>>;

async function open<P>(req: NextRequest, context: { params: Promise<P> }, jar: Jar): Promise<Ctx<P>> {
  if (req.method !== "GET" && req.method !== "HEAD" && !sameOrigin(req)) {
    throw new ApiError(403, "forbidden", "Cross-site request refused.");
  }
  ensureWorker();
  const token = jar.get(SESSION_COOKIE)?.value;
  const user = token ? userFromToken(token) : null;
  if (token && user) {
    const check = () => {
      if (!sessionAlive(token)) throw signedOut();
    };
    recheckWith(check, req, user);
  }
  return { req, user, params: await context.params };
}

/*
 * Both wrappers read cookies before their `try`. That read marks the route as
 * request-time, and during a build Next ends its prerender probe by rejecting it.
 * The rejection is Next's own signal, so it must pass through uncaught.
 */

/** A route that needs a signed-in member (guest accounts count). */
export function route<P = Record<string, never>>(handler: (ctx: AuthedCtx<P>) => Promise<Result> | Result) {
  return async (req: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    const jar = await cookies();
    try {
      const ctx = await open(req, context, jar);
      if (!ctx.user) throw signedOut();
      return respond(await handler(ctx as AuthedCtx<P>));
    } catch (err) {
      return fail(err);
    }
  };
}

/** A route that also works signed out. `ctx.user` may be null. */
export function publicRoute<P = Record<string, never>>(handler: (ctx: Ctx<P>) => Promise<Result> | Result) {
  return async (req: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    const jar = await cookies();
    try {
      return respond(await handler(await open(req, context, jar)));
    } catch (err) {
      return fail(err);
    }
  };
}

/**
 * Reads a request body as text, but stops as soon as it passes `maxBytes`. `req.text()` would
 * hold the whole body in memory first, however large, and the limit counts bytes, not
 * characters, so a body of multi-byte characters cannot slip past it.
 */
async function readCappedText(req: NextRequest, maxBytes: number): Promise<string> {
  const tooLarge = () => new ApiError(413, "invalid_request", "Request body is too large.");
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  if (!req.body) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Parses a JSON body of at most `maxBytes` bytes. Anything that is not a JSON object is a 400.
 * Refuses when the session or key of the request ended while the body was on its way (`recheck.ts`).
 */
export async function readJson(req: NextRequest, maxBytes = 256_000): Promise<Record<string, unknown>> {
  const text = await readCappedText(req, maxBytes);
  recheck(req);
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw badRequest("Send a JSON object.");
}

/** Reads a multipart form, with the same second look at the session or key as `readJson`. */
export async function readForm(req: NextRequest, maxBytes: number): Promise<FormData> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new ApiError(413, "invalid_request", "That file is too large.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Send the file as multipart form data.");
  }
  recheck(req);
  return form;
}

export function intParam(req: NextRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = req.nextUrl.searchParams.get(name);
  const n = raw == null ? fallback : Math.floor(Number(raw));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/* A small in-memory limiter against floods. Wrong passwords and codes are counted in `attempts.ts`. */
const buckets = ((globalThis as unknown as { __kineflareLimits?: Map<string, { n: number; reset: number }> }).__kineflareLimits ??= new Map());

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    return;
  }
  if (++b.n > max) throw new ApiError(429, "rate_limited", "Too many attempts. Wait a few minutes and try again.");
}

const LOOPBACK = /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/i;

/**
 * Who is asking, for rate limits. Behind a proxy the address comes from X-Forwarded-For. The
 * last entry is the one our own proxy wrote; earlier ones came from the client and could be
 * anything, so a client cannot dodge a limit by sending a new made-up address each time.
 * A public server runs behind a proxy that sets it (docs/production.md). On any other server
 * nobody vouches for the header, so it is not read and everyone shares one bucket.
 *
 * Where no proxy wrote the header, Next fills in the socket's own address. This machine is not
 * a visitor either: "local" means "we cannot tell people apart". Tries at a password or a code are
 * then not counted per visitor (`fromVisitor` in attempts.ts), so a guesser cannot use up
 * everybody's. The limits against floods (`rateLimit`) are shared by all there.
 */
export function clientKey(req: NextRequest): string {
  if (!isPublicDeployment()) return "local";
  const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const last = hops.at(-1);
  return !last || LOOPBACK.test(last) ? "local" : last;
}
