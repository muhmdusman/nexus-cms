import type { NextConfig } from "next";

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
