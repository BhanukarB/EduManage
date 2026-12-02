import type { MetadataRoute } from "next";
import { DEFAULT_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/seo";

/**
 * Generates the Web App Manifest for EdBook.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: `${SITE_NAME} — Education Management & Learning Platform`,
    short_name: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#1B4370",
    related_applications: [
      {
        platform: "webapp",
        url: `${SITE_URL.replace(/\/$/, "")}/manifest.webmanifest`,
      },
    ],
    icons: [
      {
        src: "/edbook-icon-maskable-192.png?v=12",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/edbook-icon-maskable-512.png?v=12",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/edbook-icon-maskable-192.png?v=12",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/edbook-icon-maskable-512.png?v=12",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
