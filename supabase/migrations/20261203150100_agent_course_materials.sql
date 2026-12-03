begin;

-- Existing keys do not silently gain access to course materials.
alter table birus_private.agent_tokens add column materials_enabled boolean not null default false;

create or replace function public.birus_issue_agent_token(p_session_hash text, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash); expiry timestamptz := now() + interval '30 days';
begin
  if owner is null then return null; end if;
  insert into birus_private.agent_tokens (user_id, token_hash, expires_at, materials_enabled)
  values (owner, p_token_hash, expiry, true)
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), expires_at = excluded.expires_at,
    materials_enabled = true;
  return jsonb_build_object('createdAt', now(), 'expiresAt', expiry);
end;
$$;

create function public.birus_agent_course_content_access(p_token_hash text, p_course_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'owner', a.user_id,
    'connection', a.connection,
    'materialsEnabled', t.materials_enabled,
    'available', c.course_key is not null,
    'sealed', case when t.materials_enabled and a.connection = 'connected' and c.course_key is not null then k.sealed end
  )
  from birus_private.agent_tokens t
  join public.birus_accounts a on a.user_id = t.user_id
  left join public.birus_courses c on c.user_id = a.user_id and c.course_key = 'moodle:' || p_course_id
  left join birus_private.credentials k on k.user_id = a.user_id
  where t.token_hash = p_token_hash and t.expires_at > now();
$$;

revoke execute on function public.birus_agent_course_content_access(text, text) from public, anon, authenticated, service_role;
grant execute on function public.birus_agent_course_content_access(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
