import { exportResponse, exportTicket } from "@/server/account/export";
import { rateLimit, readJson, route } from "@/server/http";

/** POST /api/account/export  { password }   Answers { url }: the download, open once for five minutes. Guests need no password. */
export const POST = route(async ({ req, user }) => {
  rateLimit(`account-export:${user.id}`, 30, 3_600_000);
  const body = await readJson(req);
  return { url: `/api/account/export?code=${await exportTicket(user, body.password)}` };
});

/** GET /api/account/export?code=…   A zip with data.json and every file. */
export const GET = route(({ req, user }) => exportResponse(user, req.nextUrl.searchParams.get("code") ?? ""));
