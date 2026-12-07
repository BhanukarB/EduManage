import type { NextConfig } from "next";

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

const rootEnv = resolve(process.cwd(), "../.env");
if (existsSync(rootEnv)) {
  for (const [name, value] of Object.entries(parseEnv(readFileSync(rootEnv, "utf8")))) {
    if (name === "AI_SERVICE_URL" || name.startsWith("NEXT_PUBLIC_FIREBASE_")) process.env[name] ??= value;
  }
}

const nextConfig: NextConfig = {
  output: "standalone",
  compress: true,
  poweredByHeader: false,
  devIndicators: false,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 31536000,
  },
  experimental: {
    inlineCss: true,
    optimizePackageImports: ["@mui/material", "@mui/icons-material", "@mui/x-date-pickers"],
  },
  logging: false,
  async headers() {
    return [
      {
        source: "/favicon.ico",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/:path*.(svg|jpg|jpeg|png|webp|avif|ico|woff2)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/dashboard/branch/classes", destination: "/classes", permanent: false },
      { source: "/dashboard/branch/staff", destination: "/staff", permanent: false },
      { source: "/dashboard/branch/classes/:classId", destination: "/classes/:classId", permanent: false },
      { source: "/dashboard/branch/:branchId/classes", destination: "/classes", permanent: false },
      { source: "/dashboard/branch/:branchId/classes/:classId", destination: "/classes/:classId", permanent: false },
      { source: "/dashboard/branch/:branchId", has: [{ type: "query", key: "view", value: "staff" }], destination: "/branches/:branchId?view=staff", permanent: false },
      { source: "/dashboard/branch/:branchId", destination: "/branches/:branchId", permanent: false },
    ];
  },
};

export default nextConfig;
