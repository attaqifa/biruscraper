begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  owner_a uuid;
begin
  if has_function_privilege('authenticated', 'public.birus_course_content_access(text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_course_content_access(text,text)', 'EXECUTE') then
    raise exception 'Browser roles can execute the course content access RPC';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(public.birus_campus_owner(key_b), key_b, web_b, 'sealed-b');
  insert into public.birus_courses (user_id, course_key, name, state, checked_at)
  values (owner_a, 'moodle:10', 'Kelas A', 'complete', now());

  set local role service_role;
  if public.birus_course_content_access(web_a, '10')->>'sealed' is distinct from 'sealed-a'
    or public.birus_course_content_access(web_a, '10')->>'available' is distinct from 'true'
    or public.birus_course_content_access(web_b, '10')->>'available' is distinct from 'false'
    or public.birus_course_content_access(web_b, '10')->>'sealed' is not null then
    raise exception 'Course access did not respect its owner';
  end if;
  perform public.birus_session_disconnect(web_a);
  if public.birus_course_content_access(web_a, '10')->>'sealed' is not null then
    raise exception 'A disconnected account still exposes credentials';
  end if;
  perform public.birus_end_web_session(web_a);
  if public.birus_course_content_access(web_a, '10') is not null then
    raise exception 'A revoked session can still access the course';
  end if;
end;
$$;

rollback;
