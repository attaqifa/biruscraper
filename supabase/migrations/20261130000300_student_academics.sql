begin;

create table birus_private.student_academics (
  user_id uuid not null references public.birus_accounts on delete cascade,
  kind text not null check (kind in ('attendance', 'krs')),
  data jsonb check (data is null or jsonb_typeof(data) = 'object'),
  checked_at timestamptz,
  failed boolean not null,
  primary key (user_id, kind),
  check ((data is null) = (checked_at is null))
);
alter table birus_private.student_academics enable row level security;
revoke all on table birus_private.student_academics from public, anon, authenticated, service_role;

create function public.birus_save_academics(p_user uuid, p_token uuid, p_attendance jsonb, p_krs jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found or not public.birus_lease_active(p_user, p_token) then return false; end if;

  insert into birus_private.student_academics as a (user_id, kind, data, checked_at, failed)
  select p_user, entry.kind, entry.data, case when entry.data is not null then now() end, entry.data is null
  from (values ('attendance', nullif(p_attendance, 'null'::jsonb)), ('krs', nullif(p_krs, 'null'::jsonb))) entry(kind, data)
  on conflict (user_id, kind) do update set
    data = coalesce(excluded.data, a.data),
    checked_at = coalesce(excluded.checked_at, a.checked_at),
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
      from birus_private.weekly_schedules s where s.user_id = a.user_id),
    'quizzes', coalesce((select jsonb_agg(to_jsonb(q) - 'user_id' order by q.course_key, q.id)
      from birus_private.quizzes q where q.user_id = a.user_id), '[]'::jsonb),
    'academics', (select jsonb_object_agg(s.kind, to_jsonb(s) - 'user_id' - 'kind')
      from birus_private.student_academics s where s.user_id = a.user_id)
  ) from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

revoke execute on function public.birus_save_academics(uuid, uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.birus_save_academics(uuid, uuid, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
