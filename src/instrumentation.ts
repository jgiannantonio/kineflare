/**
 * Runs once when the server starts. It wakes the job worker and the feature loops, so work
 * that was queued or running before a restart carries on without waiting for the first request.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // A server marked public (KINEFLARE_PUBLIC=1) refuses to start until it is safe to be public.
  if (process.env.NEXT_PHASE !== "phase-production-build") (await import("./server/config")).enforcePublicConfig();
  (await import("./server/account/handles")).replaceAddressHandles();
  const { ensureWorker } = await import("./server/worker");
  ensureWorker();

  // Each feature keeps its own loop. One that fails to start must not stop the others.
  const loops: [string, () => Promise<void>][] = [
    ["files", async () => (await import("./server/removals")).ensureRemovals()],
    ["expiry", async () => (await import("./server/expiry")).ensureExpiry()],
    ["webhooks", async () => (await import("./server/developer/webhooks")).ensureDispatcher()],
    ["cinema", async () => (await import("./server/cinema/batch")).pump()],
    ["super", async () => (await import("./server/super/loop")).ensureSuper()],
  ];
  for (const [name, start] of loops) {
    try {
      await start();
    } catch (err) {
      console.error(`[boot] ${name} loop did not start:`, err instanceof Error ? err.message : err);
    }
  }

  // Demo accounts and posts for a fresh install. Does nothing unless KINEFLARE_DEMO_SEED is 1 (or yes/true).
  try {
    (await import("./server/demo-seed")).ensureDemoSeed();
  } catch (err) {
    console.error("[boot] the demo content was not added:", err instanceof Error ? err.message : err);
  }
}
