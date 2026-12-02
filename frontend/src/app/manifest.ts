import type { MetadataRoute } from "next";
import { DEFAULT_DESCRIPTION, SITE_NAME } from "@/lib/seo";

/**
 * Generates the Web App Manifest for EdBook.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — Education Management & Learning Platform`,
    short_name: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    start_url: "/",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#1B4370",
    icons: [
      {
        src: "/favicon.ico",
        sizes: "any",
        type: "image/x-icon",
      },
      {
        src: "/edbook-logo-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/edbook-logo.png",
        sizes: "256x256",
        type: "image/png",
      },
      {
        src: "/edbook-logo-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
