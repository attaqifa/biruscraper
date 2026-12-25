begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  agent_a text := repeat('c', 64); agent_b text := repeat('d', 64);
  owner_a uuid; owner_b uuid; file text := repeat('f', 43); result jsonb;
begin
  if has_function_privilege('anon', 'public.birus_agent_read(text,text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_agent_save_read(text,text,text,jsonb)', 'EXECUTE') then
    raise exception 'Browser roles can execute agent read RPCs';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');

  set local role service_role;
  perform public.birus_issue_agent_token(web_a, agent_a);
  perform public.birus_issue_agent_token(web_b, agent_b);
  if public.birus_agent_read(repeat('9', 64), '100', '') is not null
    or public.birus_agent_save_read(repeat('9', 64), '100', '', '{}') then
    raise exception 'An unknown agent token reached the read cache';
  end if;

  -- Ten fresh campus reads per window, then refusal with the window end.
  for i in 1..10 loop
    if not (public.birus_agent_read(agent_a, (100 + i)::text, '')->>'allowed')::boolean then
      raise exception 'Read % was refused inside the limit', i;
    end if;
  end loop;
  result := public.birus_agent_read(agent_a, '200', '');
  if (result->>'allowed')::boolean or (result->>'retryAt')::timestamptz <> now() + interval '10 minutes' then
    raise exception 'The eleventh read was not limited: %', result;
  end if;
  if not (public.birus_agent_read(agent_b, '200', '')->>'allowed')::boolean then
    raise exception 'One member''s limit blocked another member';
  end if;

  -- Saved reads are returned to the same member only, without taking a slot.
  if not public.birus_agent_save_read(agent_a, '100', file, '{"text":"Rubrik"}') then
    raise exception 'Saving a read failed';
  end if;
  if public.birus_agent_read(agent_a, '100', file)->'cached'->>'text' is distinct from 'Rubrik'
    or public.birus_agent_read(agent_b, '100', file) ? 'cached'
    or public.birus_agent_read(agent_a, '100', '') ? 'cached' then
    raise exception 'Cached read crossed members or files';
  end if;
  perform public.birus_agent_save_read(agent_a, '100', file, '{"text":"Rubrik v2"}');
  if public.birus_agent_read(agent_a, '100', file)->'cached'->>'text' is distinct from 'Rubrik v2' then
    raise exception 'Saving again did not replace the cached read';
  end if;

  reset role;
  -- Instructions expire after 30 minutes, attachments after a day; the window reopens after 10 minutes.
  perform public.birus_agent_save_read(agent_a, '300', '', '{"instructions":"x"}');
  update birus_private.agent_reads set read_at = now() - interval '31 minutes' where assignment_id = '300';
  update birus_private.agent_reads set read_at = now() - interval '23 hours' where assignment_id = '100';
  update birus_private.agent_campus_limits set campus_window = now() - interval '11 minutes' where user_id = owner_a;
  set local role service_role;
  if public.birus_agent_read(agent_a, '100', file) ? 'cached' is not true then
    raise exception 'Attachment cache expired too early';
  end if;
  result := public.birus_agent_read(agent_a, '300', '');
  if result ? 'cached' or not (result->>'allowed')::boolean then
    raise exception 'Expired instructions were served or the window did not reopen: %', result;
  end if;

  -- Rows older than a week are dropped on the next save, and deleting the account removes the cache.
  reset role;
  update birus_private.agent_reads set read_at = now() - interval '8 days' where assignment_id = '100';
  set local role service_role;
  perform public.birus_agent_save_read(agent_a, '400', '', '{}');
  reset role;
  if exists (select 1 from birus_private.agent_reads where assignment_id = '100') then
    raise exception 'Week-old reads were kept';
  end if;
  delete from public.birus_accounts where user_id = owner_a;
  if exists (select 1 from birus_private.agent_reads where user_id = owner_a) then
    raise exception 'Account deletion left cached reads';
  end if;
end;
$$;

rollback;
