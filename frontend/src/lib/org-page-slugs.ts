export const RESERVED_ORG_PAGE_SLUGS = new Set<string>([
  "api",
  "auth",
  "login",
  "logout",
  "register",
  "signup",
  "dashboard",
  "my-classes",
  "my_classes",
  "academic-sessions",
  "academic_sessions",
  "classes",
  "org-page",
  "org_page",
  "role-manager",
  "role_manager",
  "organisations",
  "organizations",
  "subjects",
  "members",
  "staff",
  "branches",
  "admin",
  "public",
  "settings",
  "profile",
  "docs",
  "health",
  "sitemap",
  "sitemap.xml",
  "robots",
  "robots.txt",
  "manifest",
  "manifest.webmanifest",
  "favicon.ico",
  "opengraph-image",
  "_next",
  "static",
  "assets",
]);

export const ORG_PAGE_SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,62}[a-z0-9]$/;

export function isValidOrgPageSlug(slug: string): boolean {
  const normalized = slug.trim().toLowerCase();
  return ORG_PAGE_SLUG_REGEX.test(normalized) && !RESERVED_ORG_PAGE_SLUGS.has(normalized);
}
