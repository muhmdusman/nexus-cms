-- OPTIONAL: apply only on Supabase-backed deployments, after database/migrations.
-- Mirrors Supabase Auth users into public.users so NEXUS RLS and foreign keys work unchanged.
-- STATUS: unexecuted draft.

create function private.sync_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, email, email_verified_at, external_provider, external_subject)
  values (new.id, new.email, new.email_confirmed_at, 'supabase', new.id::text)
  on conflict (id) do update
    set email = excluded.email, email_verified_at = excluded.email_verified_at;
  return new;
end $$;

create trigger nexus_sync_auth_user
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function private.sync_auth_user();

-- Backfill users that existed before the trigger.
insert into public.users (id, email, email_verified_at, external_provider, external_subject)
select id, email, email_confirmed_at, 'supabase', id::text from auth.users
on conflict (id) do nothing;
