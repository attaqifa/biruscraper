begin;

create function public.birus_course_content_access(p_session_hash text, p_course_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'owner', a.user_id,
    'connection', a.connection,
    'available', c.course_key is not null,
    'sealed', case when a.connection = 'connected' and c.course_key is not null then k.sealed end
  )
  from public.birus_accounts a
  left join public.birus_courses c on c.user_id = a.user_id and c.course_key = 'moodle:' || p_course_id
  left join birus_private.credentials k on k.user_id = a.user_id
  where a.user_id = birus_private.session_owner(p_session_hash);
$$;

revoke execute on function public.birus_course_content_access(text, text) from public, anon, authenticated, service_role;
grant execute on function public.birus_course_content_access(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
