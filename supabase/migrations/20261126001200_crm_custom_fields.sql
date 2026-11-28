-- Custom field definitions are tenant-owned, and values remain structured JSON on their records.
create table public.crm_custom_field_definitions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  entity_type text not null check (entity_type in ('lead','contact','account','opportunity')),
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label text not null check (char_length(btrim(label)) between 2 and 80),
  field_type text not null check (field_type in ('text','number','date','boolean','select')),
  is_required boolean not null default false,
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options)='array' and jsonb_array_length(options)<=30),
  position smallint not null default 0 check (position between 0 and 100),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,entity_type,field_key),
  unique (organisation_id,id),
  check ((field_type='select' and jsonb_array_length(options) between 1 and 30) or (field_type<>'select' and jsonb_array_length(options)=0)),
  check (field_type='select' or not is_required or field_type in ('text','number','date','boolean'))
);
create index crm_custom_fields_org_entity_idx on public.crm_custom_field_definitions(organisation_id,entity_type,is_active,position);
alter table public.crm_custom_field_definitions enable row level security;
revoke all on public.crm_custom_field_definitions from anon,authenticated;
grant select,insert on public.crm_custom_field_definitions to authenticated;
grant update (is_active) on public.crm_custom_field_definitions to authenticated;

alter table public.crm_opportunities add column custom_fields jsonb not null default '{}'::jsonb
  check (jsonb_typeof(custom_fields)='object');

create or replace function private.can_manage_crm_custom_fields(target_organisation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_organisation_admin(target_organisation_id) or exists (
    select 1 from public.crm_membership_roles r where r.organisation_id=target_organisation_id and r.user_id=auth.uid() and r.role='crm_admin'
  )
$$;
revoke all on function private.can_manage_crm_custom_fields(uuid) from public,anon;
grant execute on function private.can_manage_crm_custom_fields(uuid) to authenticated;

create policy "Members read custom field definitions" on public.crm_custom_field_definitions for select to authenticated
  using (private.is_organisation_member(organisation_id));
create policy "CRM admins create custom field definitions" on public.crm_custom_field_definitions for insert to authenticated
  with check (private.can_manage_crm_custom_fields(organisation_id) and created_by=(select auth.uid()));
create policy "CRM admins update custom field definitions" on public.crm_custom_field_definitions for update to authenticated
  using (private.can_manage_crm_custom_fields(organisation_id)) with check (private.can_manage_crm_custom_fields(organisation_id));
create trigger crm_custom_fields_touch_audit before insert or update on public.crm_custom_field_definitions
  for each row execute function private.crm_touch_and_audit();

create or replace function private.crm_validate_custom_field_definition()
returns trigger language plpgsql set search_path = '' as $$
declare option_total integer; distinct_total integer;
begin
  if tg_op='UPDATE' and (new.organisation_id is distinct from old.organisation_id or new.entity_type is distinct from old.entity_type or new.field_key is distinct from old.field_key or new.field_type is distinct from old.field_type or new.options is distinct from old.options or new.is_required is distinct from old.is_required) then
    raise exception 'Custom field identity, type, options and required status are immutable after creation' using errcode='22023';
  end if;
  if new.field_type='select' then
    if exists(select 1 from jsonb_array_elements(new.options) item(value) where jsonb_typeof(item.value)<>'string' or char_length(btrim(item.value#>>'{}')) not between 1 and 80) then
      raise exception 'Select options must be non-empty text values of at most 80 characters' using errcode='22023';
    end if;
    select count(*),count(distinct value#>>'{}') into option_total,distinct_total from jsonb_array_elements(new.options) item(value);
    if option_total<>distinct_total then raise exception 'Select options must be unique' using errcode='22023'; end if;
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_custom_field_definition() from public,anon,authenticated;
create trigger crm_custom_fields_validate_definition before insert or update on public.crm_custom_field_definitions
  for each row execute function private.crm_validate_custom_field_definition();

create or replace function private.crm_validate_custom_field_values()
returns trigger language plpgsql security definer set search_path = '' as $$
declare org_id uuid; entity text; values_json jsonb; old_values jsonb; item record; definition public.crm_custom_field_definitions%rowtype; item_value jsonb;
begin
  org_id := (to_jsonb(new)->>'organisation_id')::uuid;
  entity := case tg_table_name when 'crm_leads' then 'lead' when 'crm_contacts' then 'contact' when 'crm_accounts' then 'account' when 'crm_opportunities' then 'opportunity' end;
  values_json := coalesce(to_jsonb(new)->'custom_fields','{}'::jsonb);
  if jsonb_typeof(values_json) is distinct from 'object' then raise exception 'Custom field values must be an object' using errcode='22023'; end if;
  if tg_op='UPDATE' then old_values:=coalesce(to_jsonb(old)->'custom_fields','{}'::jsonb); end if;
  for item in select key,value from jsonb_each(values_json) loop
    select * into definition from public.crm_custom_field_definitions d where d.organisation_id=org_id and d.entity_type=entity and d.field_key=item.key;
    if not found then raise exception 'Custom field % is not defined for this record type',item.key using errcode='22023'; end if;
    if not definition.is_active then
      if tg_op='UPDATE' and old_values->item.key is not distinct from item.value then continue; end if;
      raise exception 'Custom field % is inactive and cannot be changed',definition.label using errcode='22023';
    end if;
    item_value:=item.value;
    if item_value='null'::jsonb then
      if definition.is_required then raise exception 'Custom field % is required',definition.label using errcode='22023'; end if;
      continue;
    end if;
    if definition.field_type='text' then
      if jsonb_typeof(item_value)<>'string' or char_length(item_value#>>'{}')>2000 or (definition.is_required and char_length(btrim(item_value#>>'{}'))=0) then raise exception 'Custom field % must be valid text',definition.label using errcode='22023'; end if;
    elsif definition.field_type='number' then
      if jsonb_typeof(item_value)<>'number' then raise exception 'Custom field % must be a number',definition.label using errcode='22023'; end if;
    elsif definition.field_type='boolean' then
      if jsonb_typeof(item_value)<>'boolean' then raise exception 'Custom field % must be true or false',definition.label using errcode='22023'; end if;
    elsif definition.field_type='select' then
      if jsonb_typeof(item_value)<>'string' or not definition.options @> jsonb_build_array(item_value#>>'{}') then raise exception 'Custom field % has an unavailable option',definition.label using errcode='22023'; end if;
    elsif definition.field_type='date' then
      if jsonb_typeof(item_value)<>'string' or item_value#>>'{}' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Custom field % must be a valid date',definition.label using errcode='22023'; end if;
      begin perform (item_value#>>'{}')::date; exception when others then raise exception 'Custom field % must be a valid date',definition.label using errcode='22023'; end;
    end if;
  end loop;
  for definition in select * from public.crm_custom_field_definitions d where d.organisation_id=org_id and d.entity_type=entity and d.is_active and d.is_required loop
    item_value:=values_json->definition.field_key;
    if item_value is null or item_value='null'::jsonb or (jsonb_typeof(item_value)='string' and char_length(btrim(item_value#>>'{}'))=0) then
      raise exception 'Custom field % is required',definition.label using errcode='22023';
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.crm_validate_custom_field_values() from public,anon,authenticated;
create trigger crm_leads_validate_custom_fields before insert or update of custom_fields on public.crm_leads for each row execute function private.crm_validate_custom_field_values();
create trigger crm_contacts_validate_custom_fields before insert or update of custom_fields on public.crm_contacts for each row execute function private.crm_validate_custom_field_values();
create trigger crm_accounts_validate_custom_fields before insert or update of custom_fields on public.crm_accounts for each row execute function private.crm_validate_custom_field_values();
create trigger crm_opportunities_validate_custom_fields before insert or update of custom_fields on public.crm_opportunities for each row execute function private.crm_validate_custom_field_values();
