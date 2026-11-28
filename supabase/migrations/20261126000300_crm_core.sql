-- Tenant-scoped ORBIT CRM core: configurable pipeline, leads, accounts, contacts and opportunities.
insert into public.applications (slug, name, description, category, is_available)
values ('crm', 'ORBIT CRM', 'Manage leads, customer relationships and sales opportunities.', 'Sales', true)
on conflict (slug) do update set name = excluded.name, description = excluded.description,
  category = excluded.category, is_available = excluded.is_available;

insert into public.organisation_applications(organisation_id, application_id, activated_by)
select o.id, a.id, o.created_by from public.organisations o cross join public.applications a
where a.slug = 'crm' and a.is_available on conflict (organisation_id, application_id) do nothing;

create table public.crm_pipelines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (organisation_id, name)
);
create unique index crm_one_default_pipeline_per_org on public.crm_pipelines(organisation_id) where is_default;

create table public.crm_pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  pipeline_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  position integer not null check (position >= 0),
  probability integer not null check (probability between 0 and 100),
  is_won boolean not null default false,
  is_lost boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (organisation_id, pipeline_id, id),
  unique (pipeline_id, position),
  foreign key (organisation_id, pipeline_id) references public.crm_pipelines(organisation_id, id) on delete cascade,
  check (not (is_won and is_lost))
);

create table public.crm_accounts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 180),
  legal_name text,
  website text,
  industry text,
  company_size text,
  annual_revenue numeric(14,2) check (annual_revenue is null or annual_revenue >= 0),
  tax_identifier text,
  account_type text not null default 'prospect' check (account_type in ('prospect','customer','partner','other')),
  status text not null default 'active' check (status in ('active','inactive')),
  country text,
  state text,
  city text,
  address text,
  tags text[] not null default '{}',
  custom_fields jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_fields) = 'object'),
  notes text not null default '' check (char_length(notes) <= 10000),
  owner_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, owner_id) references public.organisation_memberships(organisation_id, user_id) on delete set null (owner_id)
);

create table public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  account_id uuid,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 100),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 100),
  job_title text,
  department text,
  email text check (email is null or (char_length(email) between 3 and 254 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  phone text check (phone is null or char_length(phone)<=32),
  alternate_phone text check (alternate_phone is null or char_length(alternate_phone)<=32),
  communication_preference text not null default 'any' check (communication_preference in ('any','email','phone','none')),
  opted_out boolean not null default false,
  country text,
  state text,
  city text,
  address text,
  tags text[] not null default '{}',
  custom_fields jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_fields) = 'object'),
  notes text not null default '' check (char_length(notes) <= 10000),
  owner_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, account_id) references public.crm_accounts(organisation_id, id) on delete set null (account_id),
  foreign key (organisation_id, owner_id) references public.organisation_memberships(organisation_id, user_id) on delete set null (owner_id)
);

create table public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 100),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 100),
  company text,
  job_title text,
  email text check (email is null or (char_length(email) between 3 and 254 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  phone text check (phone is null or char_length(phone)<=32),
  alternate_phone text check (alternate_phone is null or char_length(alternate_phone)<=32),
  website text,
  industry text,
  company_size text,
  country text,
  state text,
  city text,
  address text,
  source text not null default 'Other' check (char_length(source) between 1 and 100),
  campaign text,
  status text not null default 'new' check (status in ('new','contacted','qualified','converted','disqualified')),
  rating text not null default 'medium' check (rating in ('low','medium','high')),
  score integer not null default 0 check (score between 0 and 100),
  estimated_value numeric(14,2) check (estimated_value is null or estimated_value >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  expected_conversion_date date,
  tags text[] not null default '{}',
  custom_fields jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_fields) = 'object'),
  notes text not null default '' check (char_length(notes) <= 10000),
  owner_id uuid,
  converted_contact_id uuid,
  converted_account_id uuid,
  converted_opportunity_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, owner_id) references public.organisation_memberships(organisation_id, user_id) on delete set null (owner_id),
  foreign key (organisation_id, converted_contact_id) references public.crm_contacts(organisation_id, id) on delete set null (converted_contact_id),
  foreign key (organisation_id, converted_account_id) references public.crm_accounts(organisation_id, id) on delete set null (converted_account_id)
);
create index crm_leads_org_created_idx on public.crm_leads(organisation_id, created_at desc);
create index crm_leads_org_status_idx on public.crm_leads(organisation_id, status, created_at desc);
create index crm_leads_search_idx on public.crm_leads using gin (to_tsvector('simple', coalesce(first_name,'') || ' ' || coalesce(last_name,'') || ' ' || coalesce(company,'') || ' ' || coalesce(email,'')));

create table public.crm_opportunities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  pipeline_id uuid not null,
  stage_id uuid not null,
  account_id uuid,
  contact_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 10000),
  amount numeric(14,2) not null default 0 check (amount >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  expected_close_date date,
  owner_id uuid,
  source text,
  competitor text,
  next_action text,
  loss_reason text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, pipeline_id) references public.crm_pipelines(organisation_id, id) on delete restrict,
  foreign key (organisation_id, pipeline_id, stage_id) references public.crm_pipeline_stages(organisation_id, pipeline_id, id) on delete restrict,
  foreign key (organisation_id, account_id) references public.crm_accounts(organisation_id, id) on delete set null (account_id),
  foreign key (organisation_id, contact_id) references public.crm_contacts(organisation_id, id) on delete set null (contact_id),
  foreign key (organisation_id, owner_id) references public.organisation_memberships(organisation_id, user_id) on delete set null (owner_id)
);
create index crm_opportunities_pipeline_idx on public.crm_opportunities(organisation_id, pipeline_id, stage_id, expected_close_date);

create or replace function private.crm_validate_opportunity_links()
returns trigger language plpgsql security definer set search_path = '' as $$
declare linked_account_id uuid; related_owner uuid; related_creator uuid;
begin
  if new.account_id is not null then
    select a.owner_id,a.created_by into related_owner,related_creator from public.crm_accounts a
      where a.organisation_id=new.organisation_id and a.id=new.account_id;
    if not found or not (private.has_crm_permission(new.organisation_id,'accounts.view_all') or
      (private.has_crm_permission(new.organisation_id,'accounts.view_own') and (related_owner=auth.uid() or related_creator=auth.uid()))) then
      raise exception 'Account is not accessible to the current CRM user' using errcode='42501';
    end if;
  end if;
  if new.contact_id is not null then
    select c.account_id,c.owner_id,c.created_by into linked_account_id,related_owner,related_creator from public.crm_contacts c
      where c.organisation_id=new.organisation_id and c.id=new.contact_id;
    if not found or not (private.has_crm_permission(new.organisation_id,'contacts.view_all') or
      (private.has_crm_permission(new.organisation_id,'contacts.view_own') and (related_owner=auth.uid() or related_creator=auth.uid()))) then
      raise exception 'Contact is not accessible to the current CRM user' using errcode='42501';
    end if;
    if linked_account_id is not null and new.account_id is distinct from linked_account_id then
      raise exception 'The opportunity account must match the contact account' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_opportunity_links() from public,anon,authenticated;
create trigger crm_opportunities_validate_links before insert or update of account_id,contact_id on public.crm_opportunities
  for each row execute function private.crm_validate_opportunity_links();

alter table public.crm_leads add constraint crm_leads_converted_opportunity_fk
  foreign key (organisation_id, converted_opportunity_id) references public.crm_opportunities(organisation_id, id) on delete set null (converted_opportunity_id);

create table public.crm_opportunity_stage_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  opportunity_id uuid not null,
  from_stage_id uuid,
  to_stage_id uuid not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (organisation_id, opportunity_id) references public.crm_opportunities(organisation_id, id) on delete cascade,
  foreign key (organisation_id, from_stage_id) references public.crm_pipeline_stages(organisation_id, id) on delete restrict,
  foreign key (organisation_id, to_stage_id) references public.crm_pipeline_stages(organisation_id, id) on delete restrict
);

create table public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  activity_type text not null check (activity_type in ('call','meeting','email','follow_up','task','note','reminder','site_visit','other')),
  subject text not null check (char_length(btrim(subject)) between 1 and 180),
  body text not null default '' check (char_length(body) <= 10000),
  starts_at timestamptz,
  due_at timestamptz,
  completed_at timestamptz,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  lead_id uuid,
  contact_id uuid,
  account_id uuid,
  opportunity_id uuid,
  assigned_to uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, lead_id) references public.crm_leads(organisation_id, id) on delete cascade,
  foreign key (organisation_id, contact_id) references public.crm_contacts(organisation_id, id) on delete cascade,
  foreign key (organisation_id, account_id) references public.crm_accounts(organisation_id, id) on delete cascade,
  foreign key (organisation_id, opportunity_id) references public.crm_opportunities(organisation_id, id) on delete cascade,
  foreign key (organisation_id, assigned_to) references public.organisation_memberships(organisation_id, user_id) on delete set null (assigned_to),
  check (lead_id is not null or contact_id is not null or account_id is not null or opportunity_id is not null or activity_type = 'other')
);
create index crm_activities_due_idx on public.crm_activities(organisation_id, assigned_to, due_at) where completed_at is null;

-- Create baseline pipeline and seven commonly used stages for existing and new workspaces.
insert into public.crm_pipelines(organisation_id, name, is_default)
select id, 'Sales pipeline', true from public.organisations on conflict (organisation_id, name) do nothing;
insert into public.crm_pipeline_stages(organisation_id, pipeline_id, name, position, probability, is_won, is_lost)
select p.organisation_id, p.id, s.name, s.position, s.probability, s.is_won, s.is_lost
from public.crm_pipelines p cross join (values
 ('New',0,10,false,false), ('Qualification',1,20,false,false), ('Needs Analysis',2,35,false,false),
 ('Proposal',3,55,false,false), ('Negotiation',4,75,false,false), ('Won',5,100,true,false), ('Lost',6,0,false,true)
) as s(name,position,probability,is_won,is_lost)
on conflict (pipeline_id, position) do nothing;

-- CRM roles are tenant-scoped and cannot be changed by the user receiving the role.
create table public.crm_membership_roles (
  organisation_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('crm_admin','sales_manager','sales_representative','marketing_manager','support_agent','read_only')),
  created_at timestamptz not null default now(),
  primary key (organisation_id,user_id),
  foreign key (organisation_id,user_id) references public.organisation_memberships(organisation_id,user_id) on delete cascade
);
alter table public.crm_membership_roles enable row level security;
revoke all on public.crm_membership_roles from anon,authenticated;
grant select,insert,update,delete on public.crm_membership_roles to authenticated;
create policy "Members view CRM roles in their organisation" on public.crm_membership_roles for select to authenticated
  using (user_id=(select auth.uid()) or private.is_organisation_admin(organisation_id));
create policy "Organisation admins manage CRM roles" on public.crm_membership_roles for all to authenticated
  using (private.is_organisation_admin(organisation_id)) with check (private.is_organisation_admin(organisation_id));

create or replace function private.has_crm_permission(target_organisation_id uuid, requested_permission text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare assigned_role text;
begin
  if not private.is_organisation_member(target_organisation_id) then return false; end if;
  if private.is_organisation_admin(target_organisation_id) then return true; end if;
  select r.role into assigned_role from public.crm_membership_roles r
    where r.organisation_id=target_organisation_id and r.user_id=auth.uid();
  assigned_role := coalesce(assigned_role,'sales_representative');
  return case assigned_role
    when 'crm_admin' then true
    when 'sales_manager' then requested_permission = any(array[
      'leads.view_all','leads.create','leads.edit_all','leads.delete','leads.assign','leads.convert',
      'accounts.view_all','accounts.create','accounts.edit_all','accounts.delete',
      'contacts.view_all','contacts.create','contacts.edit_all','contacts.delete',
      'opportunities.view_all','opportunities.create','opportunities.edit_all','opportunities.delete','pipelines.view','pipelines.manage',
      'activities.view_all','activities.create','activities.edit_all','activities.delete','reports.view_all','records.export'
    ])
    when 'sales_representative' then requested_permission = any(array[
      'leads.view_own','leads.create','leads.edit_own','leads.convert',
      'accounts.view_own','accounts.create','accounts.edit_own',
      'contacts.view_own','contacts.create','contacts.edit_own',
      'opportunities.view_own','opportunities.create','opportunities.edit_own','pipelines.view',
      'activities.view_own','activities.create','activities.edit_own','reports.view_self','records.export'
    ])
    when 'marketing_manager' then requested_permission = any(array[
      'leads.view_all','leads.create','leads.edit_all','leads.assign','contacts.view_all','contacts.create','contacts.edit_all',
      'accounts.view_all','campaigns.view_all','campaigns.manage','reports.marketing','records.export','pipelines.view'
    ])
    when 'support_agent' then requested_permission = any(array[
      'contacts.view_all','accounts.view_all','tickets.view_all','tickets.create','tickets.edit_all','activities.view_all','activities.create','pipelines.view'
    ])
    when 'read_only' then requested_permission = any(array[
      'leads.view_all','contacts.view_all','accounts.view_all','opportunities.view_all','activities.view_all','reports.view_all','pipelines.view'
    ])
    else false
  end;
end $$;
revoke all on function private.has_crm_permission(uuid,text) from public,anon;
grant execute on function private.has_crm_permission(uuid,text) to authenticated;
drop policy "Organisation admins manage CRM roles" on public.crm_membership_roles;
create policy "CRM administrators manage CRM roles" on public.crm_membership_roles for all to authenticated
  using (private.has_crm_permission(organisation_id,'users.manage'))
  with check (private.has_crm_permission(organisation_id,'users.manage'));

create or replace function private.assign_default_crm_role()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.crm_membership_roles(organisation_id,user_id,role)
  values (new.organisation_id,new.user_id,case when new.role in ('owner','admin') then 'crm_admin' else 'sales_representative' end)
  on conflict (organisation_id,user_id) do nothing;
  return new;
end $$;
revoke all on function private.assign_default_crm_role() from public,anon,authenticated;
create trigger organisation_memberships_default_crm_role after insert on public.organisation_memberships
  for each row execute function private.assign_default_crm_role();
insert into public.crm_membership_roles(organisation_id,user_id,role)
select organisation_id,user_id,case when role in ('owner','admin') then 'crm_admin' else 'sales_representative' end
from public.organisation_memberships on conflict (organisation_id,user_id) do nothing;

-- Every CRM route is filtered by tenant role and record ownership in PostgreSQL.
do $$ declare t text; begin
  foreach t in array array['crm_pipelines','crm_pipeline_stages','crm_accounts','crm_contacts','crm_leads','crm_opportunities','crm_opportunity_stage_history','crm_activities'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- Pipeline writes go through validated transactional RPCs rather than arbitrary table edits.
revoke insert,update,delete on public.crm_pipelines,public.crm_pipeline_stages from authenticated;
grant select on public.crm_pipelines,public.crm_pipeline_stages to authenticated;

create policy "CRM roles view pipelines" on public.crm_pipelines for select to authenticated
  using (private.has_crm_permission(organisation_id,'pipelines.view'));
create policy "CRM roles manage pipelines" on public.crm_pipelines for all to authenticated
  using (private.has_crm_permission(organisation_id,'pipelines.manage')) with check (private.has_crm_permission(organisation_id,'pipelines.manage'));
create policy "CRM roles view stages" on public.crm_pipeline_stages for select to authenticated
  using (private.has_crm_permission(organisation_id,'pipelines.view'));
create policy "CRM roles manage stages" on public.crm_pipeline_stages for all to authenticated
  using (private.has_crm_permission(organisation_id,'pipelines.manage')) with check (private.has_crm_permission(organisation_id,'pipelines.manage'));

create policy "CRM roles view accounts" on public.crm_accounts for select to authenticated
  using (private.has_crm_permission(organisation_id,'accounts.view_all') or
    (private.has_crm_permission(organisation_id,'accounts.view_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))));
create policy "CRM roles view contacts" on public.crm_contacts for select to authenticated
  using (private.has_crm_permission(organisation_id,'contacts.view_all') or
    (private.has_crm_permission(organisation_id,'contacts.view_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))));
create policy "CRM roles view leads" on public.crm_leads for select to authenticated
  using (private.has_crm_permission(organisation_id,'leads.view_all') or
    (private.has_crm_permission(organisation_id,'leads.view_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))));
create policy "CRM roles view opportunities" on public.crm_opportunities for select to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.view_all') or
    (private.has_crm_permission(organisation_id,'opportunities.view_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))));
create policy "CRM roles view activities" on public.crm_activities for select to authenticated
  using (private.has_crm_permission(organisation_id,'activities.view_all') or
    (private.has_crm_permission(organisation_id,'activities.view_own') and (assigned_to=(select auth.uid()) or created_by=(select auth.uid()))));
create policy "CRM roles view deal history" on public.crm_opportunity_stage_history for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_stage_history.organisation_id and o.id=crm_opportunity_stage_history.opportunity_id
    and (private.has_crm_permission(o.organisation_id,'opportunities.view_all') or
      (private.has_crm_permission(o.organisation_id,'opportunities.view_own') and (o.owner_id=(select auth.uid()) or o.created_by=(select auth.uid()))))));

create policy "Members create CRM accounts" on public.crm_accounts for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'accounts.create') and created_by = (select auth.uid())
    and (owner_id is null or owner_id = (select auth.uid()) or private.has_crm_permission(organisation_id,'leads.assign')));
create policy "Owners and admins update CRM accounts" on public.crm_accounts for update to authenticated
  using (private.has_crm_permission(organisation_id,'accounts.edit_all') or (private.has_crm_permission(organisation_id,'accounts.edit_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))))
  with check (private.has_crm_permission(organisation_id,'accounts.edit_all') or (private.has_crm_permission(organisation_id,'accounts.edit_own') and owner_id=(select auth.uid())));
create policy "CRM roles delete accounts" on public.crm_accounts for delete to authenticated using (private.has_crm_permission(organisation_id,'accounts.delete'));

create policy "Members create CRM contacts" on public.crm_contacts for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'contacts.create') and created_by = (select auth.uid()) and (owner_id is null or owner_id=(select auth.uid()) or private.has_crm_permission(organisation_id,'leads.assign'))
    and (crm_contacts.account_id is null or private.has_crm_permission(crm_contacts.organisation_id,'accounts.view_all') or exists(select 1 from public.crm_accounts a where a.organisation_id=crm_contacts.organisation_id and a.id=crm_contacts.account_id)));
create policy "Owners and admins update CRM contacts" on public.crm_contacts for update to authenticated
  using (private.has_crm_permission(organisation_id,'contacts.edit_all') or (private.has_crm_permission(organisation_id,'contacts.edit_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))))
  with check ((private.has_crm_permission(organisation_id,'contacts.edit_all') or (private.has_crm_permission(organisation_id,'contacts.edit_own') and owner_id=(select auth.uid())))
    and (crm_contacts.account_id is null or private.has_crm_permission(crm_contacts.organisation_id,'accounts.view_all') or exists(select 1 from public.crm_accounts a where a.organisation_id=crm_contacts.organisation_id and a.id=crm_contacts.account_id)));
create policy "CRM roles delete contacts" on public.crm_contacts for delete to authenticated using (private.has_crm_permission(organisation_id,'contacts.delete'));

create policy "Members create CRM leads" on public.crm_leads for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'leads.create') and created_by = (select auth.uid())
    and (owner_id is null or owner_id = (select auth.uid()) or private.has_crm_permission(organisation_id,'leads.assign')));
create policy "Owners and admins update CRM leads" on public.crm_leads for update to authenticated
  using (private.has_crm_permission(organisation_id,'leads.edit_all') or (private.has_crm_permission(organisation_id,'leads.edit_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))))
  with check ((private.has_crm_permission(organisation_id,'leads.edit_all') or (private.has_crm_permission(organisation_id,'leads.edit_own') and owner_id=(select auth.uid())))
    and (status <> 'converted' or (converted_contact_id is not null and converted_opportunity_id is not null)));
create policy "CRM roles delete leads" on public.crm_leads for delete to authenticated using (private.has_crm_permission(organisation_id,'leads.delete'));

create policy "Members create CRM opportunities" on public.crm_opportunities for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'opportunities.create') and created_by = (select auth.uid()) and (owner_id is null or owner_id=(select auth.uid()) or private.has_crm_permission(organisation_id,'leads.assign'))
    and (crm_opportunities.account_id is null or private.has_crm_permission(crm_opportunities.organisation_id,'accounts.view_all') or exists(select 1 from public.crm_accounts a where a.organisation_id=crm_opportunities.organisation_id and a.id=crm_opportunities.account_id))
    and (crm_opportunities.contact_id is null or private.has_crm_permission(crm_opportunities.organisation_id,'contacts.view_all') or exists(select 1 from public.crm_contacts c where c.organisation_id=crm_opportunities.organisation_id and c.id=crm_opportunities.contact_id)));
create policy "Owners and admins update CRM opportunities" on public.crm_opportunities for update to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.edit_all') or (private.has_crm_permission(organisation_id,'opportunities.edit_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))))
  with check ((private.has_crm_permission(organisation_id,'opportunities.edit_all') or (private.has_crm_permission(organisation_id,'opportunities.edit_own') and owner_id=(select auth.uid())))
    and (crm_opportunities.account_id is null or private.has_crm_permission(crm_opportunities.organisation_id,'accounts.view_all') or exists(select 1 from public.crm_accounts a where a.organisation_id=crm_opportunities.organisation_id and a.id=crm_opportunities.account_id))
    and (crm_opportunities.contact_id is null or private.has_crm_permission(crm_opportunities.organisation_id,'contacts.view_all') or exists(select 1 from public.crm_contacts c where c.organisation_id=crm_opportunities.organisation_id and c.id=crm_opportunities.contact_id)));
create policy "CRM roles delete opportunities" on public.crm_opportunities for delete to authenticated using (private.has_crm_permission(organisation_id,'opportunities.delete'));

create policy "Members create CRM activities" on public.crm_activities for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'activities.create') and created_by = (select auth.uid()) and (assigned_to is null or assigned_to=(select auth.uid()) or private.has_crm_permission(organisation_id,'leads.assign')));
create policy "Owners and admins update CRM activities" on public.crm_activities for update to authenticated
  using (private.has_crm_permission(organisation_id,'activities.edit_all') or (private.has_crm_permission(organisation_id,'activities.edit_own') and (assigned_to=(select auth.uid()) or created_by=(select auth.uid()))))
  with check (private.has_crm_permission(organisation_id,'activities.edit_all') or (private.has_crm_permission(organisation_id,'activities.edit_own') and (assigned_to=(select auth.uid()) or created_by=(select auth.uid()))));
create policy "CRM roles delete activities" on public.crm_activities for delete to authenticated using (private.has_crm_permission(organisation_id,'activities.delete'));

create or replace function private.crm_touch_and_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare rid uuid; org uuid; actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  if tg_op = 'DELETE' then rid := old.id; org := old.organisation_id; else rid := new.id; org := new.organisation_id; end if;
  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values (org, actor, 'crm.' || lower(tg_table_name) || '.' || lower(tg_op), tg_table_name, rid);
  if tg_op = 'DELETE' then return old; end if; return new;
end $$;
revoke all on function private.crm_touch_and_audit() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['crm_accounts','crm_contacts','crm_leads','crm_opportunities','crm_activities'] loop
    execute format('create trigger %I_touch_audit before insert or update or delete on public.%I for each row execute function private.crm_touch_and_audit()', t, t);
  end loop;
end $$;

create or replace function private.crm_record_stage_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or old.stage_id is distinct from new.stage_id then
    insert into public.crm_opportunity_stage_history(organisation_id, opportunity_id, from_stage_id, to_stage_id, changed_by)
    values (new.organisation_id, new.id, case when tg_op='INSERT' then null else old.stage_id end, new.stage_id, auth.uid());
  end if;
  return new;
end $$;
revoke all on function private.crm_record_stage_change() from public, anon, authenticated;
create trigger crm_opportunity_stage_history_record after insert or update of stage_id on public.crm_opportunities
  for each row execute function private.crm_record_stage_change();

create or replace function public.crm_convert_lead(
  target_lead_id uuid, account_name text, opportunity_title text, opportunity_amount numeric,
  opportunity_currency text default 'INR', opportunity_close_date date default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.crm_leads; pipeline uuid; stage uuid; account uuid; contact uuid; opportunity uuid;
begin
  select * into l from public.crm_leads where id = target_lead_id
    and private.is_organisation_member(organisation_id) for update;
  if not found then raise exception 'Lead not found in an accessible organisation' using errcode = '42501'; end if;
  if not private.has_crm_permission(l.organisation_id,'leads.convert') then
    raise exception 'CRM permission to convert leads required' using errcode = '42501';
  end if;
  if l.status = 'converted' or l.converted_contact_id is not null then raise exception 'Lead was already converted' using errcode = '23505'; end if;
  if l.status = 'disqualified' then raise exception 'Disqualified leads cannot be converted' using errcode = '22023'; end if;
  if not (private.has_crm_permission(l.organisation_id,'leads.edit_all') or
    (private.has_crm_permission(l.organisation_id,'leads.edit_own') and (l.owner_id=auth.uid() or l.created_by=auth.uid()))) then
    raise exception 'Lead owner or organisation administrator required' using errcode = '42501';
  end if;
  if char_length(btrim(opportunity_title)) not between 2 and 180 or opportunity_amount is null
    or opportunity_amount < 0 or opportunity_amount::text in ('NaN','Infinity','-Infinity')
    or opportunity_currency !~ '^[A-Z]{3}$' then raise exception 'Invalid opportunity details' using errcode = '22023'; end if;
  select id into pipeline from public.crm_pipelines where organisation_id = l.organisation_id and is_default;
  select id into stage from public.crm_pipeline_stages where organisation_id = l.organisation_id and pipeline_id = pipeline order by position limit 1;
  if pipeline is null or stage is null then raise exception 'No sales pipeline is configured' using errcode = '55000'; end if;

  if nullif(btrim(account_name), '') is not null then
    insert into public.crm_accounts(organisation_id,name,website,industry,company_size,country,state,city,address,owner_id,created_by)
    values (l.organisation_id,btrim(account_name),l.website,l.industry,l.company_size,l.country,l.state,l.city,l.address,coalesce(l.owner_id,auth.uid()),auth.uid())
    returning id into account;
  end if;
  insert into public.crm_contacts(organisation_id,account_id,first_name,last_name,job_title,email,phone,alternate_phone,country,state,city,address,tags,custom_fields,notes,owner_id,created_by)
  values (l.organisation_id,account,l.first_name,l.last_name,l.job_title,l.email,l.phone,l.alternate_phone,l.country,l.state,l.city,l.address,l.tags,l.custom_fields,l.notes,coalesce(l.owner_id,auth.uid()),auth.uid())
  returning id into contact;
  insert into public.crm_opportunities(organisation_id,pipeline_id,stage_id,account_id,contact_id,title,amount,currency,expected_close_date,owner_id,source,created_by)
  values (l.organisation_id,pipeline,stage,account,contact,btrim(opportunity_title),opportunity_amount,opportunity_currency,opportunity_close_date,coalesce(l.owner_id,auth.uid()),l.source,auth.uid())
  returning id into opportunity;
  update public.crm_leads set status='converted',converted_contact_id=contact,converted_account_id=account,converted_opportunity_id=opportunity,updated_at=now()
  where id=l.id;
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id,details)
  values (l.organisation_id,auth.uid(),'crm.lead.converted','crm_lead',l.id,jsonb_build_object('contact_id',contact,'account_id',account,'opportunity_id',opportunity));
  return jsonb_build_object('contact_id',contact,'account_id',account,'opportunity_id',opportunity);
end $$;
revoke all on function public.crm_convert_lead(uuid,text,text,numeric,text,date) from public, anon;
grant execute on function public.crm_convert_lead(uuid,text,text,numeric,text,date) to authenticated;

create or replace function public.create_organisation(organisation_name text, organisation_slug text)
returns public.organisations language plpgsql security definer set search_path = '' as $$
declare current_user_id uuid := auth.uid(); created_organisation public.organisations; normalized_slug text := lower(btrim(organisation_slug)); app_id uuid;
begin
  if current_user_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if char_length(btrim(organisation_name)) not between 2 and 120 then raise exception 'Organisation name must be between 2 and 120 characters' using errcode = '22023'; end if;
  if char_length(normalized_slug) not between 2 and 60 or normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then raise exception 'Invalid organisation URL name' using errcode = '22023'; end if;
  insert into public.organisations(name,slug,created_by) values (btrim(organisation_name),normalized_slug,current_user_id) returning * into created_organisation;
  insert into public.organisation_memberships(organisation_id,user_id,role) values (created_organisation.id,current_user_id,'owner');
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id)
    values (created_organisation.id,current_user_id,'organisation.created','organisation',created_organisation.id);
  for app_id in select id from public.applications where slug in ('travel','crm') and is_available loop
    insert into public.organisation_applications(organisation_id,application_id,activated_by) values (created_organisation.id,app_id,current_user_id);
    insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id)
      values (created_organisation.id,current_user_id,'application.activated','application',app_id);
  end loop;
  insert into public.crm_pipelines(organisation_id,name,is_default) values (created_organisation.id,'Sales pipeline',true) returning id into app_id;
  insert into public.crm_pipeline_stages(organisation_id,pipeline_id,name,position,probability,is_won,is_lost)
  values (created_organisation.id,app_id,'New',0,10,false,false),(created_organisation.id,app_id,'Qualification',1,20,false,false),
  (created_organisation.id,app_id,'Needs Analysis',2,35,false,false),(created_organisation.id,app_id,'Proposal',3,55,false,false),
  (created_organisation.id,app_id,'Negotiation',4,75,false,false),(created_organisation.id,app_id,'Won',5,100,true,false),(created_organisation.id,app_id,'Lost',6,0,false,true);
  return created_organisation;
end $$;
revoke all on function public.create_organisation(text,text) from public, anon;
grant execute on function public.create_organisation(text,text) to authenticated;

create or replace function public.create_crm_pipeline(target_organisation_id uuid, pipeline_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_pipeline_id uuid; default_pipeline_id uuid;
begin
  if auth.uid() is null or not private.has_crm_permission(target_organisation_id,'pipelines.manage') then
    raise exception 'Pipeline management permission required' using errcode='42501';
  end if;
  if char_length(btrim(pipeline_name)) not between 2 and 80 then
    raise exception 'Pipeline name must be 2-80 characters' using errcode='22023';
  end if;
  select id into default_pipeline_id from public.crm_pipelines where organisation_id=target_organisation_id and is_default;
  if default_pipeline_id is null then raise exception 'Default pipeline is not configured' using errcode='55000'; end if;
  insert into public.crm_pipelines(organisation_id,name,is_default) values(target_organisation_id,btrim(pipeline_name),false) returning id into new_pipeline_id;
  insert into public.crm_pipeline_stages(organisation_id,pipeline_id,name,position,probability,is_won,is_lost)
  select target_organisation_id,new_pipeline_id,name,position,probability,is_won,is_lost
  from public.crm_pipeline_stages where organisation_id=target_organisation_id and pipeline_id=default_pipeline_id order by position;
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id,details)
  values(target_organisation_id,auth.uid(),'crm.pipeline.created','crm_pipeline',new_pipeline_id,jsonb_build_object('name',btrim(pipeline_name)));
  return new_pipeline_id;
end $$;
revoke all on function public.create_crm_pipeline(uuid,text) from public,anon;
grant execute on function public.create_crm_pipeline(uuid,text) to authenticated;

create or replace function public.save_crm_pipeline_stages(
  target_organisation_id uuid, target_pipeline_id uuid, stage_config jsonb, pipeline_name text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item jsonb; item_id uuid; item_name text; item_position integer:=0; offset_position integer;
  probability_value integer; won_value boolean; lost_value boolean;
  existing_count integer; new_ids uuid[]:='{}'; final_stages jsonb:='[]'::jsonb;
begin
  if auth.uid() is null or not private.has_crm_permission(target_organisation_id,'pipelines.manage') then
    raise exception 'Pipeline management permission required' using errcode='42501';
  end if;
  if not exists(select 1 from public.crm_pipelines where id=target_pipeline_id and organisation_id=target_organisation_id) then
    raise exception 'Pipeline not found' using errcode='42501';
  end if;
  if pipeline_name is not null then
    if char_length(btrim(pipeline_name)) not between 2 and 80 then raise exception 'Pipeline name must be 2-80 characters' using errcode='22023'; end if;
    update public.crm_pipelines set name=btrim(pipeline_name) where id=target_pipeline_id and organisation_id=target_organisation_id;
  end if;
  if stage_config is null or jsonb_typeof(stage_config) is distinct from 'array' or jsonb_array_length(stage_config) not between 2 and 12 then
    raise exception 'A pipeline must have 2-12 stages' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(stage_config) as cfg(value)
    where jsonb_typeof(cfg.value) is distinct from 'object'
      or jsonb_typeof(cfg.value->'name') is distinct from 'string'
      or char_length(btrim(cfg.value->>'name')) not between 2 and 80
      or jsonb_typeof(cfg.value->'probability') is distinct from 'number'
      or (cfg.value->>'probability')::numeric not between 0 and 100
      or (cfg.value->>'probability')::numeric<>trunc((cfg.value->>'probability')::numeric)
      or (cfg.value ? 'id' and jsonb_typeof(cfg.value->'id') is distinct from 'string')
      or (cfg.value ? 'is_won' and jsonb_typeof(cfg.value->'is_won') is distinct from 'boolean')
      or (cfg.value ? 'is_lost' and jsonb_typeof(cfg.value->'is_lost') is distinct from 'boolean')) then
    raise exception 'Every stage needs a name and probability from 0 to 100' using errcode='22023';
  end if;
  if (select count(*) from jsonb_array_elements(stage_config) cfg(value) where coalesce((cfg.value->>'is_won')::boolean,false))<>1
     or (select count(*) from jsonb_array_elements(stage_config) cfg(value) where coalesce((cfg.value->>'is_lost')::boolean,false))<>1
     or exists(select 1 from jsonb_array_elements(stage_config) cfg(value) where coalesce((cfg.value->>'is_won')::boolean,false) and coalesce((cfg.value->>'is_lost')::boolean,false)) then
    raise exception 'A pipeline must have exactly one won stage and one lost stage' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(stage_config) cfg(value) where cfg.value ? 'id'
    and not exists(select 1 from public.crm_pipeline_stages s where s.organisation_id=target_organisation_id and s.pipeline_id=target_pipeline_id and s.id=(cfg.value->>'id')::uuid)) then
    raise exception 'A stage id does not belong to this pipeline' using errcode='42501';
  end if;
  if exists(select 1 from (select lower(btrim(value->>'name')) stage_name,count(*) n from jsonb_array_elements(stage_config) cfg(value) group by lower(btrim(value->>'name'))) names where n>1) then
    raise exception 'Stage names must be unique within a pipeline' using errcode='22023';
  end if;
  if exists(select 1 from (select value->>'id' stage_id,count(*) n from jsonb_array_elements(stage_config) cfg(value) where value ? 'id' group by value->>'id') ids where n>1) then
    raise exception 'A stage can only appear once in the pipeline' using errcode='22023';
  end if;
  if exists(select 1 from public.crm_pipeline_stages s where s.organisation_id=target_organisation_id and s.pipeline_id=target_pipeline_id
    and not exists(select 1 from jsonb_array_elements(stage_config) cfg(value) where cfg.value ? 'id' and (cfg.value->>'id')::uuid=s.id)
    and (exists(select 1 from public.crm_opportunities o where o.organisation_id=s.organisation_id and o.stage_id=s.id)
      or exists(select 1 from public.crm_opportunity_stage_history h where h.organisation_id=s.organisation_id and (h.from_stage_id=s.id or h.to_stage_id=s.id)))) then
    raise exception 'A stage with opportunity history cannot be removed' using errcode='23503';
  end if;
  select count(*),coalesce(max(position),0)+count(*)+1 into existing_count,offset_position from public.crm_pipeline_stages
    where organisation_id=target_organisation_id and pipeline_id=target_pipeline_id;
  update public.crm_pipeline_stages set position=position+offset_position
    where organisation_id=target_organisation_id and pipeline_id=target_pipeline_id;
  for item in select value from jsonb_array_elements(stage_config) loop
    item_name:=btrim(item->>'name'); probability_value:=(item->>'probability')::integer;
    won_value:=coalesce((item->>'is_won')::boolean,false); lost_value:=coalesce((item->>'is_lost')::boolean,false);
    if item ? 'id' then
      item_id:=(item->>'id')::uuid;
      update public.crm_pipeline_stages set name='__editing__'||item_id::text where id=item_id and organisation_id=target_organisation_id;
      update public.crm_pipeline_stages set name=item_name,position=item_position,probability=probability_value,is_won=won_value,is_lost=lost_value
        where id=item_id and organisation_id=target_organisation_id;
    else
      insert into public.crm_pipeline_stages(organisation_id,pipeline_id,name,position,probability,is_won,is_lost)
      values(target_organisation_id,target_pipeline_id,item_name,item_position,probability_value,won_value,lost_value) returning id into item_id;
    end if;
    new_ids:=array_append(new_ids,item_id);
    final_stages:=final_stages||jsonb_build_array(jsonb_build_object('id',item_id,'name',item_name,'position',item_position,'probability',probability_value,'is_won',won_value,'is_lost',lost_value));
    item_position:=item_position+1;
  end loop;
  delete from public.crm_pipeline_stages where organisation_id=target_organisation_id and pipeline_id=target_pipeline_id and not (id=any(new_ids));
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id,details)
  values(target_organisation_id,auth.uid(),'crm.pipeline.stages_updated','crm_pipeline',target_pipeline_id,jsonb_build_object('stage_count',item_position));
  return final_stages;
end $$;
revoke all on function public.save_crm_pipeline_stages(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.save_crm_pipeline_stages(uuid,uuid,jsonb,text) to authenticated;

-- One permission-checked aggregate powers the CRM overview without downloading whole tables.
create or replace function public.crm_dashboard_summary(
  target_organisation_id uuid, range_start date, range_end date
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; start_at timestamptz; end_at timestamptz; today_start timestamptz; scope_all boolean;
begin
  if auth.uid() is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  scope_all := private.has_crm_permission(target_organisation_id,'reports.view_all');
  if range_start is null or range_end is null or range_end < range_start or range_end - range_start > 366 then
    raise exception 'Choose a date range of at most 367 days' using errcode = '22023';
  end if;
  start_at := range_start::timestamptz;
  end_at := (range_end + 1)::timestamptz;
  today_start := date_trunc('day', now());
  select jsonb_build_object(
    'leads', jsonb_build_object(
      'total', (select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid())),
      'new', (select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.status='new' and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid())),
      'qualified', (select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.status='qualified' and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid())),
      'converted', (select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.status='converted' and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid())),
      'conversion_rate', coalesce((select round(100.0*count(*) filter(where status='converted')/nullif(count(*),0),1) from public.crm_leads l where l.organisation_id=target_organisation_id and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid())),0),
      'sources', coalesce((select jsonb_agg(jsonb_build_object('source',source,'count',n) order by n desc) from (select source,count(*) n from public.crm_leads l where l.organisation_id=target_organisation_id and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid()) group by source) src),'[]'::jsonb)
    ),
    'opportunities', jsonb_build_object(
      'total', (select count(*) from public.crm_opportunities o where o.organisation_id=target_organisation_id and o.created_at>=start_at and o.created_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid())),
      'open', (select count(*) from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and not s.is_won and not s.is_lost and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid())),
      'won', (select count(*) from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and s.is_won and o.updated_at>=start_at and o.updated_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid())),
      'lost', (select count(*) from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and s.is_lost and o.updated_at>=start_at and o.updated_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid())),
      'pipeline', coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'amount',amount,'weighted',weighted)) from (select o.currency,sum(o.amount) amount,sum(o.amount*s.probability/100.0) weighted from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and not s.is_won and not s.is_lost and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid()) group by o.currency) p),'[]'::jsonb),
      'won_revenue', coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'amount',amount)) from (select o.currency,sum(o.amount) amount from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and s.is_won and o.updated_at>=start_at and o.updated_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid()) group by o.currency) w),'[]'::jsonb),
      'stages', coalesce((select jsonb_agg(jsonb_build_object('name',name,'pipeline',pipeline,'count',count,'amount',amount,'currency',currency) order by pipeline,position) from (select s.name,p.name pipeline,s.position,o.currency,count(o.id) count,coalesce(sum(o.amount),0) amount from public.crm_pipeline_stages s join public.crm_pipelines p on p.organisation_id=s.organisation_id and p.id=s.pipeline_id left join public.crm_opportunities o on o.organisation_id=s.organisation_id and o.stage_id=s.id and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid()) where s.organisation_id=target_organisation_id group by s.id,s.name,p.name,s.position,o.currency) sd),'[]'::jsonb)
    ),
    'activities', jsonb_build_object(
      'due_today',(select count(*) from public.crm_activities a where a.organisation_id=target_organisation_id and a.completed_at is null and a.due_at>=today_start and a.due_at<today_start+interval '1 day' and (scope_all or a.assigned_to=auth.uid() or a.created_by=auth.uid())),
      'overdue',(select count(*) from public.crm_activities a where a.organisation_id=target_organisation_id and a.completed_at is null and a.due_at<now() and (scope_all or a.assigned_to=auth.uid() or a.created_by=auth.uid())),
      'upcoming_meetings',(select count(*) from public.crm_activities a where a.organisation_id=target_organisation_id and a.activity_type='meeting' and a.completed_at is null and a.starts_at>=now() and a.starts_at<now()+interval '7 days' and (scope_all or a.assigned_to=auth.uid() or a.created_by=auth.uid()))
    )
  ) into result;
  return result;
end $$;
revoke all on function public.crm_dashboard_summary(uuid,date,date) from public,anon;
grant execute on function public.crm_dashboard_summary(uuid,date,date) to authenticated;
