import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Year of the build, for the copyright line (the pages are prerendered).
  env: { BUILD_YEAR: String(new Date().getFullYear()) },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
