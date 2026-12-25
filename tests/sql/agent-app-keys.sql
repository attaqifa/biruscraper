begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  claude_a text := repeat('c', 64); codex_a text := repeat('d', 64); claude_b text := repeat('e', 64);
  owner_a uuid; owner_b uuid; before timestamptz;
begin
  if has_function_privilege('anon', 'public.birus_agent_touch(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_issue_agent_token(text,text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_revoke_agent_token(text,text)', 'EXECUTE') then
    raise exception 'Browser roles can execute agent key RPCs';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');

  set local role service_role;
  perform public.birus_issue_agent_token(web_a, claude_a, 'claude');
  perform public.birus_issue_agent_token(web_a, codex_a, 'codex');
  perform public.birus_issue_agent_token(web_b, claude_b, 'claude');
  if public.birus_agent_snapshot(claude_a) is null or public.birus_agent_snapshot(codex_a) is null then
    raise exception 'A key for a second app disconnected the first';
  end if;
  if jsonb_array_length(public.birus_agent_token_status(web_a)->'keys') <> 2
    or jsonb_array_length(public.birus_agent_token_status(web_b)->'keys') <> 1
    or public.birus_agent_token_status(web_a)::text like '%' || claude_a || '%' then
    raise exception 'Key status crossed members or exposed a hash';
  end if;

  -- Both keys draw from one campus budget.
  for i in 1..10 loop
    perform public.birus_agent_read(claude_a, (100 + i)::text, '');
  end loop;
  if (public.birus_agent_read(codex_a, '200', '')->>'allowed')::boolean then
    raise exception 'A second key got its own campus budget';
  end if;

  -- Using a key extends it; an expired key is not revived.
  reset role;
  update birus_private.agent_tokens set expires_at = now() + interval '1 day' where token_hash = claude_a;
  update birus_private.agent_tokens set expires_at = now() - interval '1 second' where token_hash = codex_a;
  set local role service_role;
  perform public.birus_agent_touch(claude_a);
  perform public.birus_agent_touch(codex_a);
  reset role;
  select expires_at into before from birus_private.agent_tokens where token_hash = claude_a;
  if before <> now() + interval '90 days' then raise exception 'Using a key did not extend it'; end if;
  set local role service_role;
  if public.birus_agent_snapshot(codex_a) is not null then raise exception 'An expired key was revived'; end if;

  perform public.birus_issue_agent_token(web_a, codex_a, 'codex');
  if not public.birus_revoke_agent_token(web_a, 'codex') then raise exception 'Revoking a key failed'; end if;
  if public.birus_agent_snapshot(codex_a) is not null or public.birus_agent_snapshot(claude_a) is null
    or public.birus_agent_snapshot(claude_b) is null then
    raise exception 'Revoking one app removed the wrong key';
  end if;
end;
$$;

rollback;
