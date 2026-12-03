begin;

-- Every assignment or attachment an agent opens costs a fresh SIAKAD login. Recent results are reused,
-- and fresh campus reads are capped per member so a looping agent cannot hammer the campus account.
create table birus_private.agent_reads (
  user_id uuid not null references public.birus_accounts on delete cascade,
  assignment_id text not null check (assignment_id ~ '^[1-9][0-9]{0,19}$'),
  file_id text not null check (file_id = '' or file_id ~ '^[A-Za-z0-9_-]{43}$'),
  body jsonb not null,
  read_at timestamptz not null default now(),
  primary key (user_id, assignment_id, file_id)
);
alter table birus_private.agent_reads enable row level security;

alter table birus_private.agent_tokens
  add column campus_window timestamptz not null default '-infinity',
  add column campus_calls integer not null default 0;

-- Returns {cached} when a recent read exists, otherwise takes one campus slot: {allowed, retryAt}.
-- Instructions are reused for 30 minutes, attachment text for a day. The window is 10 reads per 10 minutes.
create function public.birus_agent_read(p_token_hash text, p_assignment_id text, p_file_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.agent_owner(p_token_hash); cached jsonb; calls integer; opened timestamptz;
begin
  if owner is null then return null; end if;
  select r.body into cached from birus_private.agent_reads r
  where r.user_id = owner and r.assignment_id = p_assignment_id and r.file_id = coalesce(p_file_id, '')
    and r.read_at > now() - case when coalesce(p_file_id, '') = '' then interval '30 minutes' else interval '1 day' end;
  if cached is not null then return jsonb_build_object('cached', cached); end if;

  update birus_private.agent_tokens t set
    campus_calls = case when t.campus_window > now() - interval '10 minutes' then t.campus_calls + 1 else 1 end,
    campus_window = case when t.campus_window > now() - interval '10 minutes' then t.campus_window else now() end
  where t.user_id = owner
  returning t.campus_calls, t.campus_window into calls, opened;
  return jsonb_build_object('allowed', calls <= 10, 'retryAt', opened + interval '10 minutes');
end;
$$;

create function public.birus_agent_save_read(p_token_hash text, p_assignment_id text, p_file_id text, p_body jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.agent_owner(p_token_hash);
begin
  if owner is null or jsonb_typeof(p_body) <> 'object' then return false; end if;
  insert into birus_private.agent_reads (user_id, assignment_id, file_id, body)
  values (owner, p_assignment_id, coalesce(p_file_id, ''), p_body)
  on conflict (user_id, assignment_id, file_id) do update set body = excluded.body, read_at = now();
  delete from birus_private.agent_reads where user_id = owner and read_at < now() - interval '7 days';
  return true;
end;
$$;

revoke execute on function public.birus_agent_read(text, text, text), public.birus_agent_save_read(text, text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.birus_agent_read(text, text, text), public.birus_agent_save_read(text, text, text, jsonb)
  to service_role;

notify pgrst, 'reload schema';
commit;
