import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  logging: {
    fetches: {
      fullUrl: false,
    },
  },
};

export default nextConfig;
