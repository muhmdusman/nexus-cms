import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// The repository keeps one .env at its root (see .env.example). Next only reads .env from the app directory,
// so load the root file too. Variables already set in the environment (Docker, CI, production) win.
loadEnvConfig(resolve(process.cwd(), "../.."));

const config: NextConfig = {
  // Workspace packages are shipped as TypeScript source.
  transpilePackages: [
    "@nexus-cms/core",
    "@nexus-cms/runtime",
    "@nexus-cms/content",
    "@nexus-cms/editor",
    "@nexus-cms/media",
    "@nexus-cms/seo",
    "@nexus-cms/adapter-postgres",
    "@nexus-cms/adapter-s3",
    "@nexus-cms/adapter-smtp",
    "@nexus-cms/adapter-oidc",
    "@nexus-cms/ui",
    "@nexus-cms/blocks",
    "@nexus-cms/themes",
    "@nexus-cms/sdk",
  ],
  // Native or driver packages stay external instead of being bundled.
  serverExternalPackages: ["pg", "sharp"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
