import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getContentType, listContentTypes } from "@nexus-cms/content";
import { Badge, PageHeader, buttonVariants } from "@nexus-cms/ui";
import { DeleteContentTypeButton } from "@/components/dashboard/delete-buttons";
import { TypeEditor, type FieldDefinitionValue } from "@/components/dashboard/type-editor";
import { container } from "@/server/container";
import { loadSite } from "@/server/site";

export const metadata: Metadata = { title: "Content type" };

export default async function ContentTypePage({ params }: { params: Promise<{ siteId: string; key: string }> }) {
  const { siteId, key } = await params;
  const { user, site } = await loadSite(siteId);
  const db = container().db;
  const [type, types] = await Promise.all([getContentType(db, user.id, site.id, decodeURIComponent(key)), listContentTypes(db, user.id, site.id)]);
  if (!type.ok) notFound();
  const t = type.value;

  return (
    <div className="grid gap-6">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {t.name}
            {t.isBuiltin ? <Badge>Built-in</Badge> : null}
          </span>
        }
        description={`${t.entryCount.toLocaleString("en")} ${t.entryCount === 1 ? "entry" : "entries"} · public address /${t.urlPrefix ? `${t.urlPrefix}/` : ""}entry-slug`}
        breadcrumbs={[
          { label: site.name, href: `/dashboard/sites/${site.id}` },
          { label: "Content types", href: `/dashboard/sites/${site.id}/types` },
          { label: t.name },
        ]}
        actions={
          <>
            <Link href={`/dashboard/sites/${site.id}/content?type=${encodeURIComponent(t.key)}`} className={buttonVariants("secondary")}>
              View entries
            </Link>
            {site.canManage && !t.isBuiltin ? (
              <DeleteContentTypeButton siteId={site.id} typeKey={t.key} name={t.name} redirectTo={`/dashboard/sites/${site.id}/types`} />
            ) : null}
          </>
        }
      />
      <TypeEditor
        key={`${t.key}-${t.fields.length}`}
        siteId={site.id}
        mode="edit"
        canManage={site.canManage}
        initial={{
          key: t.key,
          name: t.name,
          description: t.description,
          urlPrefix: t.urlPrefix,
          hasBody: t.hasBody,
          isBuiltin: t.isBuiltin,
          fields: t.fields as FieldDefinitionValue[],
        }}
        targetTypes={types.ok ? types.value.map((x) => ({ key: x.key, name: x.name })) : []}
      />
    </div>
  );
}
