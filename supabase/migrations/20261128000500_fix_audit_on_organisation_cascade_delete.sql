-- Skip audit_log inserts in crm_touch_and_audit during parent organisation cascade deletes.
create or replace function private.crm_touch_and_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
  org uuid;
  actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) ->> 'organisation_id') is distinct from (to_jsonb(old) ->> 'organisation_id') then
      raise exception 'Organisation ownership cannot be changed' using errcode = '42501';
    end if;
    if to_jsonb(old) ? 'created_by'
      and (to_jsonb(new) ->> 'created_by') is distinct from (to_jsonb(old) ->> 'created_by') then
      raise exception 'Record creator cannot be changed' using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;
  if tg_op = 'DELETE' then
    rid := old.id;
    org := old.organisation_id;
    if not exists (select 1 from public.organisations o where o.id = org) then
      return old;
    end if;
  else
    rid := new.id;
    org := new.organisation_id;
  end if;
  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values (org, actor, 'crm.' || lower(tg_table_name) || '.' || lower(tg_op), tg_table_name, rid);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.crm_touch_and_audit() from public, anon, authenticated;
