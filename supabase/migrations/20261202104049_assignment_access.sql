begin;

create function public.birus_assignment_access(p_session_hash text, p_assignment_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'owner', a.user_id,
    'connection', a.connection,
    'courseId', substring(t.course_key from '^moodle:([1-9][0-9]*)$'),
    'sealed', case when a.connection = 'connected' and t.course_key ~ '^moodle:[1-9][0-9]*$' then c.sealed end
  )
  from public.birus_accounts a
  left join public.birus_assignments t on t.user_id = a.user_id and t.id = p_assignment_id and t.archived_at is null
  left join birus_private.credentials c on c.user_id = a.user_id
  where a.user_id = birus_private.session_owner(p_session_hash);
$$;

revoke execute on function public.birus_assignment_access(text, text) from public, anon, authenticated, service_role;
grant execute on function public.birus_assignment_access(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
