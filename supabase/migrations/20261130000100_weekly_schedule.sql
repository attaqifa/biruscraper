begin;

create table birus_private.weekly_schedules (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  week jsonb,
  checked_at timestamptz,
  failed boolean not null,
  check ((week is null) = (checked_at is null)),
  check (week is null or coalesce(jsonb_typeof(week) = 'object'
    and jsonb_typeof(week->'meetings') = 'array', false))
);

alter table birus_private.weekly_schedules enable row level security;
revoke all on table birus_private.weekly_schedules from public, anon, authenticated, service_role;

create function public.birus_save_schedule(p_user uuid, p_token uuid, p_schedule jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Use the same owner lock as save_course and disconnect.
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found or not public.birus_lease_active(p_user, p_token) then return false; end if;

  insert into birus_private.weekly_schedules as s (user_id, week, checked_at, failed)
  values (p_user, p_schedule, case when p_schedule is not null then now() end, p_schedule is null)
  on conflict (user_id) do update set
    week = coalesce(excluded.week, s.week),
    checked_at = coalesce(excluded.checked_at, s.checked_at),
    failed = excluded.failed;
  return true;
end;
$$;

create or replace function public.birus_session_snapshot(p_session_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account', to_jsonb(a) - 'user_id' - 'version',
    'courses', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.name, c.course_key)
      from public.birus_courses c where c.user_id = a.user_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id' - 'archived_at' order by t.course_key, t.id)
      from public.birus_assignments t where t.user_id = a.user_id and t.archived_at is null), '[]'::jsonb),
    'schedule', (select jsonb_build_object('week', s.week, 'checked_at', s.checked_at, 'failed', s.failed)
      from birus_private.weekly_schedules s where s.user_id = a.user_id)
  ) from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

revoke execute on function public.birus_save_schedule(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.birus_save_schedule(uuid, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
