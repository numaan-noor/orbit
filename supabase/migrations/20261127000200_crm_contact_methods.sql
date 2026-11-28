-- Store additional contact channels without overloading the legacy primary fields.
create table public.crm_contact_methods (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  contact_id uuid not null,
  method_type text not null check (method_type in ('email','phone')),
  label text not null default '' check (char_length(label)<=40),
  value text not null check (char_length(btrim(value)) between 3 and 254),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (organisation_id,contact_id) references public.crm_contacts(organisation_id,id) on delete cascade,
  foreign key (organisation_id,created_by) references public.organisation_memberships(organisation_id,user_id) on delete cascade,
  check (method_type<>'email' or btrim(value) ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  check (method_type<>'phone' or btrim(value) ~ '^[0-9+() .-]{3,32}$')
);
create unique index crm_contact_methods_unique_value_idx
  on public.crm_contact_methods(organisation_id,contact_id,method_type,lower(btrim(value)));
create unique index crm_contact_methods_unique_email_org_idx
  on public.crm_contact_methods(organisation_id,lower(btrim(value))) where method_type='email';
create index crm_contact_methods_contact_idx
  on public.crm_contact_methods(organisation_id,contact_id,method_type);
alter table public.crm_contact_methods enable row level security;
revoke all on public.crm_contact_methods from anon,authenticated;
grant select,insert,update,delete on public.crm_contact_methods to authenticated;
create policy "CRM users read methods on accessible contacts" on public.crm_contact_methods for select to authenticated
  using (private.crm_can_access_record(organisation_id,'contact',contact_id,false));
create policy "CRM users add methods to editable contacts" on public.crm_contact_methods for insert to authenticated
  with check (created_by=(select auth.uid()) and private.crm_can_access_record(organisation_id,'contact',contact_id,true));
create policy "CRM users update methods on editable contacts" on public.crm_contact_methods for update to authenticated
  using (private.crm_can_access_record(organisation_id,'contact',contact_id,true))
  with check (private.crm_can_access_record(organisation_id,'contact',contact_id,true));
create policy "CRM users delete methods on editable contacts" on public.crm_contact_methods for delete to authenticated
  using (private.crm_can_access_record(organisation_id,'contact',contact_id,true));

create or replace function private.crm_validate_contact_method()
returns trigger language plpgsql security definer set search_path = '' as $$
declare primary_phone text; alternate_phone text;
begin
  if tg_op='UPDATE' and new.created_by is distinct from old.created_by then
    raise exception 'Contact method creator cannot be changed' using errcode='42501';
  end if;
  if new.method_type='email' then
    new.value:=lower(btrim(new.value));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.organisation_id::text||':'||new.value,0));
    if exists(select 1 from public.crm_contacts c where c.organisation_id=new.organisation_id and lower(btrim(c.email))=new.value)
      or exists(select 1 from public.crm_contact_methods m where m.organisation_id=new.organisation_id and m.method_type='email' and lower(btrim(m.value))=new.value and m.id is distinct from new.id) then
      raise exception 'This email address is already used by a contact in the organisation' using errcode='23505';
    end if;
  else
    new.value:=btrim(new.value);
    select c.phone,c.alternate_phone into primary_phone,alternate_phone from public.crm_contacts c where c.organisation_id=new.organisation_id and c.id=new.contact_id;
    if new.value in (coalesce(primary_phone,''),coalesce(alternate_phone,'')) then
      raise exception 'This number is already saved as a primary contact phone' using errcode='23505';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_contact_method() from public,anon,authenticated;
create trigger crm_contact_methods_validate before insert or update of method_type,value,contact_id,created_by
  on public.crm_contact_methods for each row execute function private.crm_validate_contact_method();

create or replace function private.crm_reject_duplicate_contact_method_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null then return new; end if;
  if exists(select 1 from public.crm_contact_methods m where m.organisation_id=new.organisation_id
      and m.method_type='email' and lower(btrim(m.value))=lower(btrim(new.email)) and m.contact_id is distinct from new.id) then
    raise exception 'A contact email is already used by another contact method' using errcode='23505';
  end if;
  return new;
end $$;
revoke all on function private.crm_reject_duplicate_contact_method_email() from public,anon,authenticated;
create trigger crm_contacts_reject_duplicate_method_email before insert or update of email
  on public.crm_contacts for each row execute function private.crm_reject_duplicate_contact_method_email();

create or replace function private.crm_audit_contact_method()
returns trigger language plpgsql security definer set search_path = '' as $$
declare entry public.crm_contact_methods;
begin
  if tg_op='DELETE' then entry:=old; else entry:=new; end if;
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id,details)
    values(entry.organisation_id,auth.uid(),'crm.contact_method.'||lower(tg_op),'crm_contact_method',entry.id,
      jsonb_build_object('contact_id',entry.contact_id,'method_type',entry.method_type));
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.crm_audit_contact_method() from public,anon,authenticated;
create trigger crm_contact_methods_audit after insert or update or delete
  on public.crm_contact_methods for each row execute function private.crm_audit_contact_method();
