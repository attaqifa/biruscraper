begin;

alter table public.birus_assignments add column due_at timestamptz;

create or replace function public.birus_save_course(p_user uuid, p_token uuid, p_course jsonb) returns boolean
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

  insert into public.birus_assignments as a (user_id, id, course_key, title, submission, status_text, grading_text, due_text, due_at, checked_at)
  select p_user, t.id, key, t.title, t.submission, t.status_text, t.grading_text, t.due_text, t.due_at, t.checked_at
  from jsonb_to_recordset(p_course->'assignments') as t(id text, title text, submission text, status_text text,
    grading_text text, due_text text, due_at timestamptz, checked_at timestamptz)
  on conflict (user_id, id) do update set course_key = excluded.course_key, title = excluded.title,
    submission = excluded.submission, status_text = excluded.status_text, grading_text = excluded.grading_text,
    due_text = excluded.due_text, due_at = excluded.due_at, checked_at = excluded.checked_at, archived_at = null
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

notify pgrst, 'reload schema';
commit;
