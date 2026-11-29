-- media_usage must only reference assets of the same site. Previously the foreign key was on asset_id alone,
-- so a user who knew another tenant's asset id could attach it to their own entry, and publish_entry would then
-- have marked that foreign asset public. A composite key makes cross-site references impossible.
alter table public.media_usage drop constraint media_usage_asset_id_fkey;
alter table public.media_usage
  add constraint media_usage_asset_site_fkey
  foreign key (asset_id, site_id) references public.media_assets (id, site_id) on delete cascade;

-- Taking a published entry offline needs the same permission as publishing it. Before this, anyone who could
-- edit an entry (including a contributor on their own entry) could flip it from published back to draft.
create or replace function private.enforce_publish_permission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.current_user_id() is null then
    return new; -- service role / internal jobs (scheduler) are trusted
  end if;
  if (new.status in ('published', 'scheduled') and (tg_op = 'INSERT' or old.status is distinct from new.status))
     or (tg_op = 'UPDATE' and old.status = 'published' and new.status <> 'published') then
    if not (
      private.has_permission(new.organization_id, new.site_id, 'content.publish')
      or (new.created_by = private.current_user_id()
          and private.has_permission(new.organization_id, new.site_id, 'content.publish_own'))
    ) then
      raise exception 'insufficient permission to publish or unpublish' using errcode = '42501';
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
