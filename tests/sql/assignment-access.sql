begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  owner_a uuid; owner_b uuid;
begin
  if has_function_privilege('anon', 'public.birus_assignment_access(text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_assignment_access(text,text)', 'EXECUTE') then
    raise exception 'Browser roles can execute the attachment access RPC';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');
  insert into public.birus_courses (user_id, course_key, name, state, checked_at)
  values (owner_a, 'moodle:10', 'Kelas A', 'complete', now()), (owner_b, 'moodle:20', 'Kelas B', 'complete', now());
  insert into public.birus_assignments (user_id, id, course_key, title, submission, status_text, checked_at, archived_at)
  values (owner_a, '100', 'moodle:10', 'Tugas A', 'not_submitted', 'No attempt', now(), null),
    (owner_a, '101', 'moodle:10', 'Tugas lama', 'not_submitted', 'No attempt', now(), now()),
    (owner_b, '200', 'moodle:20', 'Tugas B', 'not_submitted', 'No attempt', now(), null);

  set local role service_role;
  if public.birus_assignment_access(web_a, '100')->>'sealed' is distinct from 'sealed-a'
    or public.birus_assignment_access(web_a, '100')->>'courseId' is distinct from '10'
    or public.birus_assignment_access(web_b, '200')->>'sealed' is distinct from 'sealed-b'
    or public.birus_assignment_access(web_b, '200')->>'courseId' is distinct from '20'
    or public.birus_assignment_access(web_a, '101')->>'sealed' is not null
    or public.birus_assignment_access(web_b, '100')->>'sealed' is not null
    or public.birus_assignment_access(web_b, '100')->>'courseId' is not null then
    raise exception 'Assignment access did not respect ownership or archiving';
  end if;
  perform public.birus_session_disconnect(web_a);
  if public.birus_assignment_access(web_a, '100')->>'sealed' is not null then
    raise exception 'A disconnected account still exposes a credential';
  end if;
  perform public.birus_end_web_session(web_a);
  if public.birus_assignment_access(web_a, '100') is not null then
    raise exception 'A revoked session can still access an assignment';
  end if;
end;
$$;

rollback;
