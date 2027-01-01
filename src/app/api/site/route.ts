import { contactEmail, mailOn, publishingOn, signupMode } from "@/server/config";
import { tregMode } from "@/server/treg";
import { publicRoute } from "@/server/http";
import { serviceMode } from "@/server/super/config";

/**
 * GET /api/site  How this server is run, for the screens: a button that the server would
 * refuse is not drawn. The server decides either way; this only keeps the screens honest.
 */
export const GET = publicRoute(() => ({
  publishing: publishingOn(),
  signup: signupMode(),
  contact: contactEmail(),
  mail: mailOn(),
  demo: tregMode() === "mock",
  superDemo: (["llm", "computer", "connectors"] as const).every((s) => serviceMode(s) === "mock"),
}));
