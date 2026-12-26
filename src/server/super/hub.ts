import "server-only";

import type { NextRequest } from "next/server";
import { sessionStream, type LiveChannel } from "../stream";

/**
 * One Server-Sent Events stream per member. Everything the screens need to stay live
 * (row upserts, chat changes, computer state) goes through `publish`.
 */

const MAX_STREAMS = 4; // tabs per member; the oldest is closed past this

const subs: Map<string, LiveChannel[]> = ((globalThis as unknown as { __superHub?: Map<string, LiveChannel[]> }).__superHub ??= new Map());

export function publish(userId: string, event: string, data: unknown) {
  for (const s of subs.get(userId) ?? []) s.send(event, data);
}

export function openStream(req: NextRequest, userId: string, lifetimeMs: number): Response {
  return sessionStream(req, {
    // Padding gets the first event past buffers that hold small responses back.
    first: `: ${" ".repeat(1024)}\n\n`,
    heartbeatMs: 20_000,
    lifetimeMs,
    start(channel) {
      const list = [...(subs.get(userId) ?? []), channel];
      subs.set(userId, list);
      for (const old of list.slice(0, -MAX_STREAMS)) old.close();
      channel.send("ready", { at: Date.now() });
      return () => {
        const left = (subs.get(userId) ?? []).filter((s) => s !== channel);
        if (left.length) subs.set(userId, left);
        else subs.delete(userId);
      };
    },
  });
}
