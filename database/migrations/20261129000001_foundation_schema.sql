-- NEXUS CMS foundation schema. Runs on any PostgreSQL 15+ (plain Postgres, Docker, managed, Supabase).
-- STATUS: written but NOT yet executed against Postgres (no database in the authoring sandbox).
-- Run `pnpm db:reset` and the RLS tests in database/tests before relying on it.
--
-- Provider independence:
--   * Users live in public.users. Local auth writes them directly; external identity providers
--     (e.g. Supabase Auth) sync into it (see deployments/supabase/).
--   * The caller identity for RLS is private.current_user_id(), read from the standard
--     `request.jwt.claims` setting. The application sets it per transaction, together with
--     `SET LOCAL ROLE authenticated`. Supabase/PostgREST already does exactly this.
--   * No dependency on Supabase schemas (auth, vault, storage) or extensions.
--
-- Tenancy model:
--   organization 1--N site 1--N (content, media, seo, ...)
--   Every org-owned row carries organization_id. Every site-owned row carries site_id AND
--   organization_id, tied together by a composite FK to sites(id, organization_id) so a row can
--   never point at a site from a different organization.

create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists pg_trgm;

-- Database roles. They already exist on Supabase; create them on plain Postgres.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anon, service_role;

-- Identity of the current caller, or NULL when anonymous / trusted internal connection.
-- Supports both claim layouts used by PostgREST (`request.jwt.claims` JSON, legacy `request.jwt.claim.sub`).
create function private.current_user_id() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.content_status as enum ('draft', 'in_review', 'scheduled', 'published', 'archived');
create type public.media_status as enum ('PENDING_UPLOAD', 'UPLOADED', 'PROCESSING', 'READY', 'REJECTED', 'FAILED');
create type public.media_kind as enum ('image', 'video', 'document', 'other');
create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'dead');
create type public.domain_status as enum ('pending', 'verified', 'failed');
create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
create type public.redirect_type as enum ('301', '302', '307', '308');

-- ---------------------------------------------------------------------------
-- Identity: profiles, roles, permissions, organizations
-- ---------------------------------------------------------------------------
-- Identity subject. Credentials for local auth are stored hashed; external providers leave them NULL.
create table public.users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  email_verified_at timestamptz,
  password_hash text, -- scrypt/argon2 PHC string; NULL when an external provider owns credentials
  external_provider text,
  external_subject text,
  created_at timestamptz not null default now(),
  unique (external_provider, external_subject)
);

create table public.profiles (
  id uuid primary key references public.users (id) on delete cascade,
  email citext not null,
  display_name text,
  avatar_url text,
  locale text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Platform-level super admins. Kept out of profiles so users cannot self-promote via profile updates.
create table public.platform_admins (
  user_id uuid primary key references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
-- (platform_admins is intentionally separate from profiles: users cannot self-promote.)

create table public.roles (
  key text primary key,
  description text not null,
  rank int not null unique -- higher = more privileged
);

create table public.permissions (
  key text primary key,
  description text not null
);

create table public.role_permissions (
  role_key text not null references public.roles (key) on delete cascade,
  permission_key text not null references public.permissions (key) on delete cascade,
  primary key (role_key, permission_key)
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug citext not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,62})[a-z0-9]$'),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role_key text not null references public.roles (key),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  site_id uuid, -- optional: invitation scoped to one site
  email citext not null,
  role_key text not null references public.roles (key),
  token_hash bytea not null unique, -- sha256 of the emailed token; plaintext token is never stored
  status public.invitation_status not null default 'pending',
  invited_by uuid references public.users (id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create index invitations_org_idx on public.invitations (organization_id);
create unique index invitations_pending_unique on public.invitations (organization_id, email) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Sites
-- ---------------------------------------------------------------------------
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  slug citext not null check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,62})[a-z0-9]?$'),
  default_locale text not null default 'en',
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  unique (organization_id, slug)
);

-- Site-level role grants (in addition to organization-level roles).
create table public.site_members (
  site_id uuid not null,
  organization_id uuid not null,
  user_id uuid not null references public.users (id) on delete cascade,
  role_key text not null references public.roles (key),
  created_at timestamptz not null default now(),
  primary key (site_id, user_id),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  -- a site grant only makes sense for someone who already belongs to the organization
  foreign key (organization_id, user_id) references public.organization_members (organization_id, user_id) on delete cascade
);
create index site_members_user_idx on public.site_members (user_id);

create table public.site_domains (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  hostname citext not null unique check (hostname ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  is_primary boolean not null default false,
  status public.domain_status not null default 'pending',
  verification_token text not null default encode(gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create unique index site_domains_one_primary on public.site_domains (site_id) where is_primary;
create index site_domains_site_idx on public.site_domains (site_id);

create table public.site_settings (
  site_id uuid primary key,
  organization_id uuid not null,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);

create table public.site_themes (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  theme_key text not null,
  tokens jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (site_id, theme_key)
);
create unique index site_themes_one_active on public.site_themes (site_id) where is_active;

-- ---------------------------------------------------------------------------
-- Media (declared before content because content references media)
-- ---------------------------------------------------------------------------
create table public.media_uploads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  created_by uuid not null references public.users (id) on delete cascade,
  quarantine_key text not null unique, -- quarantine/<org>/<upload>/<file>
  declared_filename text not null,
  declared_mime text not null,
  declared_size bigint not null check (declared_size > 0),
  status public.media_status not null default 'PENDING_UPLOAD',
  expires_at timestamptz not null default now() + interval '15 minutes',
  created_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create index media_uploads_site_idx on public.media_uploads (site_id, created_at desc);
create index media_uploads_abandoned_idx on public.media_uploads (expires_at) where status = 'PENDING_UPLOAD';

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  upload_id uuid unique references public.media_uploads (id) on delete set null,
  kind public.media_kind not null,
  status public.media_status not null default 'PROCESSING',
  filename text not null,
  mime_type text,
  size_bytes bigint,
  width int,
  height int,
  duration_seconds numeric,
  checksum_sha256 text,
  alt_text text,
  metadata jsonb not null default '{}'::jsonb,
  rejection_reason text,
  is_public boolean not null default false,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (id, site_id)
);
create index media_assets_site_idx on public.media_assets (site_id, created_at desc);
create index media_assets_status_idx on public.media_assets (status) where status in ('PROCESSING', 'FAILED');
create index media_assets_checksum_idx on public.media_assets (site_id, checksum_sha256);

create table public.media_variants (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.media_assets (id) on delete cascade,
  site_id uuid not null,
  organization_id uuid not null,
  variant text not null check (variant in ('original', 'thumbnail', 'small', 'medium', 'large', 'poster', 'preview')),
  format text not null, -- e.g. webp, avif, jpeg, png, mp4
  width int,
  height int,
  size_bytes bigint not null,
  storage_key text not null, -- processed/<org>/<site>/<media>/<variant>/<file>
  checksum_sha256 text,
  created_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (asset_id, variant, format)
);
create index media_variants_asset_idx on public.media_variants (asset_id);

create table public.media_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null references public.media_uploads (id) on delete cascade,
  asset_id uuid references public.media_assets (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- Idempotency: derived from bucket + key + S3 versionId/etag; duplicate S3 events collide here.
  idempotency_key text not null unique,
  status public.job_status not null default 'queued',
  attempts int not null default 0,
  last_error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index media_processing_jobs_status_idx on public.media_processing_jobs (status, created_at);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------
create table public.content_types (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,62}$'),
  name text not null,
  description text,
  fields jsonb not null default '[]'::jsonb, -- ordered field definitions, validated by @nexus-cms/schemas
  is_builtin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (id, site_id),
  unique (site_id, key)
);

create table public.content_entries (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  content_type_id uuid not null,
  locale text not null default 'en',
  translation_group_id uuid not null default gen_random_uuid(), -- entries that translate each other share this id
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$|^$'),
  title text not null,
  status public.content_status not null default 'draft',
  fields jsonb not null default '{}'::jsonb,        -- values for content_type.fields
  document jsonb,                                    -- versioned editor document (draft working copy)
  featured_media_id uuid,
  author_id uuid references public.users (id) on delete set null,
  created_by uuid references public.users (id) on delete set null,
  published_version_id uuid,                        -- FK added below (circular)
  published_at timestamptz,
  scheduled_for timestamptz,
  archived_at timestamptz,
  search tsvector generated always as (to_tsvector('simple', coalesce(title, ''))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  foreign key (content_type_id, site_id) references public.content_types (id, site_id) on delete restrict,
  foreign key (featured_media_id, site_id) references public.media_assets (id, site_id) on delete set null (featured_media_id),
  unique (id, site_id),
  unique (site_id, content_type_id, locale, slug),
  check (status <> 'scheduled' or scheduled_for is not null)
);
create index content_entries_list_idx on public.content_entries (site_id, content_type_id, status, updated_at desc);
create index content_entries_published_idx on public.content_entries (site_id, published_at desc) where status = 'published';
create index content_entries_scheduled_idx on public.content_entries (scheduled_for) where status = 'scheduled';
create index content_entries_search_idx on public.content_entries using gin (search);
create index content_entries_title_trgm_idx on public.content_entries using gin (title gin_trgm_ops);

-- Autosave / editing history. Mutable-draft lineage; append-only from the app's perspective.
create table public.content_revisions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  site_id uuid not null,
  organization_id uuid not null,
  revision_number int not null,
  title text not null,
  fields jsonb not null,
  document jsonb,
  document_schema_version int not null default 1,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (entry_id, revision_number)
);

-- Immutable published snapshots. The public site reads ONLY these, never drafts.
create table public.content_versions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  site_id uuid not null,
  organization_id uuid not null,
  version_number int not null,
  title text not null,
  slug text not null,
  fields jsonb not null,
  document jsonb,
  rendered_html text, -- sanitized at publish time
  seo jsonb not null default '{}'::jsonb, -- frozen SEO metadata snapshot
  published_by uuid references public.users (id) on delete set null,
  published_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (entry_id, version_number),
  unique (id, entry_id)
);

alter table public.content_entries
  add constraint content_entries_published_version_fk
  foreign key (published_version_id, id) references public.content_versions (id, entry_id)
  deferrable initially deferred;

create table public.content_relationships (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  from_entry_id uuid not null,
  to_entry_id uuid not null,
  relation text not null, -- e.g. author, category, tag, related
  position int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (from_entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (to_entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (from_entry_id, to_entry_id, relation),
  check (from_entry_id <> to_entry_id)
);
create index content_relationships_to_idx on public.content_relationships (to_entry_id, relation);

-- Reusable (shared) blocks, referenced from documents. Inline blocks live inside document JSON.
create table public.content_blocks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  block_type text not null,
  name text not null,
  data jsonb not null default '{}'::jsonb,
  schema_version int not null default 1,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create index content_blocks_site_idx on public.content_blocks (site_id, block_type);

create table public.publishing_schedules (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  site_id uuid not null,
  organization_id uuid not null,
  action text not null check (action in ('publish', 'unpublish')),
  run_at timestamptz not null,
  status public.job_status not null default 'queued',
  last_error text,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create index publishing_schedules_due_idx on public.publishing_schedules (run_at) where status = 'queued';

create table public.media_usage (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.media_assets (id) on delete cascade,
  entry_id uuid not null,
  site_id uuid not null,
  organization_id uuid not null,
  field_path text not null,
  created_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (asset_id, entry_id, field_path)
);
create index media_usage_entry_idx on public.media_usage (entry_id);

-- ---------------------------------------------------------------------------
-- SEO
-- ---------------------------------------------------------------------------
create table public.seo_metadata (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  site_id uuid not null,
  organization_id uuid not null,
  seo_title text check (char_length(seo_title) <= 200),
  meta_description text check (char_length(meta_description) <= 500),
  canonical_url text,
  robots_index boolean not null default true,
  robots_follow boolean not null default true,
  robots_extra text[] not null default '{}',
  og_title text,
  og_description text,
  og_image_media_id uuid,
  twitter_card text not null default 'summary_large_image' check (twitter_card in ('summary', 'summary_large_image')),
  focus_keyword text,
  hreflang jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  foreign key (og_image_media_id, site_id) references public.media_assets (id, site_id) on delete set null (og_image_media_id),
  unique (entry_id)
);

create table public.structured_data (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid,
  site_id uuid not null,
  organization_id uuid not null,
  schema_type text not null check (schema_type in
    ('Article', 'BlogPosting', 'Organization', 'Person', 'Product', 'BreadcrumbList', 'WebSite', 'WebPage', 'FAQPage')),
  data jsonb not null,
  is_auto boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create index structured_data_entry_idx on public.structured_data (entry_id);

create table public.redirects (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  source_path text not null check (source_path like '/%'),
  destination text not null,
  type public.redirect_type not null default '301',
  hit_count bigint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade,
  unique (site_id, source_path),
  check (source_path <> destination)
);

create table public.seo_audits (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid,
  site_id uuid not null,
  organization_id uuid not null,
  score int check (score between 0 and 100),
  findings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (entry_id, site_id) references public.content_entries (id, site_id) on delete cascade,
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);
create index seo_audits_entry_idx on public.seo_audits (entry_id, created_at desc);

create table public.sitemap_settings (
  site_id uuid primary key,
  organization_id uuid not null,
  include_types text[] not null default '{}',
  default_changefreq text not null default 'weekly',
  default_priority numeric(2, 1) not null default 0.5 check (default_priority between 0 and 1),
  robots_txt_extra text,
  updated_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Operations
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  site_id uuid,
  actor_id uuid references public.users (id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (organization_id, created_at desc);

create table public.webhooks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  organization_id uuid not null,
  url text not null check (url ~ '^https://'),
  events text[] not null,
  secret_ciphertext text not null, -- HMAC signing secret, encrypted by the app (AES-256-GCM, key from NEXUS_SECRETS_KEY)
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (site_id, organization_id) references public.sites (id, organization_id) on delete cascade
);

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  site_id uuid,
  name text not null,
  key_prefix text not null,
  key_hash bytea not null unique, -- sha256; the plaintext key is shown once at creation
  scopes text[] not null default '{}',
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.job_status not null default 'queued',
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);
create index background_jobs_due_idx on public.background_jobs (run_at) where status = 'queued';

-- ---------------------------------------------------------------------------
-- Generic triggers
-- ---------------------------------------------------------------------------
create function private.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'updated_at'
  loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
  end loop;
end $$;

-- Profile row on signup.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, split_part(new.email, '@', 1));
  return new;
end $$;
create trigger on_user_created after insert on public.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Seed system roles and permissions (reference data, not mock data)
-- ---------------------------------------------------------------------------
insert into public.roles (key, description, rank) values
  ('SUPER_ADMIN', 'Platform administrator', 100),
  ('ORGANIZATION_ADMIN', 'Full control of an organization', 90),
  ('SITE_ADMIN', 'Full control of assigned sites', 70),
  ('EDITOR', 'Edits and publishes all content', 50),
  ('AUTHOR', 'Creates, edits and publishes own content', 30),
  ('CONTRIBUTOR', 'Creates and edits own drafts; cannot publish', 20),
  ('VIEWER', 'Read-only access', 10);

insert into public.permissions (key, description) values
  ('org.manage', 'Edit organization settings'),
  ('org.members.manage', 'Invite, change and remove members'),
  ('site.create', 'Create websites'),
  ('site.manage', 'Edit site settings, domains, themes'),
  ('content.read', 'Read draft and published content'),
  ('content.create', 'Create entries'),
  ('content.update', 'Edit any entry'),
  ('content.update_own', 'Edit entries the user created'),
  ('content.publish', 'Publish or schedule any entry'),
  ('content.publish_own', 'Publish entries the user created'),
  ('content.delete', 'Delete or archive entries'),
  ('media.read', 'Read media'),
  ('media.upload', 'Upload media'),
  ('media.manage', 'Edit and delete media'),
  ('seo.manage', 'Edit SEO metadata, redirects, sitemap settings'),
  ('webhooks.manage', 'Manage webhooks'),
  ('apikeys.manage', 'Manage API keys'),
  ('audit.read', 'Read audit logs');

insert into public.role_permissions (role_key, permission_key)
select r.key, p.key from public.roles r cross join public.permissions p
where r.key in ('SUPER_ADMIN', 'ORGANIZATION_ADMIN');

insert into public.role_permissions (role_key, permission_key)
select 'SITE_ADMIN', key from public.permissions
where key not in ('org.manage', 'org.members.manage', 'site.create', 'apikeys.manage');

insert into public.role_permissions (role_key, permission_key)
select 'EDITOR', key from public.permissions
where key in ('content.read', 'content.create', 'content.update', 'content.update_own', 'content.publish',
              'content.publish_own', 'content.delete', 'media.read', 'media.upload', 'media.manage', 'seo.manage');

insert into public.role_permissions (role_key, permission_key)
select 'AUTHOR', key from public.permissions
where key in ('content.read', 'content.create', 'content.update_own', 'content.publish_own', 'media.read', 'media.upload');

insert into public.role_permissions (role_key, permission_key)
select 'CONTRIBUTOR', key from public.permissions
where key in ('content.read', 'content.create', 'content.update_own', 'media.read', 'media.upload');

insert into public.role_permissions (role_key, permission_key)
select 'VIEWER', key from public.permissions where key in ('content.read', 'media.read');

-- ---------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER, fixed search_path; used by RLS and by server policies)
-- ---------------------------------------------------------------------------
create function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select private.current_user_id()))
$$;

create function private.is_org_member(org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = org and user_id = (select private.current_user_id())
  )
$$;

-- True when the caller holds `perm` in the organization (org role) or on the site (site role).
create function private.has_permission(org uuid, site uuid, perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin()
    or exists (
      select 1 from public.organization_members m
      join public.role_permissions rp on rp.role_key = m.role_key
      where m.organization_id = org and m.user_id = (select private.current_user_id()) and rp.permission_key = perm
    )
    or (site is not null and exists (
      select 1 from public.site_members sm
      join public.role_permissions rp on rp.role_key = sm.role_key
      where sm.site_id = site and sm.user_id = (select private.current_user_id()) and rp.permission_key = perm
    ))
$$;

grant execute on all functions in schema private to authenticated, anon, service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Reference data: readable by any signed-in user, writable only by service role.
create policy roles_read on public.roles for select to authenticated using (true);
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);

-- profiles: own row, plus profiles of people who share an organization.
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select private.current_user_id())
  or exists (
    select 1 from public.organization_members a
    join public.organization_members b on a.organization_id = b.organization_id
    where a.user_id = (select private.current_user_id()) and b.user_id = profiles.id
  )
);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select private.current_user_id())) with check (id = (select private.current_user_id()));

-- platform_admins: no policies = service role only.

-- organizations: created via create_organization(); members read; org.manage updates.
create policy organizations_select on public.organizations for select to authenticated
  using (private.is_org_member(id) or private.is_platform_admin());
create policy organizations_update on public.organizations for update to authenticated
  using (private.has_permission(id, null, 'org.manage'))
  with check (private.has_permission(id, null, 'org.manage'));
create policy organizations_delete on public.organizations for delete to authenticated
  using (private.has_permission(id, null, 'org.manage'));

-- organization_members: members see each other; changes need org.members.manage.
-- Role escalation guard: nobody may grant a role ranking above their own (see trigger below).
create policy org_members_select on public.organization_members for select to authenticated
  using (private.is_org_member(organization_id) or private.is_platform_admin());
create policy org_members_insert on public.organization_members for insert to authenticated
  with check (private.has_permission(organization_id, null, 'org.members.manage'));
create policy org_members_update on public.organization_members for update to authenticated
  using (private.has_permission(organization_id, null, 'org.members.manage'))
  with check (private.has_permission(organization_id, null, 'org.members.manage'));
create policy org_members_delete on public.organization_members for delete to authenticated
  using (private.has_permission(organization_id, null, 'org.members.manage') or user_id = (select private.current_user_id()));

create policy invitations_manage on public.invitations for all to authenticated
  using (private.has_permission(organization_id, site_id, 'org.members.manage'))
  with check (private.has_permission(organization_id, site_id, 'org.members.manage'));

-- sites
create policy sites_select on public.sites for select to authenticated
  using (private.has_permission(organization_id, id, 'content.read'));
create policy sites_insert on public.sites for insert to authenticated
  with check (private.has_permission(organization_id, null, 'site.create') and created_by = (select private.current_user_id()));
create policy sites_update on public.sites for update to authenticated
  using (private.has_permission(organization_id, id, 'site.manage'))
  with check (private.has_permission(organization_id, id, 'site.manage'));
create policy sites_delete on public.sites for delete to authenticated
  using (private.has_permission(organization_id, null, 'org.manage'));

create policy site_members_select on public.site_members for select to authenticated
  using (private.has_permission(organization_id, site_id, 'content.read'));
create policy site_members_write on public.site_members for all to authenticated
  using (private.has_permission(organization_id, null, 'org.members.manage'))
  with check (private.has_permission(organization_id, null, 'org.members.manage'));

-- Standard site-owned tables: (table, read permission, write permission).
do $$
declare
  spec text[];
  specs text[][] := array[
    ['site_domains',        'content.read', 'site.manage'],
    ['site_settings',       'content.read', 'site.manage'],
    ['site_themes',         'content.read', 'site.manage'],
    ['content_types',       'content.read', 'site.manage'],
    ['content_relationships','content.read', 'content.update'],
    ['content_blocks',      'content.read', 'content.update'],
    ['publishing_schedules','content.read', 'content.publish'],
    ['media_usage',         'media.read',   'content.update'],
    ['seo_metadata',        'content.read', 'seo.manage'],
    ['structured_data',     'content.read', 'seo.manage'],
    ['redirects',           'content.read', 'seo.manage'],
    ['seo_audits',          'content.read', 'seo.manage'],
    ['sitemap_settings',    'content.read', 'seo.manage'],
    ['webhooks',            'webhooks.manage', 'webhooks.manage']
  ];
  i int;
begin
  for i in 1 .. array_length(specs, 1) loop
    spec := array[specs[i][1], specs[i][2], specs[i][3]];
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.has_permission(organization_id, site_id, %L))',
      spec[1] || '_select', spec[1], spec[2]);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (private.has_permission(organization_id, site_id, %L))',
      spec[1] || '_insert', spec[1], spec[3]);
    execute format(
      'create policy %I on public.%I for update to authenticated using (private.has_permission(organization_id, site_id, %L)) with check (private.has_permission(organization_id, site_id, %L))',
      spec[1] || '_update', spec[1], spec[3], spec[3]);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (private.has_permission(organization_id, site_id, %L))',
      spec[1] || '_delete', spec[1], spec[3]);
  end loop;
end $$;

-- content_entries: owners may edit their own; publish transitions are checked by trigger.
create policy content_entries_select on public.content_entries for select to authenticated
  using (private.has_permission(organization_id, site_id, 'content.read'));
create policy content_entries_insert on public.content_entries for insert to authenticated
  with check (private.has_permission(organization_id, site_id, 'content.create') and created_by = (select private.current_user_id()));
create policy content_entries_update on public.content_entries for update to authenticated
  using (
    private.has_permission(organization_id, site_id, 'content.update')
    or (created_by = (select private.current_user_id()) and private.has_permission(organization_id, site_id, 'content.update_own'))
  )
  with check (
    private.has_permission(organization_id, site_id, 'content.update')
    or (created_by = (select private.current_user_id()) and private.has_permission(organization_id, site_id, 'content.update_own'))
  );
create policy content_entries_delete on public.content_entries for delete to authenticated
  using (private.has_permission(organization_id, site_id, 'content.delete'));
-- Anonymous users get NO access to content_entries: the row holds the mutable draft working copy.
-- The public site reads immutable content_versions snapshots only (policy below).

create policy content_revisions_select on public.content_revisions for select to authenticated
  using (private.has_permission(organization_id, site_id, 'content.read'));
create policy content_revisions_insert on public.content_revisions for insert to authenticated
  with check (private.has_permission(organization_id, site_id, 'content.update')
              or private.has_permission(organization_id, site_id, 'content.update_own'));
-- no update/delete policies: revisions are append-only

create policy content_versions_select on public.content_versions for select to authenticated
  using (private.has_permission(organization_id, site_id, 'content.read'));
create function private.is_live_version(p_version uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.content_entries e
    where e.published_version_id = p_version and e.status = 'published' and e.published_at <= now()
  )
$$;
create policy content_versions_public on public.content_versions for select to anon
  using (private.is_live_version(id));
-- inserts happen only inside publish_entry() (security definer); no direct write policies.

-- media: users read; uploads are created by users with media.upload; asset/variant/job writes are
-- service-role only (the processing worker), so a client can never mark an asset READY.
create policy media_uploads_select on public.media_uploads for select to authenticated
  using (private.has_permission(organization_id, site_id, 'media.read'));
create policy media_uploads_insert on public.media_uploads for insert to authenticated
  with check (private.has_permission(organization_id, site_id, 'media.upload')
              and created_by = (select private.current_user_id()) and status = 'PENDING_UPLOAD');

create policy media_assets_select on public.media_assets for select to authenticated
  using (private.has_permission(organization_id, site_id, 'media.read'));
create policy media_assets_update on public.media_assets for update to authenticated
  using (private.has_permission(organization_id, site_id, 'media.manage'))
  with check (private.has_permission(organization_id, site_id, 'media.manage'));
create policy media_assets_delete on public.media_assets for delete to authenticated
  using (private.has_permission(organization_id, site_id, 'media.manage'));
create policy media_assets_public on public.media_assets for select to anon
  using (is_public and status = 'READY');

create policy media_variants_select on public.media_variants for select to authenticated
  using (private.has_permission(organization_id, site_id, 'media.read'));
create policy media_variants_public on public.media_variants for select to anon
  using (exists (select 1 from public.media_assets a where a.id = asset_id and a.is_public and a.status = 'READY'));

create policy media_jobs_select on public.media_processing_jobs for select to authenticated
  using (private.has_permission(organization_id, null, 'media.manage'));

create policy audit_logs_select on public.audit_logs for select to authenticated
  using (private.has_permission(organization_id, site_id, 'audit.read'));
-- append-only: inserts via service role / security definer functions only

create policy api_keys_manage on public.api_keys for all to authenticated
  using (private.has_permission(organization_id, site_id, 'apikeys.manage'))
  with check (private.has_permission(organization_id, site_id, 'apikeys.manage'));

-- background_jobs: service role only (RLS on, no policies).

-- Table privileges (Supabase grants these implicitly; plain Postgres does not). RLS still decides rows.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on public.content_versions, public.media_assets, public.media_variants to anon;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
-- Credentials and identity rows are never reachable through user-facing roles.
revoke all on public.users from authenticated, anon;
-- Append-only and server-owned tables: defense in depth on top of "no policy". Writes happen only
-- through SECURITY DEFINER functions or the service role.
revoke insert, update, delete on public.content_versions, public.audit_logs,
  public.media_variants, public.media_processing_jobs, public.background_jobs from authenticated;
revoke update, delete on public.content_revisions from authenticated; -- users may append revisions only

-- Column-level protection: clients can never edit server-owned media fields.
revoke update on public.media_assets from authenticated;
grant update (alt_text, filename, is_public) on public.media_assets to authenticated;

-- ---------------------------------------------------------------------------
-- Guards (triggers)
-- ---------------------------------------------------------------------------

-- Publishing requires publish permission, regardless of which UPDATE policy matched.
create function private.enforce_publish_permission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.current_user_id() is null then
    return new; -- service role / internal jobs (scheduler) are trusted
  end if;
  if new.status in ('published', 'scheduled')
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    if not (
      private.has_permission(new.organization_id, new.site_id, 'content.publish')
      or (new.created_by = private.current_user_id()
          and private.has_permission(new.organization_id, new.site_id, 'content.publish_own'))
    ) then
      raise exception 'insufficient permission to publish' using errcode = '42501';
    end if;
  end if;
  -- published_version_id and published_at may only be set by publish_entry()
  if tg_op = 'UPDATE' and (
       new.published_version_id is distinct from old.published_version_id
       or new.published_at is distinct from old.published_at)
     and coalesce(current_setting('nexus.publishing', true), '') <> 'on' then
    raise exception 'published_* columns are managed by publish_entry()' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger content_entries_enforce_publish
  before insert or update on public.content_entries
  for each row execute function private.enforce_publish_permission();

-- A caller cannot grant a role ranking above their own highest role.
create function private.enforce_role_rank() returns trigger
language plpgsql security definer set search_path = '' as $$
declare caller_rank int; target_rank int;
begin
  if private.current_user_id() is null or private.is_platform_admin() then return new; end if;
  -- create_organization() / accept_invitation() bootstrap a member who has no rank yet.
  if coalesce(current_setting('nexus.trusted_rpc', true), '') = 'on' then return new; end if;
  select max(r.rank) into caller_rank
    from public.organization_members m join public.roles r on r.key = m.role_key
    where m.organization_id = new.organization_id and m.user_id = private.current_user_id();
  select rank into target_rank from public.roles where key = new.role_key;
  if new.role_key = 'SUPER_ADMIN' or coalesce(caller_rank, 0) < target_rank then
    raise exception 'cannot grant a role above your own' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger org_members_enforce_rank before insert or update on public.organization_members
  for each row execute function private.enforce_role_rank();
create trigger site_members_enforce_rank before insert or update on public.site_members
  for each row execute function private.enforce_role_rank();
create trigger invitations_enforce_rank before insert or update on public.invitations
  for each row execute function private.enforce_role_rank();

-- ---------------------------------------------------------------------------
-- RPC functions (SECURITY DEFINER entry points for multi-row/privileged operations)
-- ---------------------------------------------------------------------------

create function public.create_organization(p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  if private.current_user_id() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into public.organizations (name, slug, created_by) values (p_name, p_slug, private.current_user_id()) returning id into org;
  perform set_config('nexus.trusted_rpc', 'on', true);
  insert into public.organization_members (organization_id, user_id, role_key) values (org, private.current_user_id(), 'ORGANIZATION_ADMIN');
  perform set_config('nexus.trusted_rpc', 'off', true);
  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id)
    values (org, private.current_user_id(), 'organization.create', 'organization', org::text);
  return org;
end $$;

-- Creates a site with its settings, sitemap settings and the built-in content types.
create function public.create_site(p_organization uuid, p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  if not private.has_permission(p_organization, null, 'site.create') then
    raise exception 'insufficient permission' using errcode = '42501';
  end if;
  insert into public.sites (organization_id, name, slug, created_by)
    values (p_organization, p_name, p_slug, private.current_user_id()) returning id into s;
  insert into public.site_settings (site_id, organization_id) values (s, p_organization);
  insert into public.sitemap_settings (site_id, organization_id, include_types) values (s, p_organization, array['post', 'page', 'landing_page']);
  insert into public.content_types (site_id, organization_id, key, name, is_builtin) values
    (s, p_organization, 'post', 'Blog post', true),
    (s, p_organization, 'page', 'Page', true),
    (s, p_organization, 'landing_page', 'Landing page', true),
    (s, p_organization, 'author', 'Author', true),
    (s, p_organization, 'category', 'Category', true),
    (s, p_organization, 'tag', 'Tag', true);
  insert into public.audit_logs (organization_id, site_id, actor_id, action, resource_type, resource_id)
    values (p_organization, s, private.current_user_id(), 'site.create', 'site', s::text);
  return s;
end $$;

-- Publishes an entry: freezes an immutable snapshot (document + SEO) and moves the live pointer.
-- p_rendered_html must already be sanitized by the server (see @nexus-cms/editor renderer).
create function public.publish_entry(p_entry uuid, p_rendered_html text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.content_entries; v uuid; n int; seo jsonb;
begin
  select * into e from public.content_entries where id = p_entry for update;
  if not found then raise exception 'entry not found' using errcode = 'P0002'; end if;
  if not (private.has_permission(e.organization_id, e.site_id, 'content.publish')
          or (e.created_by = private.current_user_id() and private.has_permission(e.organization_id, e.site_id, 'content.publish_own'))) then
    raise exception 'insufficient permission to publish' using errcode = '42501';
  end if;
  -- Block publishing while referenced media is not READY.
  if exists (
    select 1 from public.media_usage u join public.media_assets a on a.id = u.asset_id
    where u.entry_id = p_entry and a.status <> 'READY'
  ) then
    raise exception 'entry references media that is not ready' using errcode = '55000';
  end if;
  select coalesce(max(version_number), 0) + 1 into n from public.content_versions where entry_id = p_entry;
  select to_jsonb(s) - 'id' - 'entry_id' - 'site_id' - 'organization_id' into seo
    from public.seo_metadata s where s.entry_id = p_entry;
  insert into public.content_versions
    (entry_id, site_id, organization_id, version_number, title, slug, fields, document, rendered_html, seo, published_by)
  values (e.id, e.site_id, e.organization_id, n, e.title, e.slug, e.fields, e.document, p_rendered_html, coalesce(seo, '{}'), private.current_user_id())
  returning id into v;
  perform set_config('nexus.publishing', 'on', true);
  update public.content_entries
    set status = 'published', published_version_id = v, published_at = coalesce(published_at, now()), scheduled_for = null
    where id = p_entry;
  perform set_config('nexus.publishing', 'off', true);
  insert into public.audit_logs (organization_id, site_id, actor_id, action, resource_type, resource_id, metadata)
    values (e.organization_id, e.site_id, private.current_user_id(), 'content.publish', 'content_entry', p_entry::text, jsonb_build_object('version', n));
  return v;
end $$;

-- Hostname -> site lookup for the public renderer. Exposes only what routing needs.
create function public.resolve_site(p_hostname text)
returns table (site_id uuid, organization_id uuid, default_locale text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.organization_id, s.default_locale
  from public.site_domains d join public.sites s on s.id = d.site_id
  where lower(d.hostname::text) = lower(p_hostname) and d.status = 'verified'
$$;

-- Accept an invitation. Caller supplies the plaintext token from the email link.
create function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations; u_email text;
begin
  if private.current_user_id() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select email into u_email from public.users where id = private.current_user_id() and email_verified_at is not null;
  select * into inv from public.invitations
    where token_hash = sha256(convert_to(p_token, 'UTF8')) and status = 'pending' and expires_at > now() for update;
  if not found or u_email is null or lower(inv.email::text) <> lower(u_email) then
    raise exception 'invalid or expired invitation' using errcode = '22023';
  end if;
  -- The inviter's rank was checked when the invitation was created (invitations_enforce_rank).
  perform set_config('nexus.trusted_rpc', 'on', true);
  insert into public.organization_members (organization_id, user_id, role_key)
    values (inv.organization_id, private.current_user_id(), case when inv.site_id is null then inv.role_key else 'VIEWER' end)
    on conflict (organization_id, user_id) do nothing;
  if inv.site_id is not null then
    insert into public.site_members (site_id, organization_id, user_id, role_key)
      values (inv.site_id, inv.organization_id, private.current_user_id(), inv.role_key)
      on conflict (site_id, user_id) do update set role_key = excluded.role_key;
  end if;
  perform set_config('nexus.trusted_rpc', 'off', true);
  update public.invitations set status = 'accepted', accepted_at = now() where id = inv.id;
  return inv.organization_id;
end $$;

-- Lock down who may call RPCs.
-- Revoke only NEXUS's own functions. A blanket "all functions in schema public" would also strip
-- extension functions that live there (citext, pg_trgm) and break every query that touches them.
revoke execute on function public.create_organization(text, text), public.create_site(uuid, text, text),
  public.publish_entry(uuid, text), public.accept_invitation(text), public.resolve_site(text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;
grant execute on function public.create_site(uuid, text, text) to authenticated;
grant execute on function public.publish_entry(uuid, text) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.resolve_site(text) to anon, authenticated;
