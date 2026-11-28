begin;

-- Claims the next due job, optionally for one owner, under the same two-worker limit.
create function birus_private.claim_job(p_user uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare owner uuid; claim birus_private.jobs; box text;
begin
  -- Serialize admission so concurrent invocations cannot exceed two campus workers.
  if not pg_try_advisory_xact_lock(736015, 1) then return null; end if;
  if (select count(*) from birus_private.jobs where lease_until > clock_timestamp()) >= 2 then return null; end if;
  select a.user_id into owner
  from public.birus_accounts a join birus_private.jobs j using (user_id) join birus_private.credentials c using (user_id)
  where a.connection = 'connected' and c.sealed is not null and j.run_after <= now()
    and (j.lease_until is null or j.lease_until <= now()) and (p_user is null or a.user_id = p_user)
  order by greatest(j.run_after, j.lease_until), a.user_id limit 1 for update of a skip locked;
  if not found then return null; end if;

  select sealed into box from birus_private.credentials where user_id = owner;
  if box is null then return null; end if;
  update birus_private.jobs set token = gen_random_uuid(), lease_until = now() + interval '135 seconds', attempts = attempts + 1
    where user_id = owner and run_after <= now() and (lease_until is null or lease_until <= now()) returning * into claim;
  if not found then return null; end if;
  update public.birus_accounts set sync = 'running', last_attempt_at = now() where user_id = owner;
  return jsonb_build_object('user_id', owner, 'token', claim.token, 'sealed', box, 'completed_courses', claim.completed_courses);
end;
$$;
revoke execute on function birus_private.claim_job(uuid) from public, anon, authenticated, service_role;

create or replace function public.birus_claim() returns jsonb
language sql security definer set search_path = '' as $$
  select birus_private.claim_job(null);
$$;

-- Lets a signed-in owner run only their own due job, never another member's.
create function public.birus_session_claim(p_session_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return null; end if;
  return birus_private.claim_job(owner);
end;
$$;
revoke execute on function public.birus_session_claim(text) from public, anon, authenticated, service_role;
grant execute on function public.birus_session_claim(text) to service_role;

notify pgrst, 'reload schema';
commit;
