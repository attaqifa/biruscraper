begin;

-- Work handed in outside Moodle stays "not submitted" there, so the member marks it done here. The worker never writes
-- this table and Moodle's own status is kept: once Moodle reports a submission, that is what readers show.
create table birus_private.task_marks (
  user_id uuid not null,
  assignment_id text not null,
  done_at timestamptz not null default now(),
  primary key (user_id, assignment_id),
  foreign key (user_id, assignment_id) references public.birus_assignments on delete cascade
);
alter table birus_private.task_marks enable row level security;
revoke all on table birus_private.task_marks from public, anon, authenticated, service_role;

-- Marks or unmarks one of the member's own tasks. Returns false for an unknown session or a task that is not theirs.
create function public.birus_task_mark(p_session_hash text, p_assignment_id text, p_done boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null or not exists (select 1 from public.birus_assignments t
    where t.user_id = owner and t.id = p_assignment_id and t.archived_at is null) then return false; end if;
  if p_done then
    insert into birus_private.task_marks (user_id, assignment_id) values (owner, p_assignment_id) on conflict do nothing;
  else
    delete from birus_private.task_marks where user_id = owner and assignment_id = p_assignment_id;
  end if;
  return true;
end;
$$;

revoke execute on function public.birus_task_mark(text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.birus_task_mark(text, text, boolean) to service_role;

-- The readers below keep their signatures and grants; they only learn about marks.
create or replace function public.birus_session_snapshot(p_session_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account', to_jsonb(a) - 'user_id' - 'version',
    'courses', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.name, c.course_key)
      from public.birus_courses c where c.user_id = a.user_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id' - 'archived_at' || jsonb_build_object('marked_at', m.done_at)
        order by t.course_key, t.id)
      from public.birus_assignments t left join birus_private.task_marks m on m.user_id = t.user_id and m.assignment_id = t.id
      where t.user_id = a.user_id and t.archived_at is null), '[]'::jsonb),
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

create or replace function public.birus_agent_snapshot(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'connection', a.connection,
    'lastCompleteAt', a.last_complete_at,
    'courses', coalesce((select jsonb_agg(jsonb_build_object('courseKey', c.course_key, 'name', c.name) order by c.name, c.course_key)
      from public.birus_courses c where c.user_id = a.user_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'courseKey', t.course_key, 'title', t.title,
        'submission', t.submission, 'status', t.status_text, 'grading', t.grading_text, 'due', t.due_text, 'checkedAt', t.checked_at,
        'markedAt', m.done_at)
        order by t.course_key, t.id)
      from public.birus_assignments t left join birus_private.task_marks m on m.user_id = t.user_id and m.assignment_id = t.id
      where t.user_id = a.user_id and t.archived_at is null), '[]'::jsonb)
  ) from public.birus_accounts a where a.user_id = birus_private.agent_owner(p_token_hash);
$$;

create or replace function public.birus_telegram_claim_reminders(p_limit integer) returns jsonb
language sql security definer set search_path = '' as $$
  delete from birus_private.telegram_reminders where due_at < now() - interval '30 days';

  with due as (
    select l.user_id, l.chat_id, 'assign:' || t.id as item, t.title, c.name as course, t.due_at, t.submission as state, t.checked_at
      from birus_private.telegram_links l
      join public.birus_assignments t on t.user_id = l.user_id and t.archived_at is null
        and t.submission in ('not_submitted', 'draft') and t.due_at > now() and t.due_at <= now() + interval '24 hours'
        and not exists (select 1 from birus_private.task_marks m where m.user_id = t.user_id and m.assignment_id = t.id)
      join public.birus_courses c on c.user_id = t.user_id and c.course_key = t.course_key
    union all
    select l.user_id, l.chat_id, 'quiz:' || q.id, q.title, c.name, q.closes_at, q.attempt, q.checked_at
      from birus_private.telegram_links l
      join birus_private.quizzes q on q.user_id = l.user_id and q.availability in ('open', 'upcoming')
        and q.attempt in ('not_submitted', 'in_progress') and q.closes_at > now() and q.closes_at <= now() + interval '24 hours'
      join public.birus_courses c on c.user_id = q.user_id and c.course_key = q.course_key
  ), windowed as (
    select due.*, case when due_at <= now() + interval '3 hours' then '3h' else '24h' end as reminder from due
  ), pending as (
    select w.* from windowed w where not exists (select 1 from birus_private.telegram_reminders r
      where r.user_id = w.user_id and r.item = w.item and r.due_at = w.due_at and r.reminder = w.reminder)
    order by w.due_at, w.user_id, w.item limit greatest(p_limit, 0)
  ), claimed as (
    insert into birus_private.telegram_reminders (user_id, item, due_at, reminder)
    select user_id, item, due_at, reminder from pending
    on conflict do nothing
    returning user_id, item, due_at, reminder
  )
  select coalesce(jsonb_agg(jsonb_build_object('userId', p.user_id, 'chatId', p.chat_id, 'item', p.item, 'title', p.title,
      'course', p.course, 'dueAt', p.due_at, 'reminder', p.reminder, 'state', p.state, 'checkedAt', p.checked_at)
      order by p.due_at, p.user_id, p.item), '[]'::jsonb)
    from claimed c join pending p using (user_id, item, due_at, reminder);
$$;

create or replace function public.birus_telegram_digest(p_chat_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'linkedAt', l.linked_at, 'connection', a.connection, 'sync', a.sync, 'lastCompleteAt', a.last_complete_at,
    'schedule', (select jsonb_build_object('meetings', coalesce(s.week->'meetings', '[]'::jsonb), 'checkedAt', s.checked_at)
      from birus_private.weekly_schedules s where s.user_id = l.user_id and s.week is not null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('item', d.item, 'title', d.title, 'course', d.course,
        'dueAt', d.due_at, 'state', d.state, 'checkedAt', d.checked_at) order by d.due_at, d.item)
      from (
        select 'assign:' || t.id as item, t.title, c.name as course, t.due_at, t.submission as state, t.checked_at
          from public.birus_assignments t join public.birus_courses c on c.user_id = t.user_id and c.course_key = t.course_key
          where t.user_id = l.user_id and t.archived_at is null and t.submission in ('not_submitted', 'draft')
            and t.due_at > now() and t.due_at <= now() + interval '7 days'
            and not exists (select 1 from birus_private.task_marks m where m.user_id = t.user_id and m.assignment_id = t.id)
        union all
        select 'quiz:' || q.id, q.title, c.name, q.closes_at, q.attempt, q.checked_at
          from birus_private.quizzes q join public.birus_courses c on c.user_id = q.user_id and c.course_key = q.course_key
          where q.user_id = l.user_id and q.availability in ('open', 'upcoming') and q.attempt in ('not_submitted', 'in_progress')
            and q.closes_at > now() and q.closes_at <= now() + interval '7 days'
      ) d), '[]'::jsonb))
  from birus_private.telegram_links l join public.birus_accounts a on a.user_id = l.user_id
  where l.chat_id = p_chat_id;
$$;

notify pgrst, 'reload schema';
commit;
