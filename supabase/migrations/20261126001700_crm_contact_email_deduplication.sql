-- Prevent duplicate contact emails within an organisation, including concurrent inserts.
-- Existing rows are preserved; the lock protects future writes without requiring a cleanup.
create index crm_contacts_org_email_lower_idx on public.crm_contacts(organisation_id,lower(btrim(email))) where email is not null;
create or replace function private.crm_reject_duplicate_contact_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null then return new; end if;
  if auth.uid() is not null and coalesce(auth.role(),'')<>'service_role' and (
      not private.is_organisation_member(new.organisation_id)
      or (tg_op='INSERT' and not private.has_crm_permission(new.organisation_id,'contacts.create'))
      or (tg_op='UPDATE' and not (private.has_crm_permission(new.organisation_id,'contacts.edit_all') or private.has_crm_permission(new.organisation_id,'contacts.edit_own')))
    ) then
    raise exception 'CRM contact permission required' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.organisation_id::text||':'||lower(btrim(new.email)),0)
  );
  if exists(select 1 from public.crm_contacts c where c.organisation_id=new.organisation_id
      and lower(btrim(c.email))=lower(btrim(new.email)) and c.id is distinct from new.id) then
    raise exception 'A contact with this email already exists in this organisation' using errcode='23505';
  end if;
  return new;
end $$;
revoke all on function private.crm_reject_duplicate_contact_email() from public,anon,authenticated;
create trigger crm_contacts_reject_duplicate_email before insert or update of email on public.crm_contacts
  for each row execute function private.crm_reject_duplicate_contact_email();
