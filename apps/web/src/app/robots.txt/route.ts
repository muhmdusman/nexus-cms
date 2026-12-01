import { listPublicRobots } from "@nexus-cms/content";
import { container } from "@/server/container";
import { buildAppRobotsTxt } from "@/lib/public-site";

export const dynamic = "force-dynamic";

/**
 * Application-wide robots.txt. App areas (/dashboard, /api, /preview, /auth) are never crawled. For each site:
 * noindex sites are disallowed entirely; otherwise the Allow/Disallow rules of the site's extra robots text are
 * prefixed with /s/{org}/{site} and a Sitemap line is added. All rules share one "User-agent: *" group, so per-site
 * user-agent groups are not supported (rules for specific crawlers are dropped; see siteRobotsRules).
 */
export async function GET(): Promise<Response> {
  const c = container();
  const sites = await listPublicRobots(c.db);
  return new Response(buildAppRobotsTxt(c.config.NEXUS_APP_URL, sites), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
