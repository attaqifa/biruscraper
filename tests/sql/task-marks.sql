begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  owner_a uuid; owner_b uuid;
  result jsonb;
begin
  if has_function_privilege('anon', 'public.birus_task_mark(text,text,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_task_mark(text,text,boolean)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_session_snapshot(text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_agent_snapshot(text)', 'EXECUTE') then
    raise exception 'Browser roles can execute task mark RPCs';
  end if;
  if has_table_privilege('service_role', 'birus_private.task_marks', 'SELECT') then
    raise exception 'Task marks are readable without an RPC';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');
  insert into public.birus_courses (user_id, course_key, name, state, checked_at)
  values (owner_a, 'moodle:10', 'Kelas A', 'complete', now()), (owner_b, 'moodle:10', 'Kelas A', 'complete', now());
  -- Both members have task 100; only A has 101.
  insert into public.birus_assignments (user_id, id, course_key, title, submission, status_text, due_at, checked_at, archived_at)
  values (owner_a, '100', 'moodle:10', 'Tugas kertas', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), null),
    (owner_a, '101', 'moodle:10', 'Tugas lain', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), null),
    (owner_a, '102', 'moodle:10', 'Diarsipkan', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), now()),
    (owner_b, '100', 'moodle:10', 'Tugas kertas', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), null);
  insert into birus_private.telegram_links (user_id, chat_id) values (owner_a, 1001), (owner_b, 1002);
  insert into birus_private.agent_tokens (user_id, app, token_hash, expires_at)
  values (owner_a, 'claude', repeat('c', 64), now() + interval '1 day');

  set local role service_role;
  if public.birus_task_mark(repeat('9', 64), '100', true) then raise exception 'An unknown session marked a task'; end if;
  if public.birus_task_mark(web_b, '101', true) then raise exception 'A member marked a task that is not theirs'; end if;
  if public.birus_task_mark(web_a, '102', true) then raise exception 'An archived task was marked'; end if;
  if not public.birus_task_mark(web_a, '100', true) or not public.birus_task_mark(web_a, '100', true) then
    raise exception 'Marking a task twice failed';
  end if;

  result := public.birus_session_snapshot(web_a)->'assignments';
  if jsonb_array_length(result) <> 2 or result->0->>'marked_at' is null or result->0->>'submission' <> 'not_submitted'
    or result->1->>'marked_at' is not null or result->0 ? 'user_id' then
    raise exception 'The dashboard shows the wrong marks: %', result;
  end if;
  if public.birus_session_snapshot(web_b)->'assignments'->0->>'marked_at' is not null then
    raise exception 'A mark crossed members';
  end if;
  result := public.birus_agent_snapshot(repeat('c', 64))->'assignments';
  if jsonb_array_length(result) <> 2 or result->0->>'markedAt' is null or result->1->>'markedAt' is not null then
    raise exception 'The agent shows the wrong marks: %', result;
  end if;

  result := public.birus_telegram_digest(1001)->'items';
  if jsonb_array_length(result) <> 1 or result->0->>'item' <> 'assign:101' then
    raise exception 'The digest lists a marked task: %', result;
  end if;
  result := public.birus_telegram_claim_reminders(40);
  if jsonb_array_length(result) <> 2 or exists (select 1 from jsonb_array_elements(result) i
    where (i->>'chatId')::bigint = 1001 and i->>'item' = 'assign:100') then
    raise exception 'A marked task was reminded: %', result;
  end if;

  -- Undo brings the task and its reminder back.
  if not public.birus_task_mark(web_a, '100', false) then raise exception 'Unmarking failed'; end if;
  if public.birus_session_snapshot(web_a)->'assignments'->0->>'marked_at' is not null then raise exception 'The mark stayed'; end if;
  result := public.birus_telegram_claim_reminders(40);
  if jsonb_array_length(result) <> 1 or result->0->>'item' <> 'assign:100' then
    raise exception 'An unmarked task is not reminded: %', result;
  end if;
end;
$$;

rollback;
