import type { Metadata } from "next";
import { listEntries, listSiteMedia } from "@nexus-cms/content";
import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from "@nexus-cms/ui";
import { DeleteSiteForm, FooterForm, GeneralSettingsForm, NavigationForm, ReadingForm, ThemeForm } from "@/components/dashboard/settings-forms";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Settings" };

const SECTIONS = [
  { id: "general", label: "General" },
  { id: "navigation", label: "Navigation" },
  { id: "footer", label: "Footer" },
  { id: "theme", label: "Theme" },
  { id: "reading", label: "Home page" },
] as const;

export default async function SettingsPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { user, site } = await loadSite(siteId);
  const db = container().db;
  const [media, pages] = await Promise.all([
    listSiteMedia(db, user.id, site.id, { onlyReady: true, limit: 500 }),
    listEntries(db, user.id, { siteId: site.id, type: "page", status: "published", sort: "title", dir: "asc", pageSize: 100 }),
  ]);
  const s = site.settings;
  const mediaOptions = media.ok ? media.value.map((m) => ({ id: m.id, filename: m.filename })) : [];
  const pageOptions = pages.ok ? pages.value.items.map((p) => ({ id: p.id, title: p.title })) : [];
  const can = site.canManage;

  return (
    <div className="grid gap-8">
      <PageHeader
        title="Settings"
        description="Name, navigation, footer, theme and home page of this website."
        breadcrumbs={[{ label: site.name, href: `/dashboard/sites/${site.id}` }, { label: "Settings" }]}
      />
      <nav aria-label="Settings sections" className="-mt-2 flex flex-wrap gap-2 text-sm">
        {[...SECTIONS, ...(site.canDelete ? [{ id: "danger", label: "Danger zone" }] : [])].map((x) => (
          <a key={x.id} href={`#${x.id}`} className="rounded-full border border-border px-3 py-1 text-muted-fg hover:bg-muted hover:text-fg">
            {x.label}
          </a>
        ))}
      </nav>
      {!can ? <Alert tone="info">You can view these settings. Only website admins can change them.</Alert> : null}

      <Card id="general" className="scroll-mt-20">
        <CardHeader>
          <CardTitle as="h2">General</CardTitle>
        </CardHeader>
        <CardContent>
          <GeneralSettingsForm
            siteId={site.id}
            initial={{ name: site.name, description: s.description, logoMediaId: s.logoMediaId }}
            media={mediaOptions}
            canManage={can}
          />
        </CardContent>
      </Card>

      <Card id="navigation" className="scroll-mt-20">
        <CardHeader>
          <CardTitle as="h2">Navigation</CardTitle>
          <CardDescription>Links in the header of the public website, in this order.</CardDescription>
        </CardHeader>
        <CardContent>
          <NavigationForm siteId={site.id} initial={s.navigation} canManage={can} />
        </CardContent>
      </Card>

      <Card id="footer" className="scroll-mt-20">
        <CardHeader>
          <CardTitle as="h2">Footer</CardTitle>
        </CardHeader>
        <CardContent>
          <FooterForm siteId={site.id} initial={{ footerText: s.footerText, footerLinks: s.footerLinks }} canManage={can} />
        </CardContent>
      </Card>

      <Card id="theme" className="scroll-mt-20">
        <CardHeader>
          <CardTitle as="h2">Theme</CardTitle>
          <CardDescription>Colors and typography of the public website. Colors are checked for safe values.</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeForm siteId={site.id} initial={{ themeKey: s.themeKey, themeOverrides: s.themeOverrides }} canManage={can} />
        </CardContent>
      </Card>

      <Card id="reading" className="scroll-mt-20">
        <CardHeader>
          <CardTitle as="h2">Home page and listing</CardTitle>
        </CardHeader>
        <CardContent>
          <ReadingForm siteId={site.id} initial={{ homePageId: s.homePageId, postsPerPage: s.postsPerPage }} pages={pageOptions} canManage={can} />
        </CardContent>
      </Card>

      {site.canDelete ? (
        <Card id="danger" className="scroll-mt-20 border-danger/50">
          <CardHeader>
            <CardTitle as="h2" className="text-danger">
              Danger zone
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DeleteSiteForm siteId={site.id} slug={site.slug} name={site.name} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
