begin;

-- A member links one private Telegram chat for deadline reminders. Only the numeric chat id is stored.
create table birus_private.telegram_links (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  chat_id bigint not null unique,
  linked_at timestamptz not null default now()
);
alter table birus_private.telegram_links enable row level security;

-- A short-lived one-time code carries the dashboard session into the bot's /start message.
create table birus_private.telegram_link_codes (
  user_id uuid primary key references public.birus_accounts on delete cascade,
  code_hash text not null unique check (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null
);
alter table birus_private.telegram_link_codes enable row level security;

-- One row per reminder claimed, so each deadline is reminded at most once per window. A new deadline gets new rows.
create table birus_private.telegram_reminders (
  user_id uuid not null references public.birus_accounts on delete cascade,
  item text not null check (item ~ '^(assign|quiz):[1-9][0-9]*$'),
  due_at timestamptz not null,
  reminder text not null check (reminder in ('24h', '3h')),
  claimed_at timestamptz not null default now(),
  primary key (user_id, item, due_at, reminder)
);
alter table birus_private.telegram_reminders enable row level security;

revoke all on table birus_private.telegram_links, birus_private.telegram_link_codes, birus_private.telegram_reminders
  from public, anon, authenticated, service_role;

create function public.birus_telegram_status(p_session_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('linkedAt', (select l.linked_at from birus_private.telegram_links l where l.user_id = a.user_id))
  from public.birus_accounts a where a.user_id = birus_private.session_owner(p_session_hash);
$$;

create function public.birus_telegram_link_code(p_session_hash text, p_code_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash); expiry timestamptz := now() + interval '10 minutes';
begin
  if owner is null then return null; end if;
  insert into birus_private.telegram_link_codes (user_id, code_hash, expires_at) values (owner, p_code_hash, expiry)
  on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return jsonb_build_object('expiresAt', expiry);
end;
$$;

create function public.birus_telegram_unlink(p_session_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return false; end if;
  delete from birus_private.telegram_links where user_id = owner;
  delete from birus_private.telegram_link_codes where user_id = owner;
  return true;
end;
$$;

-- Called by the bot webhook. A code works once and only before it expires; a chat belongs to one member.
create function public.birus_telegram_link(p_code_hash text, p_chat_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  delete from birus_private.telegram_link_codes where code_hash = p_code_hash and expires_at > now() returning user_id into owner;
  if owner is null then return false; end if;
  delete from birus_private.telegram_links where chat_id = p_chat_id and user_id <> owner;
  insert into birus_private.telegram_links (user_id, chat_id) values (owner, p_chat_id)
  on conflict (user_id) do update set chat_id = excluded.chat_id, linked_at = now();
  return true;
end;
$$;

-- /stop in the bot, or Telegram reporting that the chat blocked the bot.
create function public.birus_telegram_forget_chat(p_chat_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from birus_private.telegram_links where chat_id = p_chat_id;
  return found;
end;
$$;

-- Claims unsent reminders for unsubmitted tasks and quizzes due within 24 hours. Each item gets the tightest window
-- it is in, so an item found late is reminded once. The insert is the claim: concurrent runs cannot send twice.
create function public.birus_telegram_claim_reminders(p_limit integer) returns jsonb
language sql security definer set search_path = '' as $$
  delete from birus_private.telegram_reminders where due_at < now() - interval '30 days';

  with due as (
    select l.user_id, l.chat_id, 'assign:' || t.id as item, t.title, c.name as course, t.due_at, t.submission as state, t.checked_at
      from birus_private.telegram_links l
      join public.birus_assignments t on t.user_id = l.user_id and t.archived_at is null
        and t.submission in ('not_submitted', 'draft') and t.due_at > now() and t.due_at <= now() + interval '24 hours'
      join public.birus_courses c on c.user_id = t.user_id and c.course_key = t.course_key
    union all
    select l.user_id, l.chat_id, 'quiz:' || q.id, q.title, c.name, q.closes_at, q.attempt, q.checked_at
      from birus_private.telegram_links l
      join birus_private.quizzes q on q.user_id = l.user_id and q.availability in ('open', 'upcoming')
        and q.attempt in ('not_submitted', 'in_progress') and q.closes_at > now() and q.closes_at <= now() + interval '24 hours'
      join public.birus_courses c on c.user_id = q.user_id and c.course_key = q.course_key
  ), windowed as (
    select due.*, case when due_at <= now() + interval '3 hours' then '3h' else '24h' end as reminder from due
  ), pending as (
    select w.* from windowed w where not exists (select 1 from birus_private.telegram_reminders r
      where r.user_id = w.user_id and r.item = w.item and r.due_at = w.due_at and r.reminder = w.reminder)
    order by w.due_at, w.user_id, w.item limit greatest(p_limit, 0)
  ), claimed as (
    insert into birus_private.telegram_reminders (user_id, item, due_at, reminder)
    select user_id, item, due_at, reminder from pending
    on conflict do nothing
    returning user_id, item, due_at, reminder
  )
  select coalesce(jsonb_agg(jsonb_build_object('userId', p.user_id, 'chatId', p.chat_id, 'item', p.item, 'title', p.title,
      'course', p.course, 'dueAt', p.due_at, 'reminder', p.reminder, 'state', p.state, 'checkedAt', p.checked_at)
      order by p.due_at, p.user_id, p.item), '[]'::jsonb)
    from claimed c join pending p using (user_id, item, due_at, reminder);
$$;

-- A send that failed for a temporary reason is released so the next run retries it inside the same window.
create function public.birus_telegram_release_reminder(p_user uuid, p_item text, p_due_at timestamptz, p_reminder text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from birus_private.telegram_reminders where user_id = p_user and item = p_item and due_at = p_due_at and reminder = p_reminder;
  return found;
end;
$$;

revoke execute on function public.birus_telegram_status(text), public.birus_telegram_link_code(text, text),
  public.birus_telegram_unlink(text), public.birus_telegram_link(text, bigint), public.birus_telegram_forget_chat(bigint),
  public.birus_telegram_claim_reminders(integer), public.birus_telegram_release_reminder(uuid, text, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.birus_telegram_status(text), public.birus_telegram_link_code(text, text),
  public.birus_telegram_unlink(text), public.birus_telegram_link(text, bigint), public.birus_telegram_forget_chat(bigint),
  public.birus_telegram_claim_reminders(integer), public.birus_telegram_release_reminder(uuid, text, timestamptz, text)
  to service_role;

notify pgrst, 'reload schema';
commit;
