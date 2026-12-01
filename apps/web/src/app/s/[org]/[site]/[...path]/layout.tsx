import { notFound, permanentRedirect, redirect } from "next/navigation";
import { resolvePath } from "@/components/site/data";
import { redirectTarget, siteBasePath } from "@/lib/public-site";

type Params = { org: string; site: string; path: string[] };

/**
 * Resolves the path before the page's loading boundary (`loading.tsx` wraps only the page), so missing pages answer
 * HTTP 404 and redirects answer with a redirect status instead of a streamed 200 with a meta refresh.
 *
 * Redirect status codes: Next.js only emits 307 (`redirect`) and 308 (`permanentRedirect`) from server components.
 * Stored 301 redirects are served as 308 and 302 as 307. Search engines treat 308 like 301 and 307 like 302, and the
 * 30x-7/8 codes additionally keep the request method, so the mapping is safe. Real 301/302 codes would need the
 * redirect lookup in proxy.ts (owned by the coordinator), which would add a database query to every request.
 */
export default async function EntryPathLayout({ children, params }: { children: React.ReactNode; params: Promise<Params> }) {
  const p = await params;
  const r = await resolvePath(p.org, p.site, p.path.join("/"));
  if (!r) notFound();
  if (r.kind === "redirect") {
    const target = redirectTarget(siteBasePath(p.org, p.site), r.destination, r.status);
    if (!target) notFound();
    if (target.permanent) permanentRedirect(target.location);
    redirect(target.location);
  }
  return children;
}
