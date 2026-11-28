-- CRM defaults and display numbering formats belong to each organisation.
create table public.crm_organisation_preferences (
  organisation_id uuid primary key references public.organisations(id) on delete cascade,
  default_currency text not null default 'INR' check (default_currency ~ '^[A-Z]{3}$'),
  currencies text[] not null default array['INR']::text[],
  quote_number_prefix text not null default 'CRM-Q-' check (quote_number_prefix ~ '^[A-Z0-9-]{1,20}$'),
  order_number_prefix text not null default 'CRM-SO-' check (order_number_prefix ~ '^[A-Z0-9-]{1,20}$'),
  number_padding smallint not null default 6 check (number_padding between 4 and 12),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(currencies) between 1 and 50),
  check (default_currency = any(currencies))
);

create or replace function private.crm_validate_preferences()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from unnest(new.currencies) currency
    where currency !~ '^[A-Z]{3}$'
  ) then
    raise exception 'Currencies must be three-letter uppercase ISO codes' using errcode='22023';
  end if;
  if cardinality(new.currencies) <> (select count(distinct currency) from unnest(new.currencies) currency) then
    raise exception 'Currency list cannot contain duplicates' using errcode='22023';
  end if;
  return new;
end
$$;
revoke all on function private.crm_validate_preferences() from public,anon,authenticated;
create trigger crm_preferences_validate
  before insert or update on public.crm_organisation_preferences
  for each row execute function private.crm_validate_preferences();
create or replace function private.crm_audit_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op='UPDATE' then new.updated_at:=now(); end if;
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id)
  values (new.organisation_id,auth.uid(),'crm.organisation_preferences.'||lower(tg_op),
    'crm_organisation_preferences',new.organisation_id);
  return new;
end
$$;
revoke all on function private.crm_audit_preferences() from public,anon,authenticated;
create trigger crm_preferences_audit
  before insert or update on public.crm_organisation_preferences
  for each row execute function private.crm_audit_preferences();

alter table public.crm_organisation_preferences enable row level security;
revoke all on public.crm_organisation_preferences from anon,authenticated;
grant select,insert,update on public.crm_organisation_preferences to authenticated;
create policy "Organisation members view CRM preferences" on public.crm_organisation_preferences
  for select to authenticated using (private.is_organisation_member(organisation_id));
create policy "CRM administrators create preferences" on public.crm_organisation_preferences
  for insert to authenticated with check (
    private.has_crm_permission(organisation_id,'settings.manage')
  );
create policy "CRM administrators update preferences" on public.crm_organisation_preferences
  for update to authenticated using (
    private.has_crm_permission(organisation_id,'settings.manage')
  ) with check (
    private.has_crm_permission(organisation_id,'settings.manage')
  );

insert into public.crm_organisation_preferences(organisation_id)
select id from public.organisations
on conflict (organisation_id) do nothing;

create or replace function private.crm_seed_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.crm_organisation_preferences(organisation_id)
  values (new.id)
  on conflict (organisation_id) do nothing;
  return new;
end
$$;
revoke all on function private.crm_seed_preferences() from public,anon,authenticated;
create trigger organisations_seed_crm_preferences
  after insert on public.organisations
  for each row execute function private.crm_seed_preferences();
