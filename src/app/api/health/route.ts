import { NextResponse } from "next/server";
import { get } from "@/server/db";
import { publicRoute } from "@/server/http";

/**
 * GET /api/health   For a load balancer, a container check or an uptime monitor.
 * `200 { "status": "ok" }` once the database answers. It says nothing about the setup.
 */
export const GET = publicRoute(() => {
  get("SELECT 1 AS ok");
  return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
});
