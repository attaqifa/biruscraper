begin;

-- One key per app, so connecting another assistant no longer disconnects the first.
-- Keys issued before this migration belong to an unknown app and are kept as 'lama'.
alter table birus_private.agent_tokens
  add column app text not null default 'lama' check (app in ('claude', 'codex', 'antigravity', 'lama')),
  add column last_used_at timestamptz,
  drop constraint agent_tokens_pkey,
  add primary key (user_id, app);

-- The campus read budget stays per member: more keys must not mean more SIAKAD logins.
create table birus_private.agent_campus_limits (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  campus_window timestamptz not null,
  campus_calls integer not null
);
alter table birus_private.agent_campus_limits enable row level security;
insert into birus_private.agent_campus_limits (user_id, campus_window, campus_calls)
  select user_id, campus_window, campus_calls from birus_private.agent_tokens where campus_calls > 0;
alter table birus_private.agent_tokens drop column campus_window, drop column campus_calls;

create or replace function public.birus_agent_read(p_token_hash text, p_assignment_id text, p_file_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.agent_owner(p_token_hash); cached jsonb; calls integer; opened timestamptz;
begin
  if owner is null then return null; end if;
  select r.body into cached from birus_private.agent_reads r
  where r.user_id = owner and r.assignment_id = p_assignment_id and r.file_id = coalesce(p_file_id, '')
    and r.read_at > now() - case when coalesce(p_file_id, '') = '' then interval '30 minutes' else interval '1 day' end;
  if cached is not null then return jsonb_build_object('cached', cached); end if;

  insert into birus_private.agent_campus_limits as l (user_id, campus_window, campus_calls) values (owner, now(), 1)
  on conflict (user_id) do update set
    campus_calls = case when l.campus_window > now() - interval '10 minutes' then l.campus_calls + 1 else 1 end,
    campus_window = case when l.campus_window > now() - interval '10 minutes' then l.campus_window else now() end
  returning l.campus_calls, l.campus_window into calls, opened;
  return jsonb_build_object('allowed', calls <= 10, 'retryAt', opened + interval '10 minutes');
end;
$$;

-- A key in use stays valid: each use pushes the expiry 90 days out, written at most once an hour.
create function public.birus_agent_touch(p_token_hash text) returns void
language sql security definer set search_path = '' as $$
  update birus_private.agent_tokens set last_used_at = now(), expires_at = now() + interval '90 days'
  where token_hash = p_token_hash and expires_at > now()
    and (last_used_at is null or last_used_at < now() - interval '1 hour');
$$;

-- The defaults keep the previously deployed API working until the new code is live.
drop function public.birus_issue_agent_token(text, text);
create function public.birus_issue_agent_token(p_session_hash text, p_token_hash text, p_app text default 'lama') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash); expiry timestamptz := now() + interval '90 days';
begin
  if owner is null then return null; end if;
  insert into birus_private.agent_tokens (user_id, app, token_hash, expires_at, materials_enabled)
  values (owner, p_app, p_token_hash, expiry, true)
  on conflict (user_id, app) do update set token_hash = excluded.token_hash, created_at = now(),
    expires_at = excluded.expires_at, last_used_at = null, materials_enabled = true;
  return jsonb_build_object('createdAt', now(), 'expiresAt', expiry);
end;
$$;

create or replace function public.birus_agent_token_status(p_session_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'token', (select jsonb_build_object('createdAt', t.created_at, 'expiresAt', t.expires_at)
      from birus_private.agent_tokens t where t.user_id = a.user_id and t.expires_at > now()
      order by t.created_at desc limit 1),
    'keys', coalesce((select jsonb_agg(jsonb_build_object('app', t.app, 'createdAt', t.created_at,
        'expiresAt', t.expires_at, 'lastUsedAt', t.last_used_at) order by t.app)
      from birus_private.agent_tokens t where t.user_id = a.user_id and t.expires_at > now()), '[]'::jsonb))
  from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

drop function public.birus_revoke_agent_token(text);
create function public.birus_revoke_agent_token(p_session_hash text, p_app text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return false; end if;
  delete from birus_private.agent_tokens where user_id = owner and (p_app is null or app = p_app);
  return true;
end;
$$;

revoke execute on function public.birus_agent_touch(text), public.birus_issue_agent_token(text, text, text),
  public.birus_revoke_agent_token(text, text) from public, anon, authenticated, service_role;
grant execute on function public.birus_agent_touch(text), public.birus_issue_agent_token(text, text, text),
  public.birus_revoke_agent_token(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
