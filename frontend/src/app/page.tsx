import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactElement } from "react";
import { LandingPage } from "@/components/pages/landing-page";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "@/lib/auth-server";
import {
  CONTACT_EMAIL,
  CONTACT_PHONE,
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  SITE_NAME,
  SITE_URL,
} from "@/lib/seo";

export const metadata: Metadata = {
  title: {
    absolute: DEFAULT_TITLE,
  },
  description: DEFAULT_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/edbook-logo.png`,
      email: CONTACT_EMAIL,
      contactPoint: [
        {
          "@type": "ContactPoint",
          telephone: `+91-${CONTACT_PHONE}`,
          email: CONTACT_EMAIL,
          contactType: "customer support",
        },
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      description: DEFAULT_DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#application`,
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web",
      description: DEFAULT_DESCRIPTION,
      provider: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export default async function HomePage(): Promise<ReactElement> {
  const jar = await cookies();
  const isAuthenticated = jar.has(ACCESS_COOKIE) || jar.has(REFRESH_COOKIE);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <LandingPage isAuthenticated={isAuthenticated} />
    </>
  );
}
