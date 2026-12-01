-- CMS content model: routing, taxonomy, workflow, scheduling, revisions, site settings, redirects,
-- media kinds, API keys, webhooks, rate limits and audit helpers.

-- ===========================================================================
-- Content types: routing and field definitions
-- ===========================================================================
alter table public.content_types
  add column url_prefix text not null default '' check (url_prefix ~ '^([a-z0-9]+(-[a-z0-9]+)*)?$'),
  add column has_body boolean not null default true,
  add column sort_order int not null default 100,
  add constraint content_types_reserved_prefix check (url_prefix not in ('api', 'assets', 'dashboard', 'preview', 'sitemap', 'robots', 'feed', 'search', '_next'));
create unique index content_types_prefix_unique on public.content_types (site_id, url_prefix) where url_prefix <> '';

-- Built-in field definitions. Reference fields are stored as content_relationships (relation = field key).
create function private.builtin_type_fields(p_key text) returns jsonb
language sql immutable as $$
  select case p_key
    when 'post' then '[
      {"key":"categories","label":"Categories","type":"reference","to":"category","multiple":true},
      {"key":"tags","label":"Tags","type":"reference","to":"tag","multiple":true},
      {"key":"authors","label":"Authors","type":"reference","to":"author","multiple":true}
    ]'::jsonb
    when 'author' then '[
      {"key":"role","label":"Role or job title","type":"text","maxLength":120},
      {"key":"avatar","label":"Photo","type":"media"},
      {"key":"website","label":"Website","type":"url"}
    ]'::jsonb
    when 'category' then '[{"key":"description","label":"Description","type":"textarea","maxLength":500}]'::jsonb
    when 'tag' then '[{"key":"description","label":"Description","type":"textarea","maxLength":500}]'::jsonb
    else '[]'::jsonb end
$$;

create function private.apply_builtin_type_defaults(p_site uuid) returns void
language sql security definer set search_path = '' as $$
  update public.content_types t set
    url_prefix = case t.key when 'author' then 'author' when 'category' then 'category' when 'tag' then 'tag' else '' end,
    has_body = t.key not in ('category', 'tag'),
    sort_order = case t.key when 'post' then 10 when 'page' then 20 when 'landing_page' then 30 when 'category' then 40 when 'tag' then 50 when 'author' then 60 else 100 end,
    name = case t.key when 'post' then 'Posts' when 'page' then 'Pages' when 'landing_page' then 'Landing pages' when 'author' then 'Authors' when 'category' then 'Categories' when 'tag' then 'Tags' else t.name end,
    fields = private.builtin_type_fields(t.key)
  where t.site_id = p_site and t.is_builtin;
$$;

select private.apply_builtin_type_defaults(id) from public.sites;

-- create_site also applies the defaults and default site settings.
create or replace function public.create_site(p_organization uuid, p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  if not private.has_permission(p_organization, null, 'site.create') then
    raise exception 'insufficient permission' using errcode = '42501';
  end if;
  insert into public.sites (organization_id, name, slug, created_by)
    values (p_organization, p_name, p_slug, private.current_user_id()) returning id into s;
  insert into public.site_settings (site_id, organization_id, settings) values (s, p_organization, jsonb_build_object(
    'description', '', 'themeKey', 'default', 'navigation', '[]'::jsonb, 'footerText', '',
    'seo', jsonb_build_object('titleTemplate', '%s | ' || p_name, 'defaultDescription', '', 'noindexSite', false, 'robotsExtra', '')));
  insert into public.sitemap_settings (site_id, organization_id, include_types) values (s, p_organization, array['post', 'page', 'landing_page', 'category', 'tag', 'author']);
  insert into public.content_types (site_id, organization_id, key, name, is_builtin) values
    (s, p_organization, 'post', 'Posts', true),
    (s, p_organization, 'page', 'Pages', true),
    (s, p_organization, 'landing_page', 'Landing pages', true),
    (s, p_organization, 'author', 'Authors', true),
    (s, p_organization, 'category', 'Categories', true),
    (s, p_organization, 'tag', 'Tags', true);
  perform private.apply_builtin_type_defaults(s);
  insert into public.audit_logs (organization_id, site_id, actor_id, action, resource_type, resource_id)
    values (p_organization, s, private.current_user_id(), 'site.create', 'site', s::text);
  return s;
end $$;

-- Built-in types cannot be renamed into a different key or deleted.
create function private.protect_builtin_types() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and old.is_builtin and exists (select 1 from public.sites where id = old.site_id) then
    raise exception 'built-in content types cannot be deleted' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.is_builtin and (new.key <> old.key or new.is_builtin <> old.is_builtin) then
    raise exception 'built-in content types cannot change key' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger content_types_protect_builtin before update or delete on public.content_types
  for each row execute function private.protect_builtin_types();

-- ===========================================================================
-- Entries: route prefix, summary, review workflow, scheduled unpublish
-- ===========================================================================
alter table public.content_entries
  add column route_prefix text not null default '',
  add column summary text check (char_length(summary) <= 1000),
  add column review_status text not null default 'none' check (review_status in ('none', 'pending', 'changes_requested')),
  add column review_note text check (char_length(review_note) <= 2000),
  add column review_requested_at timestamptz,
  add column review_requested_by uuid references public.users (id) on delete set null,
  add column last_edited_by uuid references public.users (id) on delete set null;

create function private.set_entry_route_prefix() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select url_prefix into new.route_prefix from public.content_types where id = new.content_type_id;
  return new;
end $$;
create trigger content_entries_route_prefix before insert or update of content_type_id on public.content_entries
  for each row execute function private.set_entry_route_prefix();
update public.content_entries e set route_prefix = t.url_prefix from public.content_types t where t.id = e.content_type_id;

create function private.cascade_type_prefix() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.url_prefix is distinct from old.url_prefix then
    update public.content_entries set route_prefix = new.url_prefix where content_type_id = new.id;
  end if;
  return new;
end $$;
create trigger content_types_cascade_prefix after update of url_prefix on public.content_types
  for each row execute function private.cascade_type_prefix();

-- One public address per entry: types sharing a prefix (posts and pages share the root) share a namespace.
create unique index content_entries_route_unique on public.content_entries (site_id, locale, route_prefix, slug);
create index content_entries_review_idx on public.content_entries (site_id, review_status) where review_status = 'pending';
create index content_entries_site_updated_idx on public.content_entries (site_id, updated_at desc);

create function private.entry_path(p_prefix text, p_slug text) returns text
language sql immutable as $$
  select '/' || case when coalesce(p_prefix, '') = '' then '' else p_prefix || '/' end || p_slug
$$;

alter table public.content_revisions add column summary text;
alter table public.content_versions add column path text, add column type_key text;
create index content_versions_site_path_idx on public.content_versions (site_id, path);
update public.content_versions v set path = private.entry_path(e.route_prefix, v.slug), type_key = t.key
  from public.content_entries e join public.content_types t on t.id = e.content_type_id where e.id = v.entry_id;

create function private.can_publish_entry(p_entry uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_entries e
    where e.id = p_entry
      and (private.has_permission(e.organization_id, e.site_id, 'content.publish')
           or (e.created_by = private.current_user_id() and private.has_permission(e.organization_id, e.site_id, 'content.publish_own')))
  )
$$;
grant execute on function private.can_publish_entry(uuid) to authenticated, anon, service_role;

-- Review rules: anyone who can edit may request a review; only people who can publish may request changes.
create function private.enforce_review_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.current_user_id() is null then return new; end if;
  if new.review_status = 'changes_requested' and old.review_status is distinct from 'changes_requested'
     and not private.can_publish_entry(new.id) then
    raise exception 'only reviewers who can publish may request changes' using errcode = '42501';
  end if;
  if new.status = 'archived' and old.status <> 'archived'
     and not private.has_permission(new.organization_id, new.site_id, 'content.delete')
     and not (new.created_by = private.current_user_id() and old.status <> 'published') then
    raise exception 'insufficient permission to archive' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger content_entries_review_rules before update on public.content_entries
  for each row execute function private.enforce_review_rules();

-- Scheduling: rows in publishing_schedules are pending intents. Writers need publish rights on the entry.
drop policy publishing_schedules_insert on public.publishing_schedules;
drop policy publishing_schedules_update on public.publishing_schedules;
drop policy publishing_schedules_delete on public.publishing_schedules;
create policy publishing_schedules_insert on public.publishing_schedules for insert to authenticated
  with check (private.can_publish_entry(entry_id) and created_by = (select private.current_user_id()));
create policy publishing_schedules_update on public.publishing_schedules for update to authenticated
  using (private.can_publish_entry(entry_id)) with check (private.can_publish_entry(entry_id));
create policy publishing_schedules_delete on public.publishing_schedules for delete to authenticated
  using (private.can_publish_entry(entry_id));
create unique index publishing_schedules_one_pending on public.publishing_schedules (entry_id, action) where status = 'queued';

-- ===========================================================================
-- publish_entry: snapshot summary, relations and the public path; redirect when the path changes
-- ===========================================================================
create or replace function public.publish_entry(p_entry uuid, p_rendered_html text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  e public.content_entries; v uuid; n int; seo jsonb; rels jsonb; type_key text;
  new_path text; old_path text;
begin
  select * into e from public.content_entries where id = p_entry for update;
  if not found then raise exception 'entry not found' using errcode = 'P0002'; end if;
  if not private.can_publish_entry(p_entry) then
    raise exception 'insufficient permission to publish' using errcode = '42501';
  end if;
  if e.status = 'archived' then raise exception 'archived entries cannot be published' using errcode = '55000'; end if;
  if e.slug = '' then raise exception 'entry needs a slug before publishing' using errcode = '23514'; end if;
  if exists (
    select 1 from public.media_usage u join public.media_assets a on a.id = u.asset_id
    where u.entry_id = p_entry and a.status <> 'READY'
  ) or exists (
    select 1 from public.media_assets a where a.id = e.featured_media_id and a.status <> 'READY'
  ) then
    raise exception 'entry references media that is not ready' using errcode = '55000';
  end if;

  select key into type_key from public.content_types where id = e.content_type_id;
  select coalesce(max(version_number), 0) + 1 into n from public.content_versions where entry_id = p_entry;
  select to_jsonb(s) - 'id' - 'entry_id' - 'site_id' - 'organization_id' into seo from public.seo_metadata s where s.entry_id = p_entry;
  select coalesce(jsonb_object_agg(relation, ids), '{}'::jsonb) into rels from (
    select r.relation, jsonb_agg(r.to_entry_id order by r.position, r.created_at) as ids
    from public.content_relationships r where r.from_entry_id = p_entry group by r.relation
  ) x;
  new_path := private.entry_path(e.route_prefix, e.slug);
  select v2.path into old_path from public.content_versions v2 where v2.id = e.published_version_id;
  -- Another live entry may still be published at this address (its draft moved but was not republished).
  if exists (
    select 1 from public.content_entries o join public.content_versions ov on ov.id = o.published_version_id
    where o.site_id = e.site_id and o.id <> e.id and o.status = 'published' and o.locale = e.locale and ov.path = new_path
  ) then
    raise exception 'another published entry is live at %', new_path using errcode = '23505';
  end if;

  insert into public.content_versions
    (entry_id, site_id, organization_id, version_number, title, slug, path, type_key, fields, document, rendered_html, seo, published_by)
  values (e.id, e.site_id, e.organization_id, n, e.title, e.slug, new_path, type_key,
          e.fields || jsonb_build_object('featuredMediaId', e.featured_media_id, 'summary', e.summary, 'relations', rels),
          e.document, p_rendered_html, coalesce(seo, '{}'), private.current_user_id())
  returning id into v;

  perform set_config('nexus.publishing', 'on', true);
  update public.content_entries
    set status = 'published', published_version_id = v, published_at = coalesce(published_at, now()), scheduled_for = null,
        review_status = 'none', review_note = null
    where id = p_entry;
  perform set_config('nexus.publishing', 'off', true);

  -- The public address changed: keep the old one working, and never leave a redirect pointing at itself.
  delete from public.redirects where site_id = e.site_id and source_path = new_path;
  if old_path is not null and old_path <> new_path then
    insert into public.redirects (site_id, organization_id, source_path, destination, type)
      values (e.site_id, e.organization_id, old_path, new_path, '301')
      on conflict (site_id, source_path) do update set destination = excluded.destination, type = '301', is_active = true;
    update public.redirects set destination = new_path where site_id = e.site_id and destination = old_path;
  end if;

  update public.media_assets set is_public = true
    where status = 'READY' and not is_public
      and (id in (select asset_id from public.media_usage where entry_id = p_entry)
           or id = e.featured_media_id
           or id = (select og_image_media_id from public.seo_metadata where entry_id = p_entry));
  -- Media inside reusable blocks that this entry embeds is shown on the public page too.
  update public.media_assets a set is_public = true
    from public.content_blocks b
    where a.site_id = e.site_id and b.site_id = e.site_id and a.status = 'READY' and not a.is_public
      and b.id::text in (select jsonb_path_query(coalesce(e.document, '{}'::jsonb), 'lax $.**.blockId') #>> '{}')
      and b.data::text like '%' || a.id::text || '%';
  delete from public.publishing_schedules where entry_id = p_entry and action = 'publish' and status = 'queued';
  insert into public.audit_logs (organization_id, site_id, actor_id, action, resource_type, resource_id, metadata)
    values (e.organization_id, e.site_id, private.current_user_id(), 'content.publish', 'content_entry', p_entry::text, jsonb_build_object('version', n, 'path', new_path));
  return v;
end $$;

-- ===========================================================================
-- Public reads (anon): site info, entries by path, listings, taxonomy, redirects, sitemap, reusable blocks
-- ===========================================================================
create function public.get_public_site_info(p_org_slug text, p_site_slug text)
returns table (site_id uuid, organization_id uuid, name text, organization_name text, default_locale text, settings jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, o.id, s.name, o.name, s.default_locale, coalesce(ss.settings, '{}'::jsonb)
  from public.organizations o join public.sites s on s.organization_id = o.id
  left join public.site_settings ss on ss.site_id = s.id
  where o.slug::text = lower(p_org_slug) and s.slug::text = lower(p_site_slug)
$$;

create function private.public_site_id(p_org_slug text, p_site_slug text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.organizations o join public.sites s on s.organization_id = o.id
  where o.slug::text = lower(p_org_slug) and s.slug::text = lower(p_site_slug)
$$;

create function public.get_published_by_path(p_org_slug text, p_site_slug text, p_prefix text, p_slug text, p_locale text default 'en')
returns table (entry_id uuid, type_key text, type_name text, has_body boolean, title text, slug text, path text, fields jsonb, document jsonb, seo jsonb, published_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, t.key, t.name, t.has_body, v.title, v.slug, v.path, v.fields, v.document, v.seo, e.published_at, v.published_at
  from public.content_entries e
  join public.content_types t on t.id = e.content_type_id
  join public.content_versions v on v.id = e.published_version_id
  where e.site_id = private.public_site_id(p_org_slug, p_site_slug)
    and e.status = 'published' and e.published_at <= now()
    and e.locale = p_locale and v.path = private.entry_path(coalesce(p_prefix, ''), p_slug)
  order by v.published_at desc
  limit 1
$$;

create function public.list_published(
  p_org_slug text, p_site_slug text, p_type text default null, p_relation text default null, p_target uuid default null,
  p_limit int default 20, p_offset int default 0)
returns table (entry_id uuid, type_key text, title text, slug text, path text, summary text, description text, featured_media_id uuid, published_at timestamptz, updated_at timestamptz, total bigint)
language sql stable security definer set search_path = '' as $$
  select e.id, t.key, v.title, v.slug, v.path, v.fields ->> 'summary', v.seo ->> 'meta_description',
         nullif(v.fields ->> 'featuredMediaId', '')::uuid, e.published_at, v.published_at, count(*) over ()
  from public.content_entries e
  join public.content_types t on t.id = e.content_type_id
  join public.content_versions v on v.id = e.published_version_id
  where e.site_id = private.public_site_id(p_org_slug, p_site_slug)
    and e.status = 'published' and e.published_at <= now()
    and (p_type is null or t.key = p_type)
    and (p_relation is null or (v.fields -> 'relations' -> p_relation) @> to_jsonb(p_target::text))
  order by e.published_at desc, e.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

create function public.get_published_summaries(p_org_slug text, p_site_slug text, p_ids uuid[])
returns table (entry_id uuid, type_key text, title text, slug text, path text, fields jsonb)
language sql stable security definer set search_path = '' as $$
  select e.id, t.key, v.title, v.slug, v.path, v.fields
  from public.content_entries e
  join public.content_types t on t.id = e.content_type_id
  join public.content_versions v on v.id = e.published_version_id
  where e.site_id = private.public_site_id(p_org_slug, p_site_slug)
    and e.status = 'published' and e.published_at <= now() and e.id = any(p_ids)
$$;

create function public.find_public_redirect(p_org_slug text, p_site_slug text, p_path text)
returns table (destination text, type text)
language plpgsql security definer set search_path = '' as $$
declare r public.redirects;
begin
  -- Paths match case-insensitively (public URLs are lowercase); an exact-case source wins if both exist.
  select * into r from public.redirects
    where site_id = private.public_site_id(p_org_slug, p_site_slug) and lower(source_path) = lower(p_path) and is_active
    order by (source_path = p_path) desc
    limit 1;
  if not found then return; end if;
  update public.redirects set hit_count = hit_count + 1 where id = r.id;
  return query select r.destination, r.type::text;
end $$;

create function public.list_sitemap_entries(p_org_slug text, p_site_slug text)
returns table (path text, type_key text, updated_at timestamptz, featured_media_id uuid)
language sql stable security definer set search_path = '' as $$
  select v.path, t.key, v.published_at, nullif(v.fields ->> 'featuredMediaId', '')::uuid
  from public.content_entries e
  join public.content_types t on t.id = e.content_type_id
  join public.content_versions v on v.id = e.published_version_id
  join public.sitemap_settings ss on ss.site_id = e.site_id
  where e.site_id = private.public_site_id(p_org_slug, p_site_slug)
    and e.status = 'published' and e.published_at <= now()
    and t.key = any(ss.include_types)
    and coalesce((v.seo ->> 'robots_index')::boolean, true)
  order by v.published_at desc
  limit 50000
$$;

create function public.get_public_blocks(p_org_slug text, p_site_slug text, p_ids uuid[])
returns table (block_id uuid, block_type text, data jsonb)
language sql stable security definer set search_path = '' as $$
  select b.id, b.block_type, b.data from public.content_blocks b
  where b.site_id = private.public_site_id(p_org_slug, p_site_slug) and b.id = any(p_ids)
$$;

revoke execute on function public.get_public_site_info(text, text), public.get_published_by_path(text, text, text, text, text),
  public.list_published(text, text, text, text, uuid, int, int), public.get_published_summaries(text, text, uuid[]),
  public.find_public_redirect(text, text, text), public.list_sitemap_entries(text, text), public.get_public_blocks(text, text, uuid[]) from public;
grant execute on function public.get_public_site_info(text, text), public.get_published_by_path(text, text, text, text, text),
  public.list_published(text, text, text, text, uuid, int, int), public.get_published_summaries(text, text, uuid[]),
  public.find_public_redirect(text, text, text), public.list_sitemap_entries(text, text), public.get_public_blocks(text, text, uuid[])
  to anon, authenticated, service_role;
grant execute on function private.public_site_id(text, text), private.entry_path(text, text) to anon, authenticated, service_role;

-- ===========================================================================
-- Media: kinds and variants, titles, published-use check
-- ===========================================================================
alter table public.media_variants drop constraint media_variants_variant_check;
alter table public.media_variants add constraint media_variants_variant_check
  check (variant in ('original', 'thumbnail', 'small', 'medium', 'large', 'poster', 'preview', 'video', 'file'));
alter table public.media_assets add column title text check (char_length(title) <= 200);
grant update (title) on public.media_assets to authenticated;

-- True when deleting the asset would break a live page: a live snapshot or the site settings reference it.
create function public.media_in_published_use(p_asset uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_entries e join public.content_versions v on v.id = e.published_version_id
    where e.status = 'published'
      and e.site_id = (select site_id from public.media_assets where id = p_asset)
      and (v.fields ->> 'featuredMediaId' = p_asset::text
           or v.document::text like '%' || p_asset::text || '%'
           or v.fields::text like '%' || p_asset::text || '%'
           or v.seo ->> 'og_image_media_id' = p_asset::text)
  ) or exists (
    select 1 from public.site_settings s
    where s.site_id = (select site_id from public.media_assets where id = p_asset) and s.settings::text like '%' || p_asset::text || '%'
  ) or exists (
    -- used by a reusable block that a published entry embeds
    select 1 from public.content_blocks b
    join public.content_entries e on e.site_id = b.site_id and e.status = 'published'
    join public.content_versions v on v.id = e.published_version_id
    where b.site_id = (select site_id from public.media_assets where id = p_asset)
      and b.data::text like '%' || p_asset::text || '%'
      and v.document::text like '%' || b.id::text || '%'
  )
$$;

-- After a reusable block is edited: media it now references becomes public if a published entry embeds the block.
create function public.publish_reusable_block_media(p_block uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.content_blocks;
begin
  select * into b from public.content_blocks where id = p_block;
  if not found then return; end if;
  if not private.has_permission(b.organization_id, b.site_id, 'content.update') then
    raise exception 'insufficient permission' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.content_entries e join public.content_versions v on v.id = e.published_version_id
    where e.site_id = b.site_id and e.status = 'published' and v.document::text like '%' || b.id::text || '%'
  ) then return; end if;
  update public.media_assets a set is_public = true
    where a.site_id = b.site_id and a.status = 'READY' and not a.is_public and b.data::text like '%' || a.id::text || '%';
end $$;
revoke execute on function public.publish_reusable_block_media(uuid) from public, anon;
grant execute on function public.publish_reusable_block_media(uuid) to authenticated, service_role;
revoke execute on function public.media_in_published_use(uuid) from public, anon;
grant execute on function public.media_in_published_use(uuid) to authenticated, service_role;

-- ===========================================================================
-- Redirect validation at the database level
-- ===========================================================================
alter table public.redirects
  add constraint redirects_source_shape check (source_path ~ '^/[^\s]*$' and source_path !~ '//' and char_length(source_path) <= 2048),
  add constraint redirects_destination_shape check ((destination ~ '^/[^\s]*$' and destination !~ '^//') or destination ~ '^https?://[^\s]+$');
alter table public.redirects add column created_by uuid references public.users (id) on delete set null,
  add column updated_at timestamptz not null default now();
create trigger set_updated_at before update on public.redirects for each row execute function private.set_updated_at();

-- ===========================================================================
-- API keys: always scoped to one site; lookup by hash for the service
-- ===========================================================================
alter table public.api_keys
  alter column site_id set not null,
  add constraint api_keys_site_fk foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  add constraint api_keys_scopes_check check (scopes <@ array['content:read', 'content:write', 'content:publish', 'media:read']::text[] and cardinality(scopes) > 0);
create index api_keys_site_idx on public.api_keys (site_id);

-- ===========================================================================
-- Webhooks: deliveries log; local http receivers allowed (the app enforces https in production)
-- ===========================================================================
alter table public.webhooks drop constraint webhooks_url_check;
alter table public.webhooks add constraint webhooks_url_check check (url ~ '^https?://[^\s]+$' and char_length(url) <= 2048),
  add column name text not null default 'Webhook' check (char_length(name) between 1 and 120),
  add column created_by uuid references public.users (id) on delete set null,
  add column updated_at timestamptz not null default now(),
  add constraint webhooks_events_check check (events <@ array['entry.published', 'entry.unpublished', 'entry.archived', 'media.ready', 'media.deleted']::text[] and cardinality(events) > 0);
create trigger set_updated_at before update on public.webhooks for each row execute function private.set_updated_at();
create index webhooks_site_idx on public.webhooks (site_id) where is_active;

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  site_id uuid not null,
  organization_id uuid not null,
  event text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed')),
  attempts int not null default 0,
  response_status int,
  error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create index webhook_deliveries_webhook_idx on public.webhook_deliveries (webhook_id, created_at desc);
alter table public.webhook_deliveries enable row level security;
create policy webhook_deliveries_select on public.webhook_deliveries for select to authenticated
  using (private.has_permission(organization_id, site_id, 'webhooks.manage'));
grant select on public.webhook_deliveries to authenticated;
grant all on public.webhook_deliveries to service_role;

-- ===========================================================================
-- Rate limiting shared by every app instance (service role only)
-- ===========================================================================
create table public.rate_limits (
  key text primary key check (char_length(key) <= 300),
  count int not null,
  reset_at timestamptz not null
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

create function public.rate_limit_hit(p_key text, p_limit int, p_window_seconds int) returns boolean
language sql volatile set search_path = '' as $$
  insert into public.rate_limits as r (key, count, reset_at) values (p_key, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update set
    count = case when r.reset_at <= now() then 1 else r.count + 1 end,
    reset_at = case when r.reset_at <= now() then now() + make_interval(secs => p_window_seconds) else r.reset_at end
  returning count <= p_limit
$$;
revoke execute on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;

-- ===========================================================================
-- Audit: members record their own actions; the actor is always the caller
-- ===========================================================================
create function public.record_audit(p_org uuid, p_site uuid, p_action text, p_resource_type text, p_resource_id text, p_metadata jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.current_user_id() is null or not private.is_org_member(p_org) then
    raise exception 'not a member of this organization' using errcode = '42501';
  end if;
  if p_action !~ '^[a-z_]+\.[a-z_.]+$' or char_length(p_action) > 80 then raise exception 'invalid audit action' using errcode = '22023'; end if;
  if p_site is not null and not exists (select 1 from public.sites where id = p_site and organization_id = p_org) then
    raise exception 'site does not belong to organization' using errcode = '22023';
  end if;
  insert into public.audit_logs (organization_id, site_id, actor_id, action, resource_type, resource_id, metadata)
    values (p_org, p_site, private.current_user_id(), p_action, left(p_resource_type, 60), left(p_resource_id, 200), coalesce(p_metadata, '{}'));
end $$;
revoke execute on function public.record_audit(uuid, uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.record_audit(uuid, uuid, text, text, text, jsonb) to authenticated;

create index audit_logs_site_idx on public.audit_logs (site_id, created_at desc);

-- ===========================================================================
-- Sessions: user agent for the session list
-- ===========================================================================
alter table public.auth_sessions add column user_agent text check (char_length(user_agent) <= 300), add column last_seen_at timestamptz;

-- ===========================================================================
-- Relationships follow the entry they belong to: whoever can edit the source entry can tag it.
-- ===========================================================================
drop policy content_relationships_insert on public.content_relationships;
drop policy content_relationships_update on public.content_relationships;
drop policy content_relationships_delete on public.content_relationships;
create policy content_relationships_insert on public.content_relationships for insert to authenticated with check (private.can_edit_entry(from_entry_id));
create policy content_relationships_update on public.content_relationships for update to authenticated using (private.can_edit_entry(from_entry_id)) with check (private.can_edit_entry(from_entry_id));
create policy content_relationships_delete on public.content_relationships for delete to authenticated using (private.can_edit_entry(from_entry_id));

-- Reusable blocks: unique names per site, updated_at maintained.
alter table public.content_blocks add constraint content_blocks_name_check check (char_length(name) between 1 and 120),
  add constraint content_blocks_type_check check (block_type ~ '^[a-z][a-z0-9_]{1,40}$');
create unique index content_blocks_name_unique on public.content_blocks (site_id, lower(name));

-- ===========================================================================
-- Robots: per-site indexing settings for the application-wide robots.txt
-- ===========================================================================
create function public.list_public_robots()
returns table (org_slug text, site_slug text, noindex boolean, robots_extra text)
language sql stable security definer set search_path = '' as $$
  select o.slug::text, s.slug::text,
         coalesce((ss.settings -> 'seo' ->> 'noindexSite')::boolean, false),
         coalesce(ss.settings -> 'seo' ->> 'robotsExtra', '')
  from public.organizations o join public.sites s on s.organization_id = o.id
  left join public.site_settings ss on ss.site_id = s.id
  order by o.slug, s.slug
  limit 5000
$$;
revoke execute on function public.list_public_robots() from public;
grant execute on function public.list_public_robots() to anon, authenticated, service_role;
