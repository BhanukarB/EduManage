import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/**
 * Generates robots.txt rules for search engine crawlers.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/login"],
        disallow: [
          "/api/",
          "/dashboard/",
          "/classes/",
          "/branches/",
          "/staff/",
          "/members/",
          "/organisations/",
          "/academic-sessions/",
          "/subjects/",
          "/my-classes/",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
