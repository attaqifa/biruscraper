begin;

create schema if not exists birus_private;
revoke all on schema birus_private from public, anon, authenticated, service_role;

-- A row is added by the operator after inviting the matching Supabase Auth user.
create table public.birus_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  connection text not null default 'disconnected' check (connection in ('connected', 'disconnected', 'reconnect')),
  sync text not null default 'idle' check (sync in ('idle', 'queued', 'running', 'complete', 'partial', 'failed')),
  last_attempt_at timestamptz,
  last_complete_at timestamptz
);

create table public.birus_courses (
  user_id uuid not null references public.birus_accounts on delete cascade,
  course_key text not null,
  name text not null,
  state text not null check (state in ('complete', 'partial', 'unlinked', 'failed')),
  checked_at timestamptz not null,
  last_complete_at timestamptz,
  primary key (user_id, course_key)
);

create table public.birus_assignments (
  user_id uuid not null,
  id text not null check (id ~ '^[1-9][0-9]*$'),
  course_key text not null,
  title text not null,
  submission text not null check (submission in ('submitted', 'not_submitted', 'draft', 'unknown')),
  status_text text not null,
  grading_text text,
  due_text text,
  checked_at timestamptz not null,
  archived_at timestamptz,
  primary key (user_id, id),
  foreign key (user_id, course_key) references public.birus_courses on delete cascade
);

create index birus_assignments_by_course on public.birus_assignments (user_id, course_key);

-- The keyed fingerprint reserves one campus identity per account even after disconnect.
create table birus_private.credentials (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  campus_key text not null unique check (campus_key ~ '^[a-f0-9]{64}$'),
  sealed text check (length(sealed) between 1 and 4096)
);

-- The primary key coalesces manual and scheduled requests for each owner.
create table birus_private.jobs (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  job_id uuid not null default gen_random_uuid(),
  run_after timestamptz not null default now(),
  lease_until timestamptz,
  token uuid,
  attempts integer not null default 0,
  completed_courses text[] not null default '{}',
  check ((token is null) = (lease_until is null))
);

alter table public.birus_accounts enable row level security;
alter table public.birus_courses enable row level security;
alter table public.birus_assignments enable row level security;
revoke all on public.birus_accounts, public.birus_courses, public.birus_assignments from public, anon, authenticated, service_role;
grant select on public.birus_accounts, public.birus_courses, public.birus_assignments to authenticated;
create policy owner_reads_account on public.birus_accounts for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_reads_courses on public.birus_courses for select to authenticated using ((select auth.uid()) = user_id);
create policy owner_reads_assignments on public.birus_assignments for select to authenticated using ((select auth.uid()) = user_id);

create function public.birus_snapshot() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'account', to_jsonb(a) - 'user_id' - 'version',
    'courses', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.name, c.course_key)
      from public.birus_courses c where c.user_id = a.user_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id' - 'archived_at' order by t.course_key, t.id)
      from public.birus_assignments t where t.user_id = a.user_id and t.archived_at is null), '[]'::jsonb)
  ) from public.birus_accounts a where a.user_id = (select auth.uid());
$$;

create function public.birus_link(p_user uuid, p_version uuid, p_campus_key text, p_sealed text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_sealed is null then return false; end if;
  perform 1 from public.birus_accounts where user_id = p_user and version = p_version for update;
  if not found then return false; end if;

  insert into birus_private.credentials as c (user_id, campus_key, sealed)
  values (p_user, p_campus_key, p_sealed)
  on conflict (user_id) do update set sealed = excluded.sealed where c.campus_key = excluded.campus_key;
  if not found then return false; end if;

  update public.birus_accounts set version = gen_random_uuid(), connection = 'connected', sync = 'queued' where user_id = p_user;
  delete from birus_private.jobs where user_id = p_user;
  insert into birus_private.jobs (user_id) values (p_user);
  return true;
exception when unique_violation then
  return false;
end;
$$;

create function public.birus_disconnect(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.birus_accounts set version = gen_random_uuid(), connection = 'disconnected', sync = 'idle' where user_id = p_user;
  if not found then return false; end if;
  update birus_private.credentials set sealed = null where user_id = p_user;
  delete from birus_private.jobs where user_id = p_user;
  return true;
end;
$$;

create function public.birus_request_sync(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare requested uuid;
begin
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found then return null; end if;
  update birus_private.jobs set run_after = least(run_after, now()) where user_id = p_user returning job_id into requested;
  update public.birus_accounts set sync = 'queued' where user_id = p_user and sync <> 'running';
  return requested;
end;
$$;

create function public.birus_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid; claim birus_private.jobs; box text;
begin
  -- Serialize admission so concurrent invocations cannot exceed two campus workers.
  if not pg_try_advisory_xact_lock(736015, 1) then return null; end if;
  if (select count(*) from birus_private.jobs where lease_until > clock_timestamp()) >= 2 then return null; end if;
  select a.user_id into owner
  from public.birus_accounts a join birus_private.jobs j using (user_id) join birus_private.credentials c using (user_id)
  where a.connection = 'connected' and c.sealed is not null and j.run_after <= now()
    and (j.lease_until is null or j.lease_until <= now())
  order by greatest(j.run_after, j.lease_until), a.user_id limit 1 for update of a skip locked;
  if not found then return null; end if;

  select sealed into box from birus_private.credentials where user_id = owner;
  if box is null then return null; end if;
  update birus_private.jobs set token = gen_random_uuid(), lease_until = now() + interval '135 seconds', attempts = attempts + 1
    where user_id = owner and run_after <= now() and (lease_until is null or lease_until <= now()) returning * into claim;
  if not found then return null; end if;
  update public.birus_accounts set sync = 'running', last_attempt_at = now() where user_id = owner;
  return jsonb_build_object('user_id', owner, 'token', claim.token, 'sealed', box, 'completed_courses', claim.completed_courses);
end;
$$;

create function public.birus_lease_active(p_user uuid, p_token uuid) returns boolean
language sql volatile security definer set search_path = '' as $$
  select exists (select 1 from birus_private.jobs where user_id = p_user and token = p_token and lease_until > clock_timestamp());
$$;

create function public.birus_save_course(p_user uuid, p_token uuid, p_course jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare key text := p_course->>'key'; course_state text := p_course->>'state';
begin
  -- Lock the owner first, as in claim, disconnect, and finish.
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found or not public.birus_lease_active(p_user, p_token) then return false; end if;

  insert into public.birus_courses as c (user_id, course_key, name, state, checked_at, last_complete_at)
  values (p_user, key, p_course->>'name', course_state, now(), case when course_state = 'complete' then now() end)
  on conflict (user_id, course_key) do update set name = excluded.name, state = excluded.state,
    checked_at = excluded.checked_at, last_complete_at = coalesce(excluded.last_complete_at, c.last_complete_at);

  insert into public.birus_assignments as a (user_id, id, course_key, title, submission, status_text, grading_text, due_text, checked_at)
  select p_user, t.id, key, t.title, t.submission, t.status_text, t.grading_text, t.due_text, t.checked_at
  from jsonb_to_recordset(p_course->'assignments') as t(id text, title text, submission text, status_text text,
    grading_text text, due_text text, checked_at timestamptz)
  on conflict (user_id, id) do update set course_key = excluded.course_key, title = excluded.title,
    submission = excluded.submission, status_text = excluded.status_text, grading_text = excluded.grading_text,
    due_text = excluded.due_text, checked_at = excluded.checked_at, archived_at = null
  where excluded.submission <> 'unknown' or a.submission = 'unknown' or a.archived_at is not null;

  if course_state = 'complete' then
    update public.birus_assignments set archived_at = now()
      where user_id = p_user and course_key = key and archived_at is null
      and not ((p_course->'listed') ? id);
    update birus_private.jobs set completed_courses = array_append(completed_courses, key)
      where user_id = p_user and not (key = any(completed_courses));
  end if;
  return true;
end;
$$;

create function public.birus_finish(p_user uuid, p_token uuid, p_state text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found or not public.birus_lease_active(p_user, p_token) then return false; end if;
  if p_state = 'reconnect' then
    update public.birus_accounts set connection = 'reconnect', sync = 'failed' where user_id = p_user;
    update birus_private.credentials set sealed = null where user_id = p_user;
    delete from birus_private.jobs where user_id = p_user;
    return true;
  end if;

  if p_state not in ('complete', 'partial', 'failed') or p_state is null then raise exception 'invalid sync state'; end if;
  update public.birus_accounts set sync = p_state,
    last_complete_at = case when p_state = 'complete' then now() else last_complete_at end where user_id = p_user;
  update birus_private.jobs set token = null, lease_until = null,
    job_id = case when p_state = 'complete' or attempts >= 3 then gen_random_uuid() else job_id end,
    run_after = now() + case when p_state = 'complete' or attempts >= 3 then interval '30 minutes'
      else interval '1 minute' * attempts end,
    completed_courses = case when p_state = 'complete' or attempts >= 3 then '{}' else completed_courses end,
    attempts = case when p_state = 'complete' or attempts >= 3 then 0 else attempts end where user_id = p_user;
  return true;
end;
$$;

revoke execute on function public.birus_snapshot() from public, anon, authenticated, service_role;
grant execute on function public.birus_snapshot() to authenticated;
revoke execute on function public.birus_link(uuid, uuid, text, text), public.birus_disconnect(uuid),
  public.birus_request_sync(uuid), public.birus_claim(), public.birus_lease_active(uuid, uuid),
  public.birus_save_course(uuid, uuid, jsonb), public.birus_finish(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.birus_link(uuid, uuid, text, text), public.birus_disconnect(uuid),
  public.birus_request_sync(uuid), public.birus_claim(), public.birus_lease_active(uuid, uuid),
  public.birus_save_course(uuid, uuid, jsonb), public.birus_finish(uuid, uuid, text) to service_role;

commit;
