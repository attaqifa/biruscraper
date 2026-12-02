begin;

-- One read-only token per member lets a local agent read the agenda without a browser cookie.
create table birus_private.agent_tokens (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table birus_private.agent_tokens enable row level security;

create function birus_private.agent_owner(p_token_hash text) returns uuid
language sql stable set search_path = '' as $$
  select user_id from birus_private.agent_tokens where token_hash = p_token_hash and expires_at > now();
$$;
revoke execute on function birus_private.agent_owner(text) from public, anon, authenticated, service_role;

create function public.birus_issue_agent_token(p_session_hash text, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash); expiry timestamptz := now() + interval '30 days';
begin
  if owner is null then return null; end if;
  insert into birus_private.agent_tokens (user_id, token_hash, expires_at) values (owner, p_token_hash, expiry)
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), expires_at = excluded.expires_at;
  return jsonb_build_object('createdAt', now(), 'expiresAt', expiry);
end;
$$;

create function public.birus_agent_token_status(p_session_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('token', (select jsonb_build_object('createdAt', t.created_at, 'expiresAt', t.expires_at)
    from birus_private.agent_tokens t where t.user_id = a.user_id and t.expires_at > now()))
  from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

create function public.birus_revoke_agent_token(p_session_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return false; end if;
  delete from birus_private.agent_tokens where user_id = owner;
  return true;
end;
$$;

create function public.birus_agent_snapshot(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'connection', a.connection,
    'lastCompleteAt', a.last_complete_at,
    'courses', coalesce((select jsonb_agg(jsonb_build_object('courseKey', c.course_key, 'name', c.name) order by c.name, c.course_key)
      from public.birus_courses c where c.user_id = a.user_id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'courseKey', t.course_key, 'title', t.title,
        'submission', t.submission, 'status', t.status_text, 'grading', t.grading_text, 'due', t.due_text, 'checkedAt', t.checked_at)
        order by t.course_key, t.id)
      from public.birus_assignments t where t.user_id = a.user_id and t.archived_at is null), '[]'::jsonb)
  ) from public.birus_accounts a where a.user_id = birus_private.agent_owner(p_token_hash);
$$;

create function public.birus_agent_assignment_access(p_token_hash text, p_assignment_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'owner', a.user_id,
    'connection', a.connection,
    'courseId', substring(t.course_key from '^moodle:([1-9][0-9]*)$'),
    'sealed', case when a.connection = 'connected' and t.course_key ~ '^moodle:[1-9][0-9]*$' then c.sealed end
  )
  from public.birus_accounts a
  left join public.birus_assignments t on t.user_id = a.user_id and t.id = p_assignment_id and t.archived_at is null
  left join birus_private.credentials c on c.user_id = a.user_id
  where a.user_id = birus_private.agent_owner(p_token_hash);
$$;

revoke execute on function public.birus_issue_agent_token(text, text), public.birus_agent_token_status(text),
  public.birus_revoke_agent_token(text), public.birus_agent_snapshot(text), public.birus_agent_assignment_access(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.birus_issue_agent_token(text, text), public.birus_agent_token_status(text),
  public.birus_revoke_agent_token(text), public.birus_agent_snapshot(text), public.birus_agent_assignment_access(text, text)
  to service_role;

notify pgrst, 'reload schema';
commit;
