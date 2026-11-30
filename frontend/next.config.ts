import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  logging: {
    fetches: {
      fullUrl: false,
    },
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
