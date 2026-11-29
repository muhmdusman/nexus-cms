-- Authoring permissions scoped to the entry being edited, public read functions for the published site,
-- and public-media marking at publish time.

-- ---------------------------------------------------------------------------
-- Entry-scoped edit check
-- ---------------------------------------------------------------------------
create function private.can_edit_entry(p_entry uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_entries e
    where e.id = p_entry
      and (private.has_permission(e.organization_id, e.site_id, 'content.update')
           or (e.created_by = private.current_user_id()
               and private.has_permission(e.organization_id, e.site_id, 'content.update_own')))
  )
$$;
grant execute on function private.can_edit_entry(uuid) to authenticated, anon, service_role;

-- A narrower SEO permission: editing metadata of entries one may edit. seo.manage keeps redirects and sitemap.
insert into public.permissions (key, description) values ('seo.edit', 'Edit SEO metadata of entries the user can edit');
insert into public.role_permissions (role_key, permission_key)
select r.key, 'seo.edit' from public.roles r
where r.key in ('SUPER_ADMIN', 'ORGANIZATION_ADMIN', 'SITE_ADMIN', 'EDITOR', 'AUTHOR', 'CONTRIBUTOR');

-- seo_metadata: write requires seo.edit (or seo.manage) AND the ability to edit that entry.
drop policy seo_metadata_insert on public.seo_metadata;
drop policy seo_metadata_update on public.seo_metadata;
drop policy seo_metadata_delete on public.seo_metadata;
create policy seo_metadata_insert on public.seo_metadata for insert to authenticated
  with check (private.can_edit_entry(entry_id)
              and (private.has_permission(organization_id, site_id, 'seo.edit') or private.has_permission(organization_id, site_id, 'seo.manage')));
create policy seo_metadata_update on public.seo_metadata for update to authenticated
  using (private.can_edit_entry(entry_id)
         and (private.has_permission(organization_id, site_id, 'seo.edit') or private.has_permission(organization_id, site_id, 'seo.manage')))
  with check (private.can_edit_entry(entry_id)
              and (private.has_permission(organization_id, site_id, 'seo.edit') or private.has_permission(organization_id, site_id, 'seo.manage')));
create policy seo_metadata_delete on public.seo_metadata for delete to authenticated
  using (private.can_edit_entry(entry_id)
         and (private.has_permission(organization_id, site_id, 'seo.edit') or private.has_permission(organization_id, site_id, 'seo.manage')));

-- media_usage: tied to entries the user can edit.
drop policy media_usage_insert on public.media_usage;
drop policy media_usage_update on public.media_usage;
drop policy media_usage_delete on public.media_usage;
create policy media_usage_insert on public.media_usage for insert to authenticated with check (private.can_edit_entry(entry_id));
create policy media_usage_update on public.media_usage for update to authenticated using (private.can_edit_entry(entry_id)) with check (private.can_edit_entry(entry_id));
create policy media_usage_delete on public.media_usage for delete to authenticated using (private.can_edit_entry(entry_id));

-- content_revisions: only for entries the user can edit (previously any site-level editor/author).
drop policy content_revisions_insert on public.content_revisions;
create policy content_revisions_insert on public.content_revisions for insert to authenticated
  with check (private.can_edit_entry(entry_id));

-- Public delivery: never expose original files, even for public assets.
drop policy media_variants_public on public.media_variants;
create policy media_variants_public on public.media_variants for select to anon
  using (variant <> 'original'
         and exists (select 1 from public.media_assets a where a.id = asset_id and a.is_public and a.status = 'READY'));

-- ---------------------------------------------------------------------------
-- publish_entry: freeze featured media into the snapshot, and mark referenced media public.
-- ---------------------------------------------------------------------------
create or replace function public.publish_entry(p_entry uuid, p_rendered_html text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.content_entries; v uuid; n int; seo jsonb;
begin
  select * into e from public.content_entries where id = p_entry for update;
  if not found then raise exception 'entry not found' using errcode = 'P0002'; end if;
  if not (private.has_permission(e.organization_id, e.site_id, 'content.publish')
          or (e.created_by = private.current_user_id() and private.has_permission(e.organization_id, e.site_id, 'content.publish_own'))) then
    raise exception 'insufficient permission to publish' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.media_usage u join public.media_assets a on a.id = u.asset_id
    where u.entry_id = p_entry and a.status <> 'READY'
  ) or exists (
    select 1 from public.media_assets a where a.id = e.featured_media_id and a.status <> 'READY'
  ) then
    raise exception 'entry references media that is not ready' using errcode = '55000';
  end if;
  select coalesce(max(version_number), 0) + 1 into n from public.content_versions where entry_id = p_entry;
  select to_jsonb(s) - 'id' - 'entry_id' - 'site_id' - 'organization_id' into seo
    from public.seo_metadata s where s.entry_id = p_entry;
  insert into public.content_versions
    (entry_id, site_id, organization_id, version_number, title, slug, fields, document, rendered_html, seo, published_by)
  values (e.id, e.site_id, e.organization_id, n, e.title, e.slug,
          e.fields || jsonb_build_object('featuredMediaId', e.featured_media_id),
          e.document, p_rendered_html, coalesce(seo, '{}'), private.current_user_id())
  returning id into v;
  perform set_config('nexus.publishing', 'on', true);
  update public.content_entries
    set status = 'published', published_version_id = v, published_at = coalesce(published_at, now()), scheduled_for = null
    where id = p_entry;
  perform set_config('nexus.publishing', 'off', true);
  -- Everything the published page references becomes publicly deliverable (variants only; never originals).
  update public.media_assets set is_public = true
    where status = 'READY' and not is_public
      and (id in (select asset_id from public.media_usage where entry_id = p_entry)
           or id = e.featured_media_id
           or id = (select og_image_media_id from public.seo_metadata where entry_id = p_entry));
  insert into public.audit_logs (organization_id, site_id, actor_id, action, resource_type, resource_id, metadata)
    values (e.organization_id, e.site_id, private.current_user_id(), 'content.publish', 'content_entry', p_entry::text, jsonb_build_object('version', n));
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Public reads for the published site. Anonymous callers get these functions, never the tables.
-- ---------------------------------------------------------------------------
create function public.get_public_site(p_org_slug text, p_site_slug text)
returns table (site_id uuid, name text, default_locale text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.default_locale
  from public.organizations o join public.sites s on s.organization_id = o.id
  where o.slug::text = lower(p_org_slug) and s.slug::text = lower(p_site_slug)
$$;

create function public.get_published_entry(p_org_slug text, p_site_slug text, p_type text, p_slug text, p_locale text default 'en')
returns table (entry_id uuid, site_name text, title text, slug text, fields jsonb, document jsonb, seo jsonb, published_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, s.name, v.title, v.slug, v.fields, v.document, v.seo, e.published_at, v.published_at
  from public.organizations o
  join public.sites s on s.organization_id = o.id
  join public.content_types ct on ct.site_id = s.id and ct.key = p_type
  join public.content_entries e on e.site_id = s.id and e.content_type_id = ct.id
  join public.content_versions v on v.id = e.published_version_id
  where o.slug::text = lower(p_org_slug) and s.slug::text = lower(p_site_slug)
    and e.status = 'published' and e.published_at <= now()
    and e.locale = p_locale and e.slug = p_slug
$$;

create function public.list_published_entries(p_org_slug text, p_site_slug text, p_type text, p_limit int default 20, p_offset int default 0)
returns table (entry_id uuid, title text, slug text, description text, featured_media_id uuid, published_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, v.title, v.slug, v.seo ->> 'meta_description', nullif(v.fields ->> 'featuredMediaId', '')::uuid, e.published_at
  from public.organizations o
  join public.sites s on s.organization_id = o.id
  join public.content_types ct on ct.site_id = s.id and ct.key = p_type
  join public.content_entries e on e.site_id = s.id and e.content_type_id = ct.id
  join public.content_versions v on v.id = e.published_version_id
  where o.slug::text = lower(p_org_slug) and s.slug::text = lower(p_site_slug)
    and e.status = 'published' and e.published_at <= now()
  order by e.published_at desc, e.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

revoke execute on function public.get_public_site(text, text), public.get_published_entry(text, text, text, text, text),
  public.list_published_entries(text, text, text, int, int) from public;
grant execute on function public.get_public_site(text, text), public.get_published_entry(text, text, text, text, text),
  public.list_published_entries(text, text, text, int, int) to anon, authenticated, service_role;
