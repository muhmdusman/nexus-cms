-- Member management rules.

-- 1. Changes to a membership: nobody may alter a member who outranks them, and an organization can never lose
--    its last ORGANIZATION_ADMIN (demotion, removal or leaving). Deleting the organization itself is allowed.
create function private.guard_member_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := private.current_user_id();
  caller_rank int;
  target_rank int;
begin
  if caller is not null and not private.is_platform_admin()
     and coalesce(current_setting('nexus.trusted_rpc', true), '') <> 'on' then
    select max(r.rank) into caller_rank
      from public.organization_members m join public.roles r on r.key = m.role_key
      where m.organization_id = old.organization_id and m.user_id = caller;
    select rank into target_rank from public.roles where key = old.role_key;
    -- Leaving an organization yourself is always allowed (subject to the last-admin rule below).
    if old.user_id <> caller and coalesce(caller_rank, 0) < target_rank then
      raise exception 'cannot change a member who has a higher role than you' using errcode = '42501';
    end if;
  end if;

  if old.role_key = 'ORGANIZATION_ADMIN'
     and (tg_op = 'DELETE' or new.role_key <> 'ORGANIZATION_ADMIN')
     and exists (select 1 from public.organizations o where o.id = old.organization_id)
     and not exists (
       select 1 from public.organization_members m
       where m.organization_id = old.organization_id and m.role_key = 'ORGANIZATION_ADMIN' and m.user_id <> old.user_id
     ) then
    raise exception 'an organization must keep at least one organization admin' using errcode = '23514';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger org_members_guard_change before update or delete on public.organization_members
  for each row execute function private.guard_member_change();

-- 2. Accepting an invitation proves control of the invited mailbox (the token was only sent there), so it also
--    verifies the address. Without this, a person who signs up with email verification off could never accept.
create or replace function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations; u_email text;
begin
  if private.current_user_id() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select email::text into u_email from public.users where id = private.current_user_id();
  select * into inv from public.invitations
    where token_hash = sha256(convert_to(p_token, 'UTF8')) and status = 'pending' and expires_at > now() for update;
  if not found or u_email is null or lower(inv.email::text) <> lower(u_email) then
    raise exception 'invalid or expired invitation' using errcode = '22023';
  end if;
  update public.users set email_verified_at = coalesce(email_verified_at, now()) where id = private.current_user_id();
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
  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id, metadata)
    values (inv.organization_id, private.current_user_id(), 'invitation.accept', 'invitation', inv.id::text, jsonb_build_object('role', inv.role_key));
  return inv.organization_id;
end $$;
