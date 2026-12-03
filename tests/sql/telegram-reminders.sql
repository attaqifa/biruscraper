begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64); key_c text := repeat('c', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64); web_c text := repeat('3', 64);
  code_a text := repeat('d', 64); code_b text := repeat('e', 64); code_b2 text := repeat('f', 64);
  code_c text := repeat('0', 64);
  owner_a uuid; owner_b uuid; owner_c uuid;
  claimed jsonb;
begin
  if has_function_privilege('anon', 'public.birus_telegram_status(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_telegram_link(text,bigint)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_telegram_claim_reminders(integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_telegram_forget_chat(bigint)', 'EXECUTE') then
    raise exception 'Browser roles can execute Telegram RPCs';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  owner_c := public.birus_campus_owner(key_c);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');
  perform public.birus_open_web_session(owner_c, key_c, web_c, 'sealed-c');
  insert into public.birus_courses (user_id, course_key, name, state, checked_at)
  values (owner_a, 'moodle:10', 'Kelas A', 'complete', now()), (owner_b, 'moodle:20', 'Kelas B', 'complete', now()),
    (owner_c, 'moodle:30', 'Kelas C', 'complete', now());
  insert into public.birus_assignments (user_id, id, course_key, title, submission, status_text, due_at, checked_at, archived_at)
  values (owner_a, '100', 'moodle:10', 'Tugas dekat', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), null),
    (owner_a, '101', 'moodle:10', 'Tugas draf', 'draft', 'Draft', now() + interval '20 hours', now(), null),
    (owner_a, '102', 'moodle:10', 'Sudah dikirim', 'submitted', 'Submitted', now() + interval '2 hours', now(), null),
    (owner_a, '103', 'moodle:10', 'Diarsipkan', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), now()),
    (owner_a, '104', 'moodle:10', 'Masih jauh', 'not_submitted', 'No attempt', now() + interval '30 hours', now(), null),
    (owner_a, '105', 'moodle:10', 'Sudah lewat', 'not_submitted', 'No attempt', now() - interval '1 hour', now(), null),
    (owner_b, '200', 'moodle:20', 'Tugas B', 'not_submitted', 'No attempt', now() + interval '1 hour', now(), null),
    (owner_c, '400', 'moodle:30', 'Tugas C', 'not_submitted', 'No attempt', now() + interval '1 hour', now(), null);
  insert into birus_private.quizzes (user_id, id, course_key, title, availability, attempt, closes_at, checked_at)
  values (owner_a, '300', 'moodle:10', 'Kuis terbuka', 'open', 'not_submitted', now() + interval '5 hours', now()),
    (owner_a, '301', 'moodle:10', 'Kuis selesai', 'open', 'submitted', now() + interval '5 hours', now()),
    (owner_a, '302', 'moodle:10', 'Kuis ditutup', 'closed', 'not_submitted', now() + interval '5 hours', now());

  set local role service_role;
  if public.birus_telegram_link_code(repeat('9', 64), code_a) is not null then
    raise exception 'An unknown web session created a link code';
  end if;
  if public.birus_telegram_status(repeat('9', 64)) is not null or public.birus_telegram_unlink(repeat('9', 64)) then
    raise exception 'An unknown web session reached Telegram linking';
  end if;

  perform public.birus_telegram_link_code(web_a, code_a);
  if not public.birus_telegram_link(code_a, 1001) then raise exception 'A fresh link code failed'; end if;
  if public.birus_telegram_link(code_a, 1999) then raise exception 'A link code worked twice'; end if;

  perform public.birus_telegram_link_code(web_b, code_b);
  reset role;
  update birus_private.telegram_link_codes set expires_at = now() - interval '1 second' where user_id = owner_b;
  set local role service_role;
  if public.birus_telegram_link(code_b, 1002) then raise exception 'An expired link code was accepted'; end if;
  perform public.birus_telegram_link_code(web_b, code_b2);
  if not public.birus_telegram_link(code_b2, 1002) then raise exception 'A replacement link code failed'; end if;

  if public.birus_telegram_status(web_a)->>'linkedAt' is null or public.birus_telegram_status(web_c)->>'linkedAt' is not null then
    raise exception 'Telegram status crossed members';
  end if;

  -- Only linked members, unsubmitted and unarchived items, within 24 hours, tightest window first.
  claimed := public.birus_telegram_claim_reminders(2);
  if jsonb_array_length(claimed) <> 2
    or claimed->0->>'item' <> 'assign:200' or (claimed->0->>'chatId')::bigint <> 1002 or claimed->0->>'reminder' <> '3h'
    or claimed->1->>'item' <> 'assign:100' or (claimed->1->>'chatId')::bigint <> 1001
    or claimed->1->>'title' <> 'Tugas dekat' or claimed->1->>'course' <> 'Kelas A' or claimed->1->>'state' <> 'not_submitted' then
    raise exception 'First claim was wrong: %', claimed;
  end if;
  claimed := public.birus_telegram_claim_reminders(40);
  if jsonb_array_length(claimed) <> 2
    or claimed->0->>'item' <> 'quiz:300' or claimed->0->>'reminder' <> '24h'
    or claimed->1->>'item' <> 'assign:101' or claimed->1->>'state' <> 'draft' then
    raise exception 'Second claim was wrong: %', claimed;
  end if;
  if public.birus_telegram_claim_reminders(40) <> '[]'::jsonb then raise exception 'A reminder was claimed twice'; end if;

  if not public.birus_telegram_release_reminder(owner_a, 'assign:101', (claimed->1->>'dueAt')::timestamptz, '24h') then
    raise exception 'Releasing a claim failed';
  end if;
  claimed := public.birus_telegram_claim_reminders(40);
  if jsonb_array_length(claimed) <> 1 or claimed->0->>'item' <> 'assign:101' then
    raise exception 'A released reminder was not claimed again: %', claimed;
  end if;

  reset role;
  update public.birus_assignments set due_at = now() + interval '150 minutes' where user_id = owner_a and id = '100';
  set local role service_role;
  claimed := public.birus_telegram_claim_reminders(40);
  if jsonb_array_length(claimed) <> 1 or claimed->0->>'item' <> 'assign:100' then
    raise exception 'A moved deadline was not reminded again: %', claimed;
  end if;

  -- /stop in the bot, or a blocked bot, ends reminders for that chat only.
  if not public.birus_telegram_forget_chat(1001) then raise exception 'Forgetting a linked chat failed'; end if;
  if public.birus_telegram_forget_chat(1001) then raise exception 'Forgetting an unlinked chat reported success'; end if;
  reset role;
  update public.birus_assignments set due_at = now() + interval '160 minutes' where user_id = owner_a and id = '100';
  update public.birus_assignments set due_at = now() + interval '70 minutes' where user_id = owner_b and id = '200';
  set local role service_role;
  claimed := public.birus_telegram_claim_reminders(40);
  if jsonb_array_length(claimed) <> 1 or claimed->0->>'item' <> 'assign:200' then
    raise exception 'A forgotten chat still received reminders: %', claimed;
  end if;

  -- A chat belongs to one member: linking it elsewhere unlinks the previous owner.
  perform public.birus_telegram_link_code(web_c, code_c);
  if not public.birus_telegram_link(code_c, 1002) then raise exception 'Moving a chat failed'; end if;
  if public.birus_telegram_status(web_b)->>'linkedAt' is not null or public.birus_telegram_status(web_c)->>'linkedAt' is null then
    raise exception 'A chat stayed linked to two members';
  end if;
  if not public.birus_telegram_unlink(web_c) then raise exception 'Unlinking from the dashboard failed'; end if;
  if public.birus_telegram_status(web_c)->>'linkedAt' is not null then raise exception 'Unlinking left the chat linked'; end if;
end;
$$;

rollback;
