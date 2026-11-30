begin;

alter table public.birus_courses add column quiz_scan_complete boolean;

create table birus_private.quizzes (
  user_id uuid not null,
  id text not null check (id ~ '^[1-9][0-9]*$'),
  course_key text not null,
  title text not null,
  availability text not null check (availability in ('upcoming', 'open', 'closed', 'unknown')),
  attempt text not null check (attempt in ('submitted', 'in_progress', 'not_submitted', 'unknown')),
  opens_text text,
  closes_text text,
  opens_at timestamptz,
  closes_at timestamptz,
  checked_at timestamptz not null,
  primary key (user_id, id),
  foreign key (user_id, course_key) references public.birus_courses on delete cascade
);
create index birus_quizzes_by_course on birus_private.quizzes (user_id, course_key);
alter table birus_private.quizzes enable row level security;
revoke all on table birus_private.quizzes from public, anon, authenticated, service_role;

create or replace function public.birus_save_course(p_user uuid, p_token uuid, p_course jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  key text := p_course->>'key';
  course_state text := p_course->>'state';
  quiz_data jsonb := p_course->'quizzes';
  quiz_complete boolean := (quiz_data->>'complete')::boolean;
begin
  -- Lock the owner first, as in claim, disconnect, and finish.
  perform 1 from public.birus_accounts where user_id = p_user and connection = 'connected' for update;
  if not found or not public.birus_lease_active(p_user, p_token) then return false; end if;

  insert into public.birus_courses as c (user_id, course_key, name, state, checked_at, last_complete_at, quiz_scan_complete)
  values (p_user, key, p_course->>'name', course_state, now(), case when course_state = 'complete' then now() end, quiz_complete)
  on conflict (user_id, course_key) do update set name = excluded.name, state = excluded.state,
    checked_at = excluded.checked_at, last_complete_at = coalesce(excluded.last_complete_at, c.last_complete_at),
    quiz_scan_complete = coalesce(excluded.quiz_scan_complete, c.quiz_scan_complete);

  insert into public.birus_assignments as a (user_id, id, course_key, title, submission, status_text, grading_text, due_text, due_at, checked_at)
  select p_user, t.id, key, t.title, t.submission, t.status_text, t.grading_text, t.due_text, t.due_at, t.checked_at
  from jsonb_to_recordset(p_course->'assignments') as t(id text, title text, submission text, status_text text,
    grading_text text, due_text text, due_at timestamptz, checked_at timestamptz)
  on conflict (user_id, id) do update set course_key = excluded.course_key, title = excluded.title,
    submission = excluded.submission, status_text = excluded.status_text, grading_text = excluded.grading_text,
    due_text = excluded.due_text, due_at = excluded.due_at, checked_at = excluded.checked_at, archived_at = null
  where excluded.submission <> 'unknown' or a.submission = 'unknown' or a.archived_at is not null;

  insert into birus_private.quizzes (user_id, id, course_key, title, availability, attempt, opens_text, closes_text, opens_at, closes_at, checked_at)
  select p_user, q.id, key, q.title, q.availability, q.attempt, q.opens_text, q.closes_text, q.opens_at, q.closes_at, q.checked_at
  from jsonb_to_recordset(quiz_data->'items') as q(id text, title text, availability text, attempt text,
    opens_text text, closes_text text, opens_at timestamptz, closes_at timestamptz, checked_at timestamptz)
  on conflict (user_id, id) do update set course_key = excluded.course_key, title = excluded.title,
    availability = excluded.availability, attempt = excluded.attempt, opens_text = excluded.opens_text,
    closes_text = excluded.closes_text, opens_at = excluded.opens_at, closes_at = excluded.closes_at, checked_at = excluded.checked_at;

  if quiz_complete then
    delete from birus_private.quizzes q
      where q.user_id = p_user and q.course_key = key
      and not exists (select 1 from jsonb_array_elements(quiz_data->'items') item where item->>'id' = q.id);
  end if;

  if course_state = 'complete' then
    update public.birus_assignments set archived_at = now()
      where user_id = p_user and course_key = key and archived_at is null
      and not ((p_course->'listed') ? id);
    if quiz_complete is distinct from false then
      update birus_private.jobs set completed_courses = array_append(completed_courses, key)
        where user_id = p_user and not (key = any(completed_courses));
    end if;
  end if;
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
      from birus_private.quizzes q where q.user_id = a.user_id), '[]'::jsonb)
  ) from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

notify pgrst, 'reload schema';
commit;
