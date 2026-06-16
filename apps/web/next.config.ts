import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@qa-suite/core", "@qa-suite/tool-catalog"],
  typedRoutes: true,
  devIndicators: false,
  outputFileTracingRoot: path.resolve(process.cwd(), "../..")
};

export default nextConfig;
