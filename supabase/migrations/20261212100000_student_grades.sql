begin;

-- Grades join attendance and KRS as a third SIAKAD source. They stay in birus_private: the owner's web snapshot
-- reads them, agent keys do not.
alter table birus_private.student_academics drop constraint student_academics_kind_check;
alter table birus_private.student_academics add constraint student_academics_kind_check
  check (kind in ('attendance', 'krs', 'grades'));

-- p_grades defaults to null so a worker deployed before this migration keeps saving attendance and KRS.
drop function public.birus_save_academics(uuid, uuid, jsonb, jsonb);
create function public.birus_save_academics(p_user uuid, p_token uuid, p_attendance jsonb, p_krs jsonb,
  p_grades jsonb default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found or not public.birus_lease_active(p_user, p_token) then return false; end if;

  -- A source that could not be read keeps its last data and is marked failed.
  insert into birus_private.student_academics as a (user_id, kind, data, checked_at, failed)
  select p_user, entry.kind, entry.data, case when entry.data is not null then now() end, entry.data is null
  from (values ('attendance', nullif(p_attendance, 'null'::jsonb)), ('krs', nullif(p_krs, 'null'::jsonb)),
    ('grades', nullif(p_grades, 'null'::jsonb))) entry(kind, data)
  on conflict (user_id, kind) do update set
    data = coalesce(excluded.data, a.data),
    checked_at = coalesce(excluded.checked_at, a.checked_at),
    failed = excluded.failed;
  return true;
end;
$$;

revoke execute on function public.birus_save_academics(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.birus_save_academics(uuid, uuid, jsonb, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
