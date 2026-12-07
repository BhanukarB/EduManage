import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

export const revalidate = 300;

interface PublicOrgPageStubItem {
  stub: string;
  updatedAt: string;
}

async function fetchPublicOrgPageStubs(): Promise<PublicOrgPageStubItem[]> {
  const baseUrl = (process.env.BACKEND_API_URL ?? "http://localhost:3003/api").replace(/\/+$/, "");
  try {
    const response = await fetch(`${baseUrl}/public/organisations/org-pages/stubs`, {
      next: { revalidate: 300 },
    });
    if (!response.ok) {
      return [];
    }
    const data = (await response.json()) as PublicOrgPageStubItem[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/**
 * Generates the XML sitemap for public EdBook routes and published organisation pages.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = new Date();
  const orgStubs = await fetchPublicOrgPageStubs();

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/`,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${SITE_URL}/legal/privacy`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${SITE_URL}/legal/terms`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${SITE_URL}/login`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];

  const orgEntries: MetadataRoute.Sitemap = orgStubs.map((item) => ({
    url: `${SITE_URL}/${encodeURIComponent(item.stub)}`,
    lastModified: item.updatedAt ? new Date(item.updatedAt) : lastModified,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticEntries, ...orgEntries];
}
