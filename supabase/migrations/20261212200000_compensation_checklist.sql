begin;

-- Kompensasi: every hour of alpa in one semester must be paid back (twice over) in the next. SIAKAD does not always
-- clear the alpa once it is paid, so the member ticks each course off here. The worker never writes this table.
create table birus_private.compensation_checks (
  user_id uuid not null references public.birus_accounts on delete cascade,
  term text not null check (length(term) between 1 and 60),
  title text not null check (length(title) between 1 and 200),
  done_at timestamptz not null default now(),
  primary key (user_id, term, title)
);
alter table birus_private.compensation_checks enable row level security;
revoke all on table birus_private.compensation_checks from public, anon, authenticated, service_role;

-- Ticks or unticks one course. Returns false for an unknown session or a member past the row cap.
create function public.birus_compensation_check(p_session_hash text, p_term text, p_title text, p_done boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return false; end if;
  if not p_done then
    delete from birus_private.compensation_checks where user_id = owner and term = p_term and title = p_title;
    return true;
  end if;
  if (select count(*) from birus_private.compensation_checks where user_id = owner) >= 200 then return false; end if;
  insert into birus_private.compensation_checks (user_id, term, title) values (owner, p_term, p_title)
  on conflict do nothing;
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
      from birus_private.student_academics s where s.user_id = a.user_id),
    'compensation', coalesce((select jsonb_agg(to_jsonb(k) - 'user_id' order by k.term, k.title)
      from birus_private.compensation_checks k where k.user_id = a.user_id), '[]'::jsonb)
  ) from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

revoke execute on function public.birus_compensation_check(text, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.birus_compensation_check(text, text, text, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
