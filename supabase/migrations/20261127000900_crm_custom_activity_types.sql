-- Tenant-configurable CRM activity types; preserve the system types used by automation.
create table public.crm_activity_types (
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  type_key text not null check (type_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  position integer not null check (position between 0 and 999),
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (organisation_id,type_key),
  unique (organisation_id,position)
);
create unique index crm_activity_types_label_idx
  on public.crm_activity_types(organisation_id,lower(label));
alter table public.crm_activity_types enable row level security;
revoke all on public.crm_activity_types from anon,authenticated;
grant select,insert,update on public.crm_activity_types to authenticated;
create policy "Organisation members read activity types" on public.crm_activity_types
  for select to authenticated using (private.is_organisation_member(organisation_id));
create policy "CRM administrators create activity types" on public.crm_activity_types
  for insert to authenticated with check (
    not is_system and created_by=(select auth.uid())
    and private.has_crm_permission(organisation_id,'pipelines.manage')
  );
create policy "CRM administrators update custom activity types" on public.crm_activity_types
  for update to authenticated using (
    not is_system and private.has_crm_permission(organisation_id,'pipelines.manage')
  ) with check (
    not is_system and private.has_crm_permission(organisation_id,'pipelines.manage')
  );

create or replace function private.crm_seed_activity_types()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.crm_activity_types(organisation_id,type_key,label,position,is_system,created_by)
  values
    (new.id,'task','Task',0,true,new.created_by),
    (new.id,'meeting','Meeting',1,true,new.created_by),
    (new.id,'call','Call',2,true,new.created_by),
    (new.id,'email','Email',3,true,new.created_by),
    (new.id,'follow_up','Follow-up',4,true,new.created_by),
    (new.id,'reminder','Reminder',5,true,new.created_by),
    (new.id,'site_visit','Site visit',6,true,new.created_by),
    (new.id,'note','Note',7,true,new.created_by),
    (new.id,'other','Other',8,true,new.created_by)
  on conflict (organisation_id,type_key) do nothing;
  return new;
end
$$;
revoke all on function private.crm_seed_activity_types() from public,anon,authenticated;
insert into public.crm_activity_types(organisation_id,type_key,label,position,is_system,created_by)
select organisation.id,activity.type_key,activity.label,activity.position,true,organisation.created_by
from public.organisations organisation
cross join (values
  ('task','Task',0),
  ('meeting','Meeting',1),
  ('call','Call',2),
  ('email','Email',3),
  ('follow_up','Follow-up',4),
  ('reminder','Reminder',5),
  ('site_visit','Site visit',6),
  ('note','Note',7),
  ('other','Other',8)
) as activity(type_key,label,position)
on conflict (organisation_id,type_key) do nothing;
create trigger organisations_seed_crm_activity_types
  after insert on public.organisations
  for each row execute function private.crm_seed_activity_types();

create or replace function private.crm_protect_system_activity_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op='DELETE' then
    if old.is_system then
      raise exception 'System activity types cannot be deleted' using errcode='42501';
    end if;
    return old;
  end if;
  if new.organisation_id is distinct from old.organisation_id
      or new.created_by is distinct from old.created_by
      or new.type_key is distinct from old.type_key then
    raise exception 'Activity type ownership and keys cannot be changed' using errcode='42501';
  end if;
  if old.is_system and new is distinct from old then
    raise exception 'System activity types cannot be changed' using errcode='42501';
  end if;
  return new;
end
$$;
revoke all on function private.crm_protect_system_activity_type() from public,anon,authenticated;
create trigger crm_activity_type_protection
  before update or delete on public.crm_activity_types
  for each row execute function private.crm_protect_system_activity_type();

alter table public.crm_activities drop constraint crm_activities_activity_type_check;
alter table public.crm_activities
  add constraint crm_activities_type_fk
  foreign key (organisation_id,activity_type)
  references public.crm_activity_types(organisation_id,type_key)
  on update restrict on delete restrict;

create or replace function private.crm_validate_activity_type()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='UPDATE' and new.organisation_id is distinct from old.organisation_id then
    raise exception 'Activity organisation ownership cannot be changed' using errcode='42501';
  end if;
  if tg_op='INSERT' then
    if not exists (
      select 1 from public.crm_activity_types activity_type
      where activity_type.organisation_id=new.organisation_id
        and activity_type.type_key=new.activity_type and activity_type.is_active
    ) then
      raise exception 'Choose an active activity type for this organisation' using errcode='23514';
    end if;
  elsif new.activity_type is distinct from old.activity_type and not exists (
    select 1 from public.crm_activity_types activity_type
    where activity_type.organisation_id=new.organisation_id
      and activity_type.type_key=new.activity_type and activity_type.is_active
  ) then
    raise exception 'Choose an active activity type for this organisation' using errcode='23514';
  end if;
  return new;
end
$$;
revoke all on function private.crm_validate_activity_type() from public,anon,authenticated;
create trigger crm_activities_validate_type
  before insert or update of activity_type,organisation_id on public.crm_activities
  for each row execute function private.crm_validate_activity_type();
