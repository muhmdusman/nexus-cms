-- Tenant isolation, authorization, and publishing tests. Plain SQL, runs on any PostgreSQL.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/tests/rls.sql
-- Runs inside one transaction and rolls back, so it leaves no data. Needs a superuser connection
-- (to create fixtures and to SET ROLE). Any failed assertion raises and aborts with a message.

begin;

create schema t;
grant usage on schema t to public;
create table t.ctx (k text primary key, v uuid);
grant all on t.ctx to public;

create function t.as_super() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end $$;

create function t.as_user(u uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true);
  set local role authenticated;
end $$;

create function t.as_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
end $$;

create function t.get(key text) returns uuid language sql as $$ select v from t.ctx where k = key $$;

create function t.eq(actual bigint, expected bigint, msg text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', msg, expected, actual;
  end if;
  raise notice 'ok: %', msg;
end $$;

-- Asserts that `q` fails with the given SQLSTATE (default 42501: permission denied / RLS violation).
create function t.expect_error(q text, state text default '42501', msg text default null) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if sqlstate = state then
      raise notice 'ok: % (denied with %)', coalesce(msg, left(q, 70)), state;
      return;
    end if;
    raise exception 'FAIL: expected % but got % (%) for: %', state, sqlstate, sqlerrm, q;
  end;
  raise exception 'FAIL: expected error % but statement succeeded: %', state, q;
end $$;

-- ---------------------------------------------------------------- fixtures
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a';
        b uuid := '00000000-0000-0000-0000-00000000000b';
        c uuid := '00000000-0000-0000-0000-00000000000c';
        d uuid := '00000000-0000-0000-0000-00000000000d';
        e uuid := '00000000-0000-0000-0000-00000000000e';
        org_a uuid; org_b uuid; site_a uuid; site_b uuid;
begin
  perform t.as_super();
  insert into public.users (id, email, email_verified_at) values
    (a, 'a@example.com', now()), (b, 'b@example.com', now()), (c, 'c@example.com', now()),
    (d, 'd@example.com', now()), (e, 'e@example.com', now());
  perform t.eq((select count(*) from public.profiles where id in (a, b, c, d, e)), 5, 'profile row created for each new user');

  perform t.as_user(a);
  org_a := public.create_organization('Org A', 'org-a');
  site_a := public.create_site(org_a, 'Site A', 'site-a');
  perform t.as_user(b);
  org_b := public.create_organization('Org B', 'org-b');
  site_b := public.create_site(org_b, 'Site B', 'site-b');

  perform t.as_super();
  insert into public.organization_members (organization_id, user_id, role_key) values (org_a, c, 'EDITOR'), (org_a, d, 'CONTRIBUTOR');
  insert into t.ctx values ('org_a', org_a), ('org_b', org_b), ('site_a', site_a), ('site_b', site_b);
  insert into t.ctx select 'post_type', id from public.content_types where site_id = site_a and key = 'post';
end $$;

-- ---------------------------------------------------------------- tenant isolation
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a';
        b uuid := '00000000-0000-0000-0000-00000000000b';
begin
  perform t.as_user(a);
  perform t.eq((select count(*) from public.content_types where site_id = t.get('site_a')), 6, 'create_site seeds six built-in content types');
  perform t.eq((select count(*) from public.organizations), 1, 'A sees only their own organization');

  -- Regression: extension types (citext) and operators must stay usable by user-facing roles.
  perform t.eq((select count(*) from public.organizations where slug = 'org-a'), 1, 'A can filter on a citext column');
  perform t.as_anon();
  perform t.eq((select count(*) from public.resolve_site('nothing.example.com')), 0, 'resolve_site works for anon');
  perform t.expect_error('select public.create_organization(''x'', ''xx'')', '42501', 'anon cannot call create_organization');

  perform t.as_user(b);
  perform t.eq((select count(*) from public.organizations where slug = 'org-a'), 0, 'B filtering by org A slug finds nothing');
  perform t.eq((select count(*) from public.organizations where id = t.get('org_a')), 0, 'B cannot see org A');
  perform t.eq((select count(*) from public.sites where id = t.get('site_a')), 0, 'B cannot see site A');
  perform t.eq((select count(*) from public.content_types where site_id = t.get('site_a')), 0, 'B cannot see site A content types');
  perform t.eq((select count(*) from public.organization_members where organization_id = t.get('org_a')), 0, 'B cannot see org A members');
  perform t.expect_error(format('select public.create_site(%L, %L, %L)', t.get('org_a'), 'x', 'x'), '42501', 'B cannot create a site in org A');
  perform t.expect_error(format('insert into public.sites (organization_id, name, slug, created_by) values (%L, %L, %L, %L)', t.get('org_a'), 'x', 'x', b), '42501', 'B cannot insert a site into org A directly');
end $$;

do $$
begin
  -- An UPDATE that RLS filters out affects zero rows rather than erroring. Verify it changed nothing.
  perform t.as_user('00000000-0000-0000-0000-00000000000b');
  update public.organizations set name = 'pwned' where id = t.get('org_a');
  perform t.as_super();
  perform t.eq((select count(*) from public.organizations where id = t.get('org_a') and name = 'Org A'), 1, 'B cannot rename org A');

  -- Composite FK: a row cannot claim org B while pointing at a site of org A.
  perform t.expect_error(
    format('insert into public.content_entries (site_id, organization_id, content_type_id, slug, title) values (%L, %L, %L, %L, %L)',
           t.get('site_a'), t.get('org_b'), t.get('post_type'), 'bad', 'Bad'),
    '23503', 'mismatched organization_id and site_id is rejected by the composite FK');
end $$;

-- ---------------------------------------------------------------- roles and escalation
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a';
        e uuid := '00000000-0000-0000-0000-00000000000e';
begin
  perform t.as_user(a);
  perform t.expect_error(
    format('insert into public.organization_members (organization_id, user_id, role_key) values (%L, %L, %L)', t.get('org_a'), e, 'SUPER_ADMIN'),
    '42501', 'org admin cannot grant SUPER_ADMIN');
  perform t.as_user('00000000-0000-0000-0000-00000000000c');
  perform t.expect_error(
    format('insert into public.organization_members (organization_id, user_id, role_key) values (%L, %L, %L)', t.get('org_a'), e, 'VIEWER'),
    '42501', 'editor cannot manage members');
end $$;

-- ---------------------------------------------------------------- content and publish permission
do $$
declare c uuid := '00000000-0000-0000-0000-00000000000c';
        d uuid := '00000000-0000-0000-0000-00000000000d';
        b uuid := '00000000-0000-0000-0000-00000000000b';
        entry uuid; d_entry uuid;
begin
  perform t.as_user(c);
  insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, created_by)
    values (t.get('site_a'), t.get('org_a'), t.get('post_type'), 'hello', 'Hello', c) returning id into entry;
  insert into t.ctx values ('entry', entry);

  perform t.as_user(b);
  perform t.eq((select count(*) from public.content_entries where id = entry), 0, 'B cannot read org A entries');

  perform t.as_user(d);
  insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, created_by)
    values (t.get('site_a'), t.get('org_a'), t.get('post_type'), 'draft-d', 'Draft D', d) returning id into d_entry;
  perform t.expect_error(format('update public.content_entries set status = %L where id = %L', 'published', d_entry), '42501', 'contributor cannot publish their own entry');
  perform t.expect_error(format('select public.publish_entry(%L)', d_entry), '42501', 'contributor cannot call publish_entry');
  perform t.expect_error(
    format('insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, created_by, status) values (%L, %L, %L, %L, %L, %L, %L)',
           t.get('site_a'), t.get('org_a'), t.get('post_type'), 'sneaky', 'Sneaky', d, 'published'),
    '42501', 'contributor cannot insert a published entry');
  update public.content_entries set title = 'hacked' where id = entry; -- not theirs: RLS filters to zero rows
  perform t.as_super();
  perform t.eq((select count(*) from public.content_entries where id = entry and title = 'Hello'), 1, 'contributor cannot edit another user''s entry');
end $$;

-- ---------------------------------------------------------------- media gating and publish
do $$
declare c uuid := '00000000-0000-0000-0000-00000000000c';
        asset uuid; ver uuid;
begin
  perform t.as_super();
  insert into public.media_assets (site_id, organization_id, kind, status, filename)
    values (t.get('site_a'), t.get('org_a'), 'image', 'PROCESSING', 'a.png') returning id into asset;

  perform t.as_user(c);
  insert into public.media_usage (asset_id, entry_id, site_id, organization_id, field_path)
    values (asset, t.get('entry'), t.get('site_a'), t.get('org_a'), 'featured');
  perform t.expect_error(format('select public.publish_entry(%L)', t.get('entry')), '55000', 'publish is blocked while referenced media is not READY');

  perform t.as_super();
  update public.media_assets set status = 'READY' where id = asset;

  perform t.as_user(c);
  ver := public.publish_entry(t.get('entry'));
  insert into t.ctx values ('ver', ver);
  perform t.as_super();
  perform t.eq((select count(*) from public.content_entries where id = t.get('entry') and status = 'published' and published_version_id = t.get('ver')), 1, 'editor publishes; entry points at the new snapshot');
  perform t.eq((select count(*) from public.audit_logs where action = 'content.publish' and resource_id = t.get('entry')::text), 1, 'publish is audit-logged');
end $$;

-- ---------------------------------------------------------------- anonymous access
do $$
declare c uuid := '00000000-0000-0000-0000-00000000000c';
begin
  perform t.as_anon();
  perform t.eq((select count(*) from public.content_versions where id = t.get('ver')), 1, 'anonymous can read the live published snapshot');
  perform t.expect_error('select count(*) from public.content_entries', '42501', 'anonymous cannot read content_entries (drafts live there)');
  perform t.expect_error('select count(*) from public.users', '42501', 'anonymous cannot read users');
  perform t.eq((select count(*) from public.media_assets), 1, 'anonymous sees only media referenced by published content');

  -- Editing after publish must not leak into the public snapshot.
  perform t.as_user(c);
  update public.content_entries set title = 'Hello, edited draft' where id = t.get('entry');
  perform t.as_anon();
  perform t.eq((select count(*) from public.content_versions where id = t.get('ver') and title = 'Hello'), 1, 'public snapshot is unchanged by later draft edits');

  -- Unpublishing hides the snapshot again.
  perform t.as_user(c);
  update public.content_entries set status = 'draft' where id = t.get('entry');
  perform t.as_anon();
  perform t.eq((select count(*) from public.content_versions where id = t.get('ver')), 0, 'unpublished entry is no longer readable anonymously');
end $$;

-- ---------------------------------------------------------------- server-owned data
do $$
declare c uuid := '00000000-0000-0000-0000-00000000000c';
begin
  perform t.as_user(c);
  perform t.expect_error('update public.media_assets set status = ''READY''', '42501', 'users cannot set media status');
  perform t.expect_error(format('insert into public.media_assets (site_id, organization_id, kind, filename) values (%L, %L, %L, %L)', t.get('site_a'), t.get('org_a'), 'image', 'x.png'), '42501', 'users cannot create media assets directly');
  perform t.expect_error(format('insert into public.audit_logs (organization_id, action, resource_type) values (%L, %L, %L)', t.get('org_a'), 'fake', 'x'), '42501', 'users cannot write audit logs');
  perform t.expect_error('select count(*) from public.users', '42501', 'authenticated users cannot read the users table (password hashes)');
  perform t.expect_error(format('update public.content_entries set published_version_id = null where id = %L', t.get('entry')), '42501', 'published pointer cannot be changed outside publish_entry');
  perform t.expect_error(format('delete from public.content_versions where id = %L', t.get('ver')), '42501', 'published snapshots cannot be deleted by users');
end $$;

-- ---------------------------------------------------------------- invitations
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a';
        e uuid := '00000000-0000-0000-0000-00000000000e';
        joined uuid;
begin
  perform t.as_user(a);
  insert into public.invitations (organization_id, email, role_key, token_hash, invited_by) values
    (t.get('org_a'), 'e@example.com', 'EDITOR', sha256(convert_to('tok-for-e', 'UTF8')), a),
    (t.get('org_a'), 'someone-else@example.com', 'EDITOR', sha256(convert_to('tok-for-other', 'UTF8')), a);

  perform t.as_user(e);
  perform t.expect_error('select public.accept_invitation(''tok-for-other'')', '22023', 'invitation for a different email is refused');
  perform t.expect_error('select public.accept_invitation(''nonsense'')', '22023', 'unknown token is refused');
  joined := public.accept_invitation('tok-for-e');
  perform t.as_super();
  perform t.eq((select count(*) from public.organization_members where organization_id = joined and user_id = e and role_key = 'EDITOR'), 1, 'valid invitation creates the membership');
  perform t.as_user(e);
  perform t.expect_error('select public.accept_invitation(''tok-for-e'')', '22023', 'invitation cannot be reused');
end $$;

-- ---------------------------------------------------------------- entry-scoped authoring (migration 0003)
do $$
declare c uuid := '00000000-0000-0000-0000-00000000000c';
        d uuid := '00000000-0000-0000-0000-00000000000d';
        d_entry uuid; asset uuid;
begin
  perform t.as_super();
  select id into d_entry from public.content_entries where slug = 'draft-d';
  select id into asset from public.media_assets where filename = 'a.png' limit 1;

  perform t.as_user(d);
  insert into public.seo_metadata (entry_id, site_id, organization_id, seo_title, meta_description)
    values (d_entry, t.get('site_a'), t.get('org_a'), 'My SEO title', 'My description');
  insert into public.media_usage (asset_id, entry_id, site_id, organization_id, field_path)
    values (asset, d_entry, t.get('site_a'), t.get('org_a'), 'body');
  insert into public.content_revisions (entry_id, site_id, organization_id, revision_number, title, fields, created_by)
    values (d_entry, t.get('site_a'), t.get('org_a'), 1, 'Draft D', '{}', d);
  perform t.eq(1, 1, 'contributor can set SEO, media usage and revisions on their own entry');

  perform t.expect_error(format('insert into public.seo_metadata (entry_id, site_id, organization_id, seo_title) values (%L, %L, %L, %L)', t.get('entry'), t.get('site_a'), t.get('org_a'), 'x'), '42501', 'contributor cannot set SEO on someone else''s entry');
  perform t.expect_error(format('insert into public.media_usage (asset_id, entry_id, site_id, organization_id, field_path) values (%L, %L, %L, %L, %L)', asset, t.get('entry'), t.get('site_a'), t.get('org_a'), 'hijack'), '42501', 'contributor cannot attach media to someone else''s entry');
  perform t.expect_error(format('insert into public.content_revisions (entry_id, site_id, organization_id, revision_number, title, fields) values (%L, %L, %L, 99, %L, %L)', t.get('entry'), t.get('site_a'), t.get('org_a'), 'x', '{}'), '42501', 'contributor cannot add revisions to someone else''s entry');
end $$;

-- ---------------------------------------------------------------- cross-tenant media references (migration 0004)
do $$
declare b uuid := '00000000-0000-0000-0000-00000000000b';
        asset_a uuid; b_type uuid; b_entry uuid;
begin
  perform t.as_super();
  select id into asset_a from public.media_assets where site_id = t.get('site_a') limit 1;
  select id into b_type from public.content_types where site_id = t.get('site_b') and key = 'post';
  insert into public.content_entries (site_id, organization_id, content_type_id, slug, title, created_by)
    values (t.get('site_b'), t.get('org_b'), b_type, 'b-entry', 'B entry', b) returning id into b_entry;

  perform t.as_user(b);
  perform t.expect_error(
    format('insert into public.media_usage (asset_id, entry_id, site_id, organization_id, field_path) values (%L, %L, %L, %L, %L)', asset_a, b_entry, t.get('site_b'), t.get('org_b'), 'body'),
    '23503', 'an entry cannot reference another site''s media asset');
  perform t.as_super();
  perform t.expect_error(
    format('update public.content_entries set featured_media_id = %L where id = %L', asset_a, b_entry),
    '23503', 'featured media must belong to the same site');
end $$;

-- ---------------------------------------------------------------- unpublish permission (migration 0004)
do $$
declare d uuid := '00000000-0000-0000-0000-00000000000d';
        d_entry uuid;
begin
  perform t.as_super();
  select id into d_entry from public.content_entries where slug = 'draft-d';
  -- Simulate a published entry owned by the contributor (they cannot publish it themselves).
  perform set_config('nexus.publishing', 'on', true);
  update public.content_entries set status = 'published', published_at = now() where id = d_entry;
  perform set_config('nexus.publishing', 'off', true);
  perform t.as_user(d);
  perform t.expect_error(format('update public.content_entries set status = %L where id = %L', 'draft', d_entry), '42501', 'contributor cannot unpublish even their own entry');
  perform t.as_super();
  update public.content_entries set status = 'draft', published_at = null where id = d_entry;
end $$;

-- ---------------------------------------------------------------- member management (migration 0005)
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a';
        b uuid := '00000000-0000-0000-0000-00000000000b';
        c uuid := '00000000-0000-0000-0000-00000000000c';
begin
  -- The only organization admin of org A is A.
  perform t.as_user(a);
  perform t.expect_error(format('update public.organization_members set role_key = %L where organization_id = %L and user_id = %L', 'EDITOR', t.get('org_a'), a), '23514', 'the last organization admin cannot be demoted');
  perform t.expect_error(format('delete from public.organization_members where organization_id = %L and user_id = %L', t.get('org_a'), a), '23514', 'the last organization admin cannot leave');

  -- With a second admin, either can leave or be demoted.
  perform t.as_super();
  update public.organization_members set role_key = 'ORGANIZATION_ADMIN' where organization_id = t.get('org_a') and user_id = c;
  perform t.as_user(c);
  delete from public.organization_members where organization_id = t.get('org_a') and user_id = a; -- C removes A: allowed, C remains admin
  perform t.as_super();
  perform t.eq((select count(*) from public.organization_members where organization_id = t.get('org_a') and user_id = a), 0, 'an admin can be removed while another admin remains');
  insert into public.organization_members (organization_id, user_id, role_key) values (t.get('org_a'), a, 'ORGANIZATION_ADMIN');
  update public.organization_members set role_key = 'EDITOR' where organization_id = t.get('org_a') and user_id = c;

  -- Rank: an organization admin passes the policy but still cannot change a member with a higher role.
  perform t.as_super();
  update public.organization_members set role_key = 'SUPER_ADMIN' where organization_id = t.get('org_a') and user_id = c;
  perform t.as_user(a);
  perform t.expect_error(format('delete from public.organization_members where organization_id = %L and user_id = %L', t.get('org_a'), c), '42501', 'an org admin cannot remove a member with a higher role');
  perform t.expect_error(format('update public.organization_members set role_key = %L where organization_id = %L and user_id = %L', 'VIEWER', t.get('org_a'), c), '42501', 'an org admin cannot demote a member with a higher role');
  perform t.as_super();
  update public.organization_members set role_key = 'EDITOR' where organization_id = t.get('org_a') and user_id = c;
end $$;

-- ---------------------------------------------------------------- public reads and public media
do $$
declare c uuid := '00000000-0000-0000-0000-00000000000c';
        asset uuid; asset2 uuid;
begin
  perform t.as_super();
  select id into asset from public.media_assets where filename = 'a.png' limit 1;
  insert into public.media_assets (site_id, organization_id, kind, status, filename)
    values (t.get('site_a'), t.get('org_a'), 'image', 'READY', 'second.png') returning id into asset2;
  insert into public.media_variants (asset_id, site_id, organization_id, variant, format, width, height, size_bytes, storage_key)
    select x.a, t.get('site_a'), t.get('org_a'), v.variant, 'webp', 10, 10, 100, 'processed/x/' || x.a::text || '/' || v.variant || '.webp'
    from (values (asset), (asset2)) as x(a), (values ('original'), ('small')) as v(variant);

  perform t.as_anon();
  perform t.eq((select count(*) from public.get_published_entry('org-a', 'site-a', 'post', 'hello')), 0, 'unpublished entry is invisible to public reads');
  perform t.eq((select count(*) from public.media_variants where asset_id = asset2), 0, 'media not referenced by published content is not public');

  perform t.as_user(c);
  update public.content_entries set featured_media_id = asset2 where id = t.get('entry');
  perform public.publish_entry(t.get('entry'));

  perform t.as_anon();
  perform t.eq((select count(*) from public.get_published_entry('org-a', 'site-a', 'post', 'hello')), 1, 'published entry is readable via get_published_entry');
  perform t.eq((select count(*) from public.get_published_entry('ORG-A', 'Site-A', 'post', 'hello')), 1, 'slug lookup is case-insensitive');
  perform t.eq((select count(*) from public.get_published_entry('org-b', 'site-a', 'post', 'hello')), 0, 'org slug must match');
  perform t.eq((select count(*) from public.get_published_entry('org-a', 'site-a', 'post', 'draft-d')), 0, 'unpublished slug is invisible');
  perform t.eq((select count(*) from public.get_published_entry('org-a', 'site-a', 'post', 'hello') where title = 'Hello, edited draft'), 1, 'public read returns the published snapshot');
  perform t.eq((select count(*) from public.list_published_entries('org-a', 'site-a', 'post')), 1, 'list_published_entries lists live entries only');
  perform t.eq((select count(*) from public.list_published_entries('org-a', 'site-a', 'post') where featured_media_id = asset2), 1, 'featured media is frozen into the snapshot');
  perform t.eq((select count(*) from public.media_variants where asset_id = asset2 and variant = 'small'), 1, 'publishing makes the featured image variants public');
  perform t.eq((select count(*) from public.media_variants where asset_id in (asset, asset2) and variant = 'original'), 0, 'originals are never public, even for public assets');
  perform t.eq((select count(*) from public.get_public_site('org-a', 'site-a')), 1, 'get_public_site resolves by slugs');
  perform t.expect_error('select * from public.sites', '42501', 'anonymous still cannot read tables directly');
end $$;

do $$ begin raise notice 'ALL DATABASE TESTS PASSED'; end $$;
rollback;
