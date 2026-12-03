begin;

-- Read-only view for the bot's /tugas, /hariini, /besok and /status. The webhook has already verified Telegram's secret,
-- and a private chat id identifies one linked member. Returns null for a chat that is not linked.
create function public.birus_telegram_digest(p_chat_id bigint) returns jsonb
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
        union all
        select 'quiz:' || q.id, q.title, c.name, q.closes_at, q.attempt, q.checked_at
          from birus_private.quizzes q join public.birus_courses c on c.user_id = q.user_id and c.course_key = q.course_key
          where q.user_id = l.user_id and q.availability in ('open', 'upcoming') and q.attempt in ('not_submitted', 'in_progress')
            and q.closes_at > now() and q.closes_at <= now() + interval '7 days'
      ) d), '[]'::jsonb))
  from birus_private.telegram_links l join public.birus_accounts a on a.user_id = l.user_id
  where l.chat_id = p_chat_id;
$$;

revoke execute on function public.birus_telegram_digest(bigint) from public, anon, authenticated, service_role;
grant execute on function public.birus_telegram_digest(bigint) to service_role;

notify pgrst, 'reload schema';
commit;
