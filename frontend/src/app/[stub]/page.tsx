import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { cache, type ReactElement } from "react";
import { PublicOrgPage } from "@/components/pages/public-org-page";
import { ACCESS_COOKIE, isExpired, REFRESH_COOKIE } from "@/lib/auth-tokens";
import { isValidOrgPageSlug } from "@/lib/org-page-slugs";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import type { OrgPage, OrgPageImageItem } from "@/types/domain";

function formatStubTitle(stub: string): string {
  return stub
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function getFirstImageUrl(items: OrgPageImageItem[]): string | undefined {
  const first = items[0];
  if (!first) return undefined;
  return typeof first === "string" ? first : first.url;
}

function buildFallbackDescription(page: OrgPage, orgName: string): string {
  const body =
    page.contentText && typeof page.contentText.body === "string"
      ? page.contentText.body.replace(/\s+/g, " ").trim()
      : "";
  if (body) {
    return body.length > 160 ? `${body.slice(0, 157).trimEnd()}...` : body;
  }
  const tagline = page.organisation?.tagline?.trim();
  if (tagline) {
    return `${orgName} — ${tagline}`;
  }
  return `Official page for ${orgName} on ${SITE_NAME}.`;
}

const fetchPublicOrgPage = cache(async (stub: string): Promise<OrgPage | null> => {
  if (!isValidOrgPageSlug(stub)) {
    return null;
  }
  const baseUrl = (process.env.BACKEND_API_URL ?? "http://localhost:3003/api").replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/public/organisations/org-page/${encodeURIComponent(stub)}`, {
    cache: "no-store",
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Failed to load organisation page (${response.status})`);
  }
  return (await response.json()) as OrgPage;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ stub: string }>;
}): Promise<Metadata> {
  const { stub } = await params;
  const page = await fetchPublicOrgPage(stub);
  if (!page) {
    return {
      title: "Page Not Found",
      robots: { index: false, follow: false },
    };
  }

  const orgName = page.organisation?.name?.trim() || formatStubTitle(page.stub);
  const tagline = page.organisation?.tagline?.trim();
  const title = page.seoMetadata?.title?.trim() || (tagline ? `${orgName} — ${tagline}` : orgName);
  const description = page.seoMetadata?.description?.trim() || buildFallbackDescription(page, orgName);
  const canonicalUrl = `${SITE_URL}/${page.stub}`;
  const ogImage =
    page.seoMetadata?.ogImage?.trim() ||
    getFirstImageUrl(page.bannerImages) ||
    page.organisation?.logo ||
    undefined;

  return {
    title,
    description,
    ...(page.seoMetadata?.keywords?.length ? { keywords: page.seoMetadata.keywords } : {}),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: "website",
      url: canonicalUrl,
      siteName: SITE_NAME,
      title,
      description,
      ...(ogImage ? { images: [{ url: ogImage, alt: orgName }] } : {}),
    },
    twitter: {
      card: ogImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ stub: string }>;
}): Promise<ReactElement> {
  const { stub } = await params;
  const [page, jar] = await Promise.all([fetchPublicOrgPage(stub), cookies()]);
  if (!page) {
    notFound();
  }

  const access = jar.get(ACCESS_COOKIE)?.value;
  const refresh = jar.get(REFRESH_COOKIE)?.value;
  const isLoggedIn = Boolean((access && !isExpired(access)) || refresh);

  const orgName = page.organisation?.name?.trim() || formatStubTitle(page.stub);
  const canonicalUrl = `${SITE_URL}/${page.stub}`;
  const primaryContact = page.contactDetails[0];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "EducationalOrganization",
    name: orgName,
    url: canonicalUrl,
    ...(page.organisation?.tagline ? { description: page.organisation.tagline } : {}),
    ...(page.organisation?.logo ? { logo: page.organisation.logo } : {}),
    ...(primaryContact?.phoneNumber ? { telephone: primaryContact.phoneNumber } : {}),
    ...(primaryContact?.email ? { email: primaryContact.email } : {}),
    ...(page.socialMedia.length > 0 ? { sameAs: page.socialMedia } : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicOrgPage page={page} isLoggedIn={isLoggedIn} />
    </>
  );
}
