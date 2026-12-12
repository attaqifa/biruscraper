begin;

-- Unpaid kompen doubles every semester, so a tick records the semester it was paid in to freeze its price.
-- Rows from before this column count as paid in the semester right after the alpa.
alter table birus_private.compensation_checks
  add column paid_term text check (paid_term is null or length(paid_term) between 1 and 60);

-- Same signature as before. The paid semester comes from the owner's stored attendance, never from the browser.
create or replace function public.birus_compensation_check(p_session_hash text, p_term text, p_title text, p_done boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare owner uuid := birus_private.session_owner(p_session_hash);
begin
  if owner is null then return false; end if;
  if not p_done then
    delete from birus_private.compensation_checks where user_id = owner and term = p_term and title = p_title;
    return true;
  end if;
  if (select count(*) from birus_private.compensation_checks where user_id = owner) >= 200 then return false; end if;
  insert into birus_private.compensation_checks (user_id, term, title, paid_term)
  values (owner, p_term, p_title, (select nullif(left(s.data->>'term', 60), '') from birus_private.student_academics s
    where s.user_id = owner and s.kind = 'attendance'))
  on conflict do nothing;
  return true;
end;
$$;

revoke execute on function public.birus_compensation_check(text, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.birus_compensation_check(text, text, text, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
