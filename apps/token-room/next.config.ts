import type { NextConfig } from "next";

const config: NextConfig = {
  // @long-tail/core ships TypeScript source; Next compiles it.
  transpilePackages: ["@long-tail/core"],
  // Reports are files read at request time; ship them with the server functions.
  outputFileTracingIncludes: { "/**": ["./reports/**/*"] },
  // Only scripts/check-server-boundary.ts sets this, to build into a throwaway directory.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default config;
