import "server-only";

import type { NextRequest } from "next/server";
import { SESSION_COOKIE, sessionAlive } from "./auth";

/**
 * Server-sent events for one signed-in browser.
 *
 * A stream lives longer than the request that opened it, so the session is looked up again before
 * every event and every few seconds. Once it has ended (signed out, a new password, suspended,
 * deleted) nothing more is sent and the stream closes. The look goes to the database, because
 * scripts/admin.mjs is another process.
 */

const CHECK_MS = 3000;

export interface LiveChannel {
  send(event: string, data: unknown): void;
  close(): void;
}

interface Options {
  /** Written before anything else, as is. */
  first: string;
  heartbeatMs: number;
  /** The server closes the stream after this long. EventSource then connects again by itself. */
  lifetimeMs: number;
  /** Starts sending. What it returns runs once, when the stream ends. */
  start(channel: LiveChannel): () => void;
}

export function sessionStream(req: NextRequest, { first, heartbeatMs, lifetimeMs, start }: Options): Response {
  const token = req.cookies.get(SESSION_COOKIE)?.value ?? "";
  const encoder = new TextEncoder();
  let close = () => {};

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      let stop: (() => void) | null = null;
      const timers: ReturnType<typeof setInterval>[] = [];

      close = () => {
        if (!open) return;
        open = false;
        timers.forEach(clearInterval);
        req.signal.removeEventListener("abort", close);
        stop?.();
        try {
          controller.close();
        } catch {
          /* already closed by the browser */
        }
      };
      /** Looks at the session, and closes the stream when it has ended or cannot be read. */
      const alive = () => {
        if (!open) return false;
        try {
          if (sessionAlive(token)) return true;
        } catch (err) {
          console.error("[stream]", err instanceof Error ? err.message : err);
        }
        close();
        return false;
      };
      const write = (text: string) => {
        if (!alive()) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      req.signal.addEventListener("abort", close);
      timers.push(
        setInterval(() => write(`: ping ${Date.now()}\n\n`), heartbeatMs),
        setInterval(alive, CHECK_MS),
        setTimeout(() => {
          send("bye", { reconnect: true });
          close();
        }, lifetimeMs),
      );
      write(first);
      const ended = start({ send, close: () => close() });
      if (open) stop = ended;
      else ended();
    },
    cancel() {
      close();
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
