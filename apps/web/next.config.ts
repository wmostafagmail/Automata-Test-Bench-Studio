import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@qa-suite/core", "@qa-suite/tool-catalog"],
  typedRoutes: true,
  outputFileTracingRoot: path.resolve(process.cwd(), "../..")
};

export default nextConfig;
