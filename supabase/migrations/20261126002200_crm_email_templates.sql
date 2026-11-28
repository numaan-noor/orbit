-- Tenant-scoped CRM email templates; activities remain logs unless a provider is configured.
create table public.crm_email_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  subject text not null check (char_length(btrim(subject)) between 1 and 180),
  body text not null check (char_length(body) between 1 and 20000),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,name)
);
create index crm_email_templates_active_idx on public.crm_email_templates(organisation_id,name) where is_active;
alter table public.crm_email_templates enable row level security;
revoke all on public.crm_email_templates from anon,authenticated;
grant select,insert,update on public.crm_email_templates to authenticated;
create or replace function private.has_crm_permission(target_organisation_id uuid, requested_permission text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare assigned_role text;
begin
  if not private.is_organisation_member(target_organisation_id) then return false; end if;
  if private.is_organisation_admin(target_organisation_id) then return true; end if;
  select r.role into assigned_role from public.crm_membership_roles r
    where r.organisation_id=target_organisation_id and r.user_id=auth.uid();
  assigned_role := coalesce(assigned_role,'sales_representative');
  if requested_permission='email_templates.manage' then return assigned_role=any(array['crm_admin','sales_manager','marketing_manager']); end if;
  return case assigned_role
    when 'crm_admin' then true
    when 'sales_manager' then requested_permission = any(array[
      'leads.view_all','leads.create','leads.edit_all','leads.delete','leads.assign','leads.convert',
      'accounts.view_all','accounts.create','accounts.edit_all','accounts.delete',
      'contacts.view_all','contacts.create','contacts.edit_all','contacts.delete',
      'opportunities.view_all','opportunities.create','opportunities.edit_all','opportunities.delete','pipelines.view','pipelines.manage',
      'activities.view_all','activities.create','activities.edit_all','activities.delete','reports.view_all','records.export',
      'tickets.view_all','tickets.create','tickets.edit_all','tickets.assign','products.view_all'
    ])
    when 'sales_representative' then requested_permission = any(array[
      'leads.view_own','leads.create','leads.edit_own','leads.convert',
      'accounts.view_own','accounts.create','accounts.edit_own',
      'contacts.view_own','contacts.create','contacts.edit_own',
      'opportunities.view_own','opportunities.create','opportunities.edit_own','pipelines.view',
      'activities.view_own','activities.create','activities.edit_own','reports.view_self','records.export','products.view_all'
    ])
    when 'marketing_manager' then requested_permission = any(array[
      'leads.view_all','leads.create','leads.edit_all','leads.assign','contacts.view_all','contacts.create','contacts.edit_all',
      'accounts.view_all','campaigns.view_all','campaigns.manage','reports.marketing','records.export','pipelines.view'
    ])
    when 'support_agent' then requested_permission = any(array[
      'contacts.view_all','accounts.view_all','tickets.view_own','tickets.create','tickets.edit_own',
      'activities.view_all','activities.create','pipelines.view'
    ])
    when 'read_only' then requested_permission = any(array[
      'leads.view_all','contacts.view_all','accounts.view_all','opportunities.view_all','activities.view_all','reports.view_all','pipelines.view','products.view_all'
    ])
    else false
  end;
end $$;

create or replace function private.crm_validate_email_template()
returns trigger language plpgsql set search_path = '' as $$
declare variable_match text[]; variable_name text; unparsed text;
begin
  for variable_match in select regexp_matches(new.subject||E'\n'||new.body, '\{\{\s*([^{}]+)\s*\}\}', 'g') loop
    variable_name:=lower(btrim(variable_match[1]));
    if variable_name<>all(array['first_name','last_name','email','company','job_title','account_name']) then
      raise exception 'Unsupported CRM email template variable: %',variable_name using errcode='22023';
    end if;
  end loop;
  unparsed:=regexp_replace(new.subject||E'\n'||new.body,'\{\{\s*([^{}]+)\s*\}\}','','g');
  if unparsed like '%{{%' or unparsed like '%}}%' then
    raise exception 'Malformed CRM email template variable' using errcode='22023';
  end if;
  if tg_op='UPDATE' then new.updated_at:=now(); end if;
  return new;
end $$;
revoke all on function private.crm_validate_email_template() from public,anon,authenticated;
create trigger crm_email_templates_validate before insert or update on public.crm_email_templates
  for each row execute function private.crm_validate_email_template();
create trigger crm_email_templates_audit before insert or update or delete on public.crm_email_templates
  for each row execute function private.crm_touch_and_audit();
create policy "CRM users view email templates" on public.crm_email_templates for select to authenticated
  using (private.has_crm_permission(organisation_id,'email_templates.manage')
    or private.has_crm_permission(organisation_id,'activities.create')
    or private.has_crm_permission(organisation_id,'activities.view_all')
    or private.has_crm_permission(organisation_id,'activities.view_own'));
create policy "CRM managers create email templates" on public.crm_email_templates for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'email_templates.manage') and created_by=(select auth.uid()));
create policy "CRM managers update email templates" on public.crm_email_templates for update to authenticated
  using (private.has_crm_permission(organisation_id,'email_templates.manage'))
  with check (private.has_crm_permission(organisation_id,'email_templates.manage'));
create policy "CRM managers delete email templates" on public.crm_email_templates for delete to authenticated
  using (private.has_crm_permission(organisation_id,'email_templates.manage'));
