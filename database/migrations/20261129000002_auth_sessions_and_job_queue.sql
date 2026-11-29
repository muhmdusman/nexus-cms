-- Tables backing the default (local) auth provider and the Postgres job queue.
-- Both are server-only: RLS enabled, no policies, no grants to anon/authenticated.

create table public.auth_sessions (
  token_hash text primary key,                 -- sha256 of the opaque session token
  user_id uuid not null references public.users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index auth_sessions_user_idx on public.auth_sessions (user_id);
create index auth_sessions_expires_idx on public.auth_sessions (expires_at);

create table public.auth_tokens (
  token_hash text primary key,                 -- sha256 of the emailed single-use token
  user_id uuid not null references public.users (id) on delete cascade,
  purpose text not null check (purpose in ('verify_email', 'reset_password')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index auth_tokens_user_idx on public.auth_tokens (user_id);

alter table public.auth_sessions enable row level security;
alter table public.auth_tokens enable row level security;
revoke all on public.auth_sessions, public.auth_tokens from anon, authenticated;
grant all on public.auth_sessions, public.auth_tokens to service_role;

-- Job queue (kind = handler name). Statuses used: queued, running (leased), succeeded, dead.
alter table public.background_jobs
  add column idempotency_key text,
  add column max_attempts int not null default 5 check (max_attempts between 1 and 50),
  add column lease_until timestamptz;

-- A key is unique among live jobs. Completed jobs keep it, so re-enqueueing a finished job is a no-op.
create unique index background_jobs_idempotency_idx
  on public.background_jobs (idempotency_key)
  where idempotency_key is not null and status <> 'dead';

drop index public.background_jobs_due_idx;
create index background_jobs_due_idx on public.background_jobs (run_at) where status in ('queued', 'running');
