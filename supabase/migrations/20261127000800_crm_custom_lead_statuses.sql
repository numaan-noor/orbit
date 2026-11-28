-- Tenant-configurable lead statuses with protected system lifecycle states.
create table public.crm_lead_statuses (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  status_key text not null check (status_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  position integer not null check (position between 0 and 999),
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (organisation_id,status_key),
  unique (organisation_id,position)
);
create unique index crm_lead_statuses_label_idx
  on public.crm_lead_statuses(organisation_id,lower(label));
alter table public.crm_lead_statuses enable row level security;
revoke all on public.crm_lead_statuses from anon,authenticated;
grant select,insert,update on public.crm_lead_statuses to authenticated;
create policy "Organisation members read lead statuses" on public.crm_lead_statuses
  for select to authenticated using (private.is_organisation_member(organisation_id));
create policy "CRM administrators manage lead statuses" on public.crm_lead_statuses
  for insert to authenticated with check (
    not is_system and created_by=(select auth.uid())
    and private.has_crm_permission(organisation_id,'pipelines.manage')
  );
create policy "CRM administrators update custom lead statuses" on public.crm_lead_statuses
  for update to authenticated using (
    not is_system and private.has_crm_permission(organisation_id,'pipelines.manage')
  ) with check (
    not is_system and private.has_crm_permission(organisation_id,'pipelines.manage')
  );

create or replace function private.crm_seed_lead_statuses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.crm_lead_statuses(organisation_id,status_key,label,position,is_system,created_by)
  values
    (new.id,'new','New',0,true,new.created_by),
    (new.id,'contacted','Contacted',1,true,new.created_by),
    (new.id,'qualified','Qualified',2,true,new.created_by),
    (new.id,'converted','Converted',3,true,new.created_by),
    (new.id,'disqualified','Disqualified',4,true,new.created_by)
  on conflict (organisation_id,status_key) do nothing;
  return new;
end
$$;
revoke all on function private.crm_seed_lead_statuses() from public,anon,authenticated;
insert into public.crm_lead_statuses(organisation_id,status_key,label,position,is_system,created_by)
select organisation.id,status.key,status.label,status.position,true,organisation.created_by
from public.organisations organisation
cross join (values
  ('new','New',0),
  ('contacted','Contacted',1),
  ('qualified','Qualified',2),
  ('converted','Converted',3),
  ('disqualified','Disqualified',4)
) as status(key,label,position)
on conflict (organisation_id,status_key) do nothing;
create trigger organisations_seed_crm_lead_statuses
  after insert on public.organisations
  for each row execute function private.crm_seed_lead_statuses();

create or replace function private.crm_protect_system_lead_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op='DELETE' then
    if old.is_system then
      raise exception 'System lead statuses cannot be deleted' using errcode='42501';
    end if;
    return old;
  end if;
  if new.organisation_id is distinct from old.organisation_id
      or new.created_by is distinct from old.created_by
      or new.status_key is distinct from old.status_key then
    raise exception 'Lead status ownership and keys cannot be changed' using errcode='42501';
  end if;
  if old.is_system and new is distinct from old then
    raise exception 'System lead statuses cannot be changed' using errcode='42501';
  end if;
  return new;
end
$$;
revoke all on function private.crm_protect_system_lead_status() from public,anon,authenticated;
create trigger crm_lead_status_protection
  before update or delete on public.crm_lead_statuses
  for each row execute function private.crm_protect_system_lead_status();

alter table public.crm_leads drop constraint crm_leads_status_check;
alter table public.crm_leads
  add constraint crm_leads_status_fk
  foreign key (organisation_id,status)
  references public.crm_lead_statuses(organisation_id,status_key)
  on update restrict on delete restrict;

create or replace function private.crm_validate_lead_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='UPDATE' and new.organisation_id is distinct from old.organisation_id then
    raise exception 'Lead organisation ownership cannot be changed' using errcode='42501';
  end if;
  if tg_op='INSERT' then
    if not exists (
      select 1 from public.crm_lead_statuses status
      where status.organisation_id=new.organisation_id
        and status.status_key=new.status and status.is_active
    ) then
      raise exception 'Choose an active lead status for this organisation' using errcode='23514';
    end if;
  elsif new.status is distinct from old.status and not exists (
    select 1 from public.crm_lead_statuses status
    where status.organisation_id=new.organisation_id
      and status.status_key=new.status and status.is_active
  ) then
    raise exception 'Choose an active lead status for this organisation' using errcode='23514';
  end if;
  return new;
end
$$;
revoke all on function private.crm_validate_lead_status() from public,anon,authenticated;
create trigger crm_leads_validate_status
  before insert or update of status,organisation_id on public.crm_leads
  for each row execute function private.crm_validate_lead_status();
