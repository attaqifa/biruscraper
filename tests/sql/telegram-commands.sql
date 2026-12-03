begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  owner_a uuid; owner_b uuid;
  digest jsonb;
begin
  if has_function_privilege('anon', 'public.birus_telegram_digest(bigint)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_telegram_digest(bigint)', 'EXECUTE') then
    raise exception 'Browser roles can read the Telegram digest';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');
  insert into public.birus_courses (user_id, course_key, name, state, checked_at)
  values (owner_a, 'moodle:10', 'Kelas A', 'complete', now()), (owner_b, 'moodle:20', 'Kelas B', 'complete', now());
  insert into public.birus_assignments (user_id, id, course_key, title, submission, status_text, due_at, checked_at, archived_at)
  values (owner_a, '100', 'moodle:10', 'Tugas dekat', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), null),
    (owner_a, '101', 'moodle:10', 'Tugas draf', 'draft', 'Draft', now() + interval '6 days', now(), null),
    (owner_a, '102', 'moodle:10', 'Sudah dikirim', 'submitted', 'Submitted', now() + interval '2 hours', now(), null),
    (owner_a, '103', 'moodle:10', 'Diarsipkan', 'not_submitted', 'No attempt', now() + interval '2 hours', now(), now()),
    (owner_a, '104', 'moodle:10', 'Masih jauh', 'not_submitted', 'No attempt', now() + interval '8 days', now(), null),
    (owner_a, '105', 'moodle:10', 'Sudah lewat', 'not_submitted', 'No attempt', now() - interval '1 hour', now(), null),
    (owner_b, '200', 'moodle:20', 'Tugas B', 'not_submitted', 'No attempt', now() + interval '1 hour', now(), null);
  insert into birus_private.quizzes (user_id, id, course_key, title, availability, attempt, closes_at, checked_at)
  values (owner_a, '300', 'moodle:10', 'Kuis terbuka', 'open', 'not_submitted', now() + interval '3 days', now()),
    (owner_a, '301', 'moodle:10', 'Kuis selesai', 'open', 'submitted', now() + interval '3 days', now()),
    (owner_a, '302', 'moodle:10', 'Kuis ditutup', 'closed', 'not_submitted', now() + interval '3 days', now());
  insert into birus_private.weekly_schedules (user_id, week, checked_at, failed)
  values (owner_a, '{"term":"2026/2027 Ganjil","class_name":"TI-2A","meetings":[{"weekday":1,"starts_at":"07:00","ends_at":"09:30",
    "code":"RTI1","title":"Basis Data","lecturer":null,"room":"R1","link":null}]}', now(), false),
    (owner_b, null, null, true);
  insert into birus_private.telegram_links (user_id, chat_id) values (owner_a, 1001), (owner_b, 1002);

  set local role service_role;
  if public.birus_telegram_digest(9999) is not null then raise exception 'An unlinked chat read a digest'; end if;

  digest := public.birus_telegram_digest(1001);
  if digest->>'connection' <> 'connected' or digest->'linkedAt' = 'null'::jsonb or not digest ? 'lastCompleteAt' then
    raise exception 'The digest misses account state: %', digest;
  end if;
  if (select array_agg(i->>'item' order by ord) from jsonb_array_elements(digest->'items') with ordinality as e(i, ord))
    <> array['assign:100', 'quiz:300', 'assign:101'] then
    raise exception 'The digest lists the wrong items: %', digest->'items';
  end if;
  if digest->'items'->0->>'course' <> 'Kelas A' or digest->'items'->0->>'state' <> 'not_submitted'
    or digest->'items'->1->>'state' <> 'not_submitted' or digest->'items'->2->>'state' <> 'draft' then
    raise exception 'Digest items lost their details: %', digest->'items';
  end if;
  if jsonb_array_length(digest->'schedule'->'meetings') <> 1 or digest->'schedule'->'meetings'->0->>'title' <> 'Basis Data'
    or digest->'schedule'->'checkedAt' = 'null'::jsonb then
    raise exception 'The digest lost the weekly schedule: %', digest->'schedule';
  end if;

  digest := public.birus_telegram_digest(1002);
  if digest->'schedule' <> 'null'::jsonb then raise exception 'A failed schedule check showed meetings: %', digest; end if;
  if jsonb_array_length(digest->'items') <> 1 or digest->'items'->0->>'item' <> 'assign:200' then
    raise exception 'A digest leaked or lost items between members: %', digest->'items';
  end if;
end;
$$;

rollback;
