begin;

-- Every valid agent key may read the member's own class schedule, including keys issued before this migration.
create function public.birus_agent_schedule(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'connection', a.connection,
    'schedule', (select jsonb_build_object('week', s.week, 'checked_at', s.checked_at, 'failed', s.failed)
      from birus_private.weekly_schedules s where s.user_id = a.user_id)
  )
  from birus_private.agent_tokens t
  join public.birus_accounts a on a.user_id = t.user_id
  where t.token_hash = p_token_hash and t.expires_at > now();
$$;

revoke execute on function public.birus_agent_schedule(text) from public, anon, authenticated, service_role;
grant execute on function public.birus_agent_schedule(text) to service_role;

notify pgrst, 'reload schema';
commit;
