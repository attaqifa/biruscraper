begin;

-- Keep the UUID and LMS data of each account already bound to a campus identity.
alter table public.birus_accounts drop constraint birus_accounts_user_id_fkey;
alter table public.birus_accounts alter column user_id set default gen_random_uuid();
revoke select on public.birus_accounts, public.birus_courses, public.birus_assignments from authenticated;
drop policy owner_reads_account on public.birus_accounts;
drop policy owner_reads_courses on public.birus_courses;
drop policy owner_reads_assignments on public.birus_assignments;
drop function public.birus_snapshot();

create table birus_private.web_sessions (
  session_hash text primary key check (session_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid not null references public.birus_accounts on delete cascade,
  expires_at timestamptz not null
);
create index birus_web_sessions_expiry on birus_private.web_sessions (expires_at);
create index birus_web_sessions_owner on birus_private.web_sessions (user_id);

create table birus_private.login_windows (
  limiter text primary key,
  window_start timestamptz not null,
  attempts integer not null check (attempts >= 0)
);
alter table birus_private.web_sessions enable row level security;
alter table birus_private.login_windows enable row level security;

create function public.birus_allow_campus_attempt(p_campus_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare stamp timestamptz := clock_timestamp(); global_window birus_private.login_windows;
begin
  if p_campus_key is null or p_campus_key !~ '^[a-f0-9]{64}$' then return false; end if;
  insert into birus_private.login_windows values ('all', stamp, 0) on conflict (limiter) do nothing;
  select * into global_window from birus_private.login_windows where limiter = 'all' for update;
  if global_window.window_start > stamp - interval '1 minute' and global_window.attempts >= 20 then return false; end if;

  insert into birus_private.login_windows as w values ('campus:' || p_campus_key, stamp, 1)
  on conflict (limiter) do update set
    window_start = case when w.window_start <= stamp - interval '10 minutes' then stamp else w.window_start end,
    attempts = case when w.window_start <= stamp - interval '10 minutes' then 1 else w.attempts + 1 end
  where w.window_start <= stamp - interval '10 minutes' or w.attempts < 5;
  if not found then return false; end if;

  update birus_private.login_windows set
    window_start = case when global_window.window_start <= stamp - interval '1 minute' then stamp else global_window.window_start end,
    attempts = case when global_window.window_start <= stamp - interval '1 minute' then 1 else global_window.attempts + 1 end
    where limiter = 'all';
  delete from birus_private.login_windows where window_start < stamp - interval '1 day';
  return true;
end;
$$;

create function public.birus_campus_owner(p_campus_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if p_campus_key is null or p_campus_key !~ '^[a-f0-9]{64}$' then return null; end if;
  -- Serialize first sign-ins with the same verified campus identity.
  perform pg_advisory_xact_lock(hashtextextended(p_campus_key, 736016));
  select c.user_id into owner from birus_private.credentials c where campus_key = p_campus_key;
  if not found then
    insert into public.birus_accounts default values returning user_id into owner;
    insert into birus_private.credentials (user_id, campus_key) values (owner, p_campus_key);
  end if;
  return owner;
end;
$$;

create function public.birus_open_web_session(p_user uuid, p_campus_key text, p_session_hash text, p_sealed text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare current_version uuid;
begin
  select a.version into current_version from public.birus_accounts a join birus_private.credentials c using (user_id)
    where a.user_id = p_user and c.campus_key = p_campus_key for update of a;
  if not found then return false; end if;
  if p_sealed is not null and not public.birus_link(p_user, current_version, p_campus_key, p_sealed) then return false; end if;
  delete from birus_private.web_sessions where expires_at <= now();
  insert into birus_private.web_sessions values (p_session_hash, p_user, now() + interval '7 days');
  return true;
end;
$$;

create function birus_private.session_owner(p_session_hash text) returns uuid
language sql stable set search_path = '' as $$
  select user_id from birus_private.web_sessions where session_hash = p_session_hash and expires_at > now();
$$;
revoke execute on function birus_private.session_owner(text) from public, anon, authenticated, service_role;

create function public.birus_session_snapshot(p_session_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account', to_jsonb(a) - 'user_id' - 'version',
    'courses', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.name, c.course_key)
      from public.birus_courses c where c.user_id = a.user_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id' - 'archived_at' order by t.course_key, t.id)
      from public.birus_assignments t where t.user_id = a.user_id and t.archived_at is null), '[]'::jsonb)
  ) from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

create function public.birus_session_link(p_session_hash text, p_campus_key text, p_user uuid, p_version uuid, p_sealed text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user is distinct from birus_private.session_owner(p_session_hash) then return false; end if;
  return public.birus_link(p_user, p_version, p_campus_key, p_sealed);
end;
$$;

create function public.birus_session_member(p_session_hash text, p_campus_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('userId', a.user_id, 'version', a.version)
    from public.birus_accounts a join birus_private.credentials c using (user_id)
    where a.user_id = birus_private.session_owner(p_session_hash) and c.campus_key = p_campus_key;
$$;

create function public.birus_session_refresh(p_session_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return null; end if;
  return jsonb_build_object('jobId', public.birus_request_sync(owner));
end;
$$;

create function public.birus_session_disconnect(p_session_hash text) returns boolean
language sql security definer set search_path = '' as $$
  select public.birus_disconnect(birus_private.session_owner(p_session_hash));
$$;

create function public.birus_end_web_session(p_session_hash text) returns void
language sql security definer set search_path = '' as $$
  delete from birus_private.web_sessions where session_hash = p_session_hash;
$$;

revoke execute on function public.birus_allow_campus_attempt(text), public.birus_campus_owner(text),
  public.birus_open_web_session(uuid, text, text, text), public.birus_session_snapshot(text),
  public.birus_session_link(text, text, uuid, uuid, text), public.birus_session_member(text, text), public.birus_session_refresh(text),
  public.birus_session_disconnect(text), public.birus_end_web_session(text) from public, anon, authenticated, service_role;
grant execute on function public.birus_allow_campus_attempt(text), public.birus_campus_owner(text),
  public.birus_open_web_session(uuid, text, text, text), public.birus_session_snapshot(text),
  public.birus_session_link(text, text, uuid, uuid, text), public.birus_session_member(text, text), public.birus_session_refresh(text),
  public.birus_session_disconnect(text), public.birus_end_web_session(text) to service_role;

notify pgrst, 'reload schema';
commit;
