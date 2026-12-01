import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { API_SCOPES, listApiKeys, listWebhooks, WEBHOOK_EVENTS } from "@nexus-cms/content";
import { Alert, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from "@nexus-cms/ui";
import { ApiKeysPanel } from "@/components/developers/api-keys-panel";
import { WebhooksPanel } from "@/components/developers/webhooks-panel";
import { CopyButton } from "@/components/media/copy-button";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Developers" };

export default async function DevelopersPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId, `/dashboard/sites/${siteId}/developers`);
  const c = container();
  const [keys, hooks] = await Promise.all([listApiKeys(c.db, user.id, siteId), listWebhooks(c.db, user.id, siteId)]);
  const apiBase = `${c.config.NEXUS_APP_URL.replace(/\/$/, "")}/api/v1`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Developers"
        description="API keys and webhooks for integrating this site with your own code."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${siteId}` }, { label: "Developers" }]}
        actions={
          <a href="/api/v1/openapi.json" target="_blank" rel="noopener" className={buttonVariants("secondary", "sm")}>
            <BookOpen aria-hidden /> OpenAPI specification
          </a>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle as="h2">Connection details</CardTitle>
          <CardDescription>Use these with any HTTP client or the NEXUS SDK.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div className="grid gap-1">
              <dt className="text-muted-fg">API base URL</dt>
              <dd className="flex items-center gap-2">
                <code className="truncate font-mono text-xs text-fg">{apiBase}</code>
                <CopyButton value={apiBase} variant="ghost" label="Copy URL" />
              </dd>
            </div>
            <div className="grid gap-1">
              <dt className="text-muted-fg">Site ID</dt>
              <dd className="flex items-center gap-2">
                <code className="truncate font-mono text-xs text-fg">{site.id}</code>
                <CopyButton value={site.id} variant="ghost" label="Copy ID" />
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <section aria-labelledby="api-keys-heading">
        <Card>
          <CardHeader>
            <CardTitle as="h2" id="api-keys-heading">
              API keys
            </CardTitle>
          </CardHeader>
          <CardContent>
            {keys.ok ? (
              <ApiKeysPanel siteId={siteId} keys={keys.value.keys} canManage={keys.value.canManage} scopes={API_SCOPES} />
            ) : (
              <Alert tone="danger" title="Could not load API keys">
                {keys.error.message}
              </Alert>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="webhooks-heading">
        <Card>
          <CardHeader>
            <CardTitle as="h2" id="webhooks-heading">
              Webhooks
            </CardTitle>
          </CardHeader>
          <CardContent>
            {hooks.ok ? (
              <WebhooksPanel
                siteId={siteId}
                items={hooks.value.items}
                canManage={hooks.value.canManage}
                events={WEBHOOK_EVENTS}
                allowInsecure={c.webhookPolicy.allowInsecure}
              />
            ) : (
              <Alert tone="danger" title="Could not load webhooks">
                {hooks.error.message}
              </Alert>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
