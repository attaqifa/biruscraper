begin;

alter table birus_private.credentials enable row level security;
alter table birus_private.jobs enable row level security;

commit;
