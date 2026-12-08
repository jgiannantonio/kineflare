import type { MetadataRoute } from "next";

/**
 * Crawlers may read the public pages (home, studios, community, profiles). They stay out of
 * the API and of pages that only make sense for a signed-in member.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/settings", "/wallet", "/library", "/notifications", "/developer", "/invite", "/canvas/board"],
    },
  };
}
