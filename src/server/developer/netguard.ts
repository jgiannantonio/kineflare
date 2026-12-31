import "server-only";

import dns from "node:dns";
import net from "node:net";

/**
 * Webhook URLs are fetched by the server, so they must not reach the server's own
 * network. Only https is allowed, and every address the host resolves to must be
 * public. The check runs again at send time inside the socket's own DNS lookup, so a
 * host that changes its answer after we checked it is still refused.
 *
 * `http://127.0.0.1:<port>` is allowed only when KINEFLARE_ALLOW_LOCAL_WEBHOOKS=1 (tests).
 */

export const localWebhooksAllowed = () => process.env.KINEFLARE_ALLOW_LOCAL_WEBHOOKS === "1";

function v4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/**
 * True for loopback, private, link-local, shared, multicast and reserved addresses.
 *
 * Public IPv6 addresses all come from 2000::/3, so anything else is refused without naming
 * each range: loopback, unique local (fc00::/7), link-local (fe80::/10), the older site-local
 * (fec0::/10), multicast, and the forms that carry an IPv4 address (::a.b.c.d, NAT64).
 * The blocks refused inside 2000::/3 are the ones that are not public hosts.
 */
export function isPrivateAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return v4Private(ip);
  if (kind !== 6) return true;
  const low = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(low);
  if (mapped) return v4Private(mapped[1]);
  // An empty group is where "::" stands for zeros.
  const [first, second] = low.split(":").map((group) => parseInt(group || "0", 16));
  return (
    (first & 0xe000) !== 0x2000 ||
    first === 0x2002 || // 6to4 carries an IPv4 address, which can be a private one
    (first === 0x2001 && second < 0x200) || // 2001::/23: Teredo (IPv4 again) and protocol use
    (first === 0x2001 && second === 0xdb8) || // documentation
    (first === 0x3fff && second < 0x1000) // documentation
  );
}

export class UrlRefused extends Error {}

/** True when this exact URL is the test-only local exception. */
export function isAllowedLocal(url: URL): boolean {
  return localWebhooksAllowed() && url.protocol === "http:" && url.hostname === "127.0.0.1";
}

/** Parses and checks the shape of a webhook URL. Throws UrlRefused with a member-facing message. */
export function parseWebhookUrl(raw: unknown): URL {
  if (typeof raw !== "string" || raw.length > 2000) throw new UrlRefused("Enter the endpoint URL.");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UrlRefused("That is not a valid URL.");
  }
  if (url.username || url.password) throw new UrlRefused("Leave the user name and password out of the URL.");
  if (isAllowedLocal(url)) return url;
  if (url.protocol !== "https:") throw new UrlRefused("The endpoint must use https.");
  if (url.port && url.port !== "443" && Number(url.port) < 1024) throw new UrlRefused("Use port 443 or a port above 1023.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new UrlRefused("The endpoint must be on the public internet.");
  }
  if (net.isIP(host) && isPrivateAddress(host)) throw new UrlRefused("The endpoint must be on the public internet.");
  return url;
}

/** Resolves the host and refuses it if any address is private. */
export async function checkResolves(url: URL): Promise<void> {
  if (isAllowedLocal(url)) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addrs: { address: string }[];
  try {
    addrs = net.isIP(host) ? [{ address: host }] : await dns.promises.lookup(host, { all: true });
  } catch {
    throw new UrlRefused("We could not find that host.");
  }
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) throw new UrlRefused("The endpoint must be on the public internet.");
}

/** A `lookup` for http(s).request that refuses private answers at connect time. */
export function guardedLookup(allowLocal: boolean): net.LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      const list = addresses as unknown as dns.LookupAddress[];
      const bad = !allowLocal && list.some((a) => isPrivateAddress(a.address));
      if (bad || list.length === 0) return callback(new UrlRefused("Refused a private address."), "", 0);
      if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}
