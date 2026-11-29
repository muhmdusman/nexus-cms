import type { MetadataRoute } from "next";
import { container } from "@/server/container";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/s/", disallow: ["/dashboard", "/api", "/preview", "/auth"] }], host: container().config.NEXUS_APP_URL };
}
