do $$ begin
  if (select count(*) from auth.users) <> 3
    or (select count(*) from public.birus_accounts) <> 2
    or (select count(*) from public.birus_assignments where id = '42') <> 2
    or (select count(*) from birus_private.credentials where sealed = 'synthetic-sealed-b') <> 1
    or (select count(*) from birus_private.jobs) <> 1 then raise exception 'Restore did not preserve the fixture'; end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-a000-000000000001';
do $$ begin
  if has_schema_privilege(current_user, 'birus_private', 'USAGE') or public.birus_snapshot()->'assignments'->0->>'submission' is distinct from 'submitted'
    or (select count(*) from public.birus_assignments) <> 1 then raise exception 'Restore did not preserve RLS'; end if;
end $$;
reset role;
select 'M3 private PostgreSQL backup restored and RLS passed' as result;
