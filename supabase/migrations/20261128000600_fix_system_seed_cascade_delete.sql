-- Allow parent organisation cascade deletes while retaining full protection for live workspaces.
create or replace function private.audit_travel_enquiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  org_id uuid := (changed_row ->> 'organisation_id')::uuid;
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organisations o where o.id = org_id) then
    return old;
  end if;
  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    org_id,
    auth.uid(),
    'travel_enquiry.' || lower(tg_op),
    'travel_enquiry',
    (changed_row ->> 'id')::uuid,
    jsonb_build_object('status', changed_row -> 'status')
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.audit_travel_enquiry() from public, anon, authenticated;

create or replace function private.crm_protect_system_lead_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_system and exists (select 1 from public.organisations o where o.id = old.organisation_id) then
      raise exception 'System lead statuses cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.organisation_id is distinct from old.organisation_id
      or new.created_by is distinct from old.created_by
      or new.status_key is distinct from old.status_key then
    raise exception 'Lead status ownership and keys cannot be changed' using errcode = '42501';
  end if;
  if old.is_system and new is distinct from old then
    raise exception 'System lead statuses cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.crm_protect_system_lead_status() from public, anon, authenticated;

create or replace function private.crm_protect_system_activity_type()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_system and exists (select 1 from public.organisations o where o.id = old.organisation_id) then
      raise exception 'System activity types cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.organisation_id is distinct from old.organisation_id
      or new.created_by is distinct from old.created_by
      or new.type_key is distinct from old.type_key then
    raise exception 'Activity type ownership and keys cannot be changed' using errcode = '42501';
  end if;
  if old.is_system and new is distinct from old then
    raise exception 'System activity types cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.crm_protect_system_activity_type() from public, anon, authenticated;
