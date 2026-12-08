import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/*
 * The Content Security Policy for pages. Kineflare loads nothing from other sites: fonts are
 * served from the app itself, media comes from /api/assets, and the browser only talks to
 * this server. Scripts keep 'unsafe-inline' because pages are partly prerendered (Cache
 * Components), and a prerendered shell cannot carry a per-request nonce; see
 * node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md.
 * Development adds 'unsafe-eval' (React's debugging) and the dev server's websocket.
 */
function csp(https: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/*
 * Sent with every response, pages and API alike. No Cross-Origin-Opener-Policy: the
 * Supercomputer's app-connection popup reports back through window.opener.
 */
const everywhere = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

/** True when the proxy in front says the visitor came over https. */
const overHttps = [{ type: "header" as const, key: "x-forwarded-proto", value: "https" }];

/*
 * Pages only. API routes answer JSON, and a stored file is served with a stricter policy of
 * its own (`sandbox; default-src 'none'`, see fileResponse in src/server/assets.ts).
 */
const PAGES = "/((?!api/|_next/static/|_next/image).*)";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Lets the dev server be opened by address as well as by name (walk-throughs use the address).
  allowedDevOrigins: ["127.0.0.1"],
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: everywhere },
      { source: PAGES, headers: [{ key: "Content-Security-Policy", value: csp(false) }] },
      // Behind an https proxy: keep visitors on https for a year, and upgrade any stray http
      // link. A later rule wins, so this replaces the policy above for https visitors.
      { source: PAGES, has: overHttps, headers: [{ key: "Content-Security-Policy", value: csp(true) }] },
      { source: "/:path*", has: overHttps, headers: [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] },
      // The sample pictures and brand files in public/ change only with a release.
      { source: "/media/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
      { source: "/brand/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
};

export default nextConfig;
