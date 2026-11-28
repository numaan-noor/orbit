-- Reusable tenant-owned support ticket categories with trusted database validation.
create table public.crm_ticket_categories (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id)
);
create unique index crm_ticket_categories_name_idx on public.crm_ticket_categories(organisation_id,lower(btrim(name)));
create index crm_ticket_categories_active_idx on public.crm_ticket_categories(organisation_id,name) where is_active;
alter table public.crm_ticket_categories enable row level security;
revoke all on public.crm_ticket_categories from anon,authenticated;
grant select,insert,update on public.crm_ticket_categories to authenticated;
create policy "CRM members read support categories" on public.crm_ticket_categories for select to authenticated
  using (private.is_organisation_member(organisation_id));
create policy "CRM administrators create support categories" on public.crm_ticket_categories for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'users.manage') and created_by=(select auth.uid()));
create policy "CRM administrators update support categories" on public.crm_ticket_categories for update to authenticated
  using (private.has_crm_permission(organisation_id,'users.manage'))
  with check (private.has_crm_permission(organisation_id,'users.manage'));
create trigger crm_ticket_categories_touch_audit before insert or update or delete
  on public.crm_ticket_categories for each row execute function private.crm_touch_and_audit();

insert into public.crm_ticket_categories(organisation_id,name,created_by)
select o.id,'General',o.created_by from public.organisations o
on conflict do nothing;
insert into public.crm_ticket_categories(organisation_id,name,created_by)
select distinct t.organisation_id,btrim(t.category),o.created_by
from public.crm_tickets t join public.organisations o on o.id=t.organisation_id
where char_length(btrim(t.category)) between 1 and 80
on conflict do nothing;

create or replace function private.crm_seed_ticket_category()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.crm_ticket_categories(organisation_id,name,created_by)
  values(new.id,'General',new.created_by) on conflict do nothing;
  return new;
end $$;
revoke all on function private.crm_seed_ticket_category() from public,anon,authenticated;
create trigger organisations_seed_crm_ticket_category after insert on public.organisations
  for each row execute function private.crm_seed_ticket_category();

create or replace function private.crm_validate_ticket_category()
returns trigger language plpgsql security definer set search_path = '' as $$
declare canonical_name text;
begin
  select c.name into canonical_name from public.crm_ticket_categories c
  where c.organisation_id=new.organisation_id and c.is_active and lower(btrim(c.name))=lower(btrim(new.category));
  if not found then raise exception 'Choose an active support category for this organisation' using errcode='23514'; end if;
  new.category:=canonical_name;
  return new;
end $$;
revoke all on function private.crm_validate_ticket_category() from public,anon,authenticated;
create trigger crm_tickets_validate_category before insert or update of category
  on public.crm_tickets for each row execute function private.crm_validate_ticket_category();
