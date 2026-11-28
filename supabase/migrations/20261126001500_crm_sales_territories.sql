-- Sales territories are organisation-owned routing rules. Matching records inherit
-- the territory's team, and the same team membership controls record visibility.
create table public.crm_territories (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  team_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  description text not null default '' check (char_length(description)<=1000),
  priority smallint not null default 100 check (priority between 0 and 1000),
  criteria jsonb not null default '{}'::jsonb check (jsonb_typeof(criteria)='object' and criteria<>'{}'::jsonb),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,name),
  foreign key (organisation_id,team_id) references public.crm_teams(organisation_id,id) on delete cascade
);
create index crm_territories_org_priority_idx on public.crm_territories(organisation_id,is_active,priority desc,created_at);

alter table public.crm_leads add column territory_id uuid;
alter table public.crm_leads add constraint crm_leads_territory_fk
  foreign key (organisation_id,territory_id) references public.crm_territories(organisation_id,id) on delete set null (territory_id);
create index crm_leads_org_territory_idx on public.crm_leads(organisation_id,territory_id) where territory_id is not null;

alter table public.crm_accounts add column assigned_team_id uuid;
alter table public.crm_accounts add column territory_id uuid;
alter table public.crm_accounts add constraint crm_accounts_assigned_team_fk
  foreign key (organisation_id,assigned_team_id) references public.crm_teams(organisation_id,id) on delete set null (assigned_team_id);
alter table public.crm_accounts add constraint crm_accounts_territory_fk
  foreign key (organisation_id,territory_id) references public.crm_territories(organisation_id,id) on delete set null (territory_id);
create index crm_accounts_org_team_idx on public.crm_accounts(organisation_id,assigned_team_id) where assigned_team_id is not null;
create index crm_accounts_org_territory_idx on public.crm_accounts(organisation_id,territory_id) where territory_id is not null;

alter table public.crm_contacts add column assigned_team_id uuid;
alter table public.crm_contacts add column territory_id uuid;
alter table public.crm_contacts add constraint crm_contacts_assigned_team_fk
  foreign key (organisation_id,assigned_team_id) references public.crm_teams(organisation_id,id) on delete set null (assigned_team_id);
alter table public.crm_contacts add constraint crm_contacts_territory_fk
  foreign key (organisation_id,territory_id) references public.crm_territories(organisation_id,id) on delete set null (territory_id);
create index crm_contacts_org_team_idx on public.crm_contacts(organisation_id,assigned_team_id) where assigned_team_id is not null;
create index crm_contacts_org_territory_idx on public.crm_contacts(organisation_id,territory_id) where territory_id is not null;

alter table public.crm_opportunities add column territory_id uuid;
alter table public.crm_opportunities add constraint crm_opportunities_territory_fk
  foreign key (organisation_id,territory_id) references public.crm_territories(organisation_id,id) on delete set null (territory_id);
create index crm_opportunities_org_territory_idx on public.crm_opportunities(organisation_id,territory_id) where territory_id is not null;

alter table public.crm_territories enable row level security;
revoke all on public.crm_territories from anon,authenticated;
grant select,insert,update,delete on public.crm_territories to authenticated;
create policy "CRM members view sales territories" on public.crm_territories for select to authenticated
  using (private.is_organisation_member(organisation_id));
create policy "CRM managers create sales territories" on public.crm_territories for insert to authenticated
  with check (private.can_manage_crm_teams(organisation_id) and created_by=(select auth.uid()));
create policy "CRM managers update sales territories" on public.crm_territories for update to authenticated
  using (private.can_manage_crm_teams(organisation_id)) with check (private.can_manage_crm_teams(organisation_id));
create policy "CRM managers delete sales territories" on public.crm_territories for delete to authenticated
  using (private.can_manage_crm_teams(organisation_id));
create trigger crm_territories_touch_audit before insert or update or delete on public.crm_territories
  for each row execute function private.crm_touch_and_audit();

create or replace function private.crm_validate_territory_criteria()
returns trigger language plpgsql set search_path = '' as $$
declare item record; allowed_keys text[] := array['countries','states','cities','industries','company_sizes'];
begin
  if tg_op='UPDATE' and (new.organisation_id is distinct from old.organisation_id or new.criteria is distinct from old.criteria) then
    if not private.can_manage_crm_teams(new.organisation_id) then
      raise exception 'Only CRM managers may change territory routing criteria' using errcode='42501';
    end if;
  end if;
  if not (new.criteria ?| allowed_keys) then
    raise exception 'A territory needs at least one country, state, city, industry or company size rule' using errcode='22023';
  end if;
  for item in select key,value from jsonb_each(new.criteria) loop
    if not (item.key=any(allowed_keys)) or jsonb_typeof(item.value)<>'array' or jsonb_array_length(item.value)=0 then
      raise exception 'Territory rules must be non-empty arrays for supported criteria' using errcode='22023';
    end if;
    if exists(select 1 from jsonb_array_elements(item.value) as e(value) where jsonb_typeof(e.value)<>'string' or char_length(btrim(e.value#>>'{}')) not between 1 and 100) then
      raise exception 'Territory values must be non-empty text of at most 100 characters' using errcode='22023';
    end if;
    if (select count(*) from jsonb_array_elements(item.value))<>(select count(distinct lower(btrim(e.value#>>'{}'))) from jsonb_array_elements(item.value) as e(value)) then
      raise exception 'Territory criteria values must be unique, ignoring case' using errcode='22023';
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.crm_validate_territory_criteria() from public,anon,authenticated;
create trigger crm_territories_validate_criteria before insert or update on public.crm_territories
  for each row execute function private.crm_validate_territory_criteria();

create or replace function private.crm_territory_for_record(target_organisation_id uuid,record_values jsonb)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare record_type text; account_id uuid; account_row jsonb; values_to_match jsonb; matched uuid;
begin
  if not private.is_organisation_member(target_organisation_id) then return null; end if;
  record_type:=record_values->>'_table';
  if record_type in ('crm_contacts','crm_opportunities') and nullif(record_values->>'account_id','') is not null then
    account_id:=(record_values->>'account_id')::uuid;
    select to_jsonb(a) into account_row from public.crm_accounts a where a.organisation_id=target_organisation_id and a.id=account_id;
    if account_row->>'territory_id' is not null then return (account_row->>'territory_id')::uuid; end if;
    if account_row is not null then values_to_match:=account_row; end if;
  end if;
  values_to_match:=coalesce(values_to_match,record_values);
  select t.id into matched from public.crm_territories t
  where t.organisation_id=target_organisation_id and t.is_active
    and (not (t.criteria ? 'countries') or exists(select 1 from jsonb_array_elements_text(t.criteria->'countries') as m(value) where lower(btrim(m.value))=lower(btrim(coalesce(values_to_match->>'country','')))))
    and (not (t.criteria ? 'states') or exists(select 1 from jsonb_array_elements_text(t.criteria->'states') as m(value) where lower(btrim(m.value))=lower(btrim(coalesce(values_to_match->>'state','')))))
    and (not (t.criteria ? 'cities') or exists(select 1 from jsonb_array_elements_text(t.criteria->'cities') as m(value) where lower(btrim(m.value))=lower(btrim(coalesce(values_to_match->>'city','')))))
    and (not (t.criteria ? 'industries') or exists(select 1 from jsonb_array_elements_text(t.criteria->'industries') as m(value) where lower(btrim(m.value))=lower(btrim(coalesce(values_to_match->>'industry','')))))
    and (not (t.criteria ? 'company_sizes') or exists(select 1 from jsonb_array_elements_text(t.criteria->'company_sizes') as m(value) where lower(btrim(m.value))=lower(btrim(coalesce(values_to_match->>'company_size','')))))
  order by t.priority desc,t.created_at,t.id limit 1;
  return matched;
end $$;
revoke all on function private.crm_territory_for_record(uuid,jsonb) from public,anon;
grant execute on function private.crm_territory_for_record(uuid,jsonb) to authenticated;

create or replace function private.crm_apply_territory_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare org_id uuid; row_data jsonb; old_data jsonb; territory_id uuid; assigned_team_id uuid; force_match boolean;
begin
  org_id:=(to_jsonb(new)->>'organisation_id')::uuid;
  row_data:=to_jsonb(new)||jsonb_build_object('_table',tg_table_name);
  if tg_op='UPDATE' then old_data:=to_jsonb(old); end if;
  force_match:=tg_op='INSERT' or (tg_op='UPDATE' and (
    row_data->>'country' is distinct from old_data->>'country' or row_data->>'state' is distinct from old_data->>'state'
    or row_data->>'city' is distinct from old_data->>'city' or row_data->>'industry' is distinct from old_data->>'industry'
    or row_data->>'company_size' is distinct from old_data->>'company_size'));
  if (tg_op='INSERT' and nullif(row_data->>'territory_id','') is not null)
    or (tg_op='UPDATE' and row_data->>'territory_id' is distinct from old_data->>'territory_id') then
    territory_id:=nullif(row_data->>'territory_id','')::uuid;
  elsif force_match and nullif(row_data->>'account_id','') is null then
    territory_id:=private.crm_territory_for_record(org_id,row_data);
  elsif nullif(row_data->>'account_id','') is not null then
    territory_id:=private.crm_territory_for_record(org_id,row_data);
  else
    territory_id:=nullif(row_data->>'territory_id','')::uuid;
  end if;
  assigned_team_id:=nullif(row_data->>'assigned_team_id','')::uuid;
  if territory_id is not null then
    select t.team_id into assigned_team_id from public.crm_territories t where t.organisation_id=org_id and t.id=territory_id;
  elsif tg_op='UPDATE' and old_data->>'territory_id' is not null and row_data->>'territory_id' is null then
    assigned_team_id:=null;
  end if;
  new:=jsonb_populate_record(new,jsonb_build_object('territory_id',territory_id,'assigned_team_id',assigned_team_id));
  return new;
end $$;
revoke all on function private.crm_apply_territory_assignment() from public,anon,authenticated;
create trigger crm_leads_apply_territory before insert or update of country,state,city,industry,company_size,territory_id,assigned_team_id on public.crm_leads
  for each row execute function private.crm_apply_territory_assignment();
create trigger crm_accounts_apply_territory before insert or update of country,state,city,industry,company_size,territory_id,assigned_team_id on public.crm_accounts
  for each row execute function private.crm_apply_territory_assignment();
create trigger crm_contacts_apply_territory before insert or update of country,state,city,account_id,territory_id,assigned_team_id on public.crm_contacts
  for each row execute function private.crm_apply_territory_assignment();
create trigger crm_opportunities_apply_territory before insert or update of account_id,territory_id,assigned_team_id on public.crm_opportunities
  for each row execute function private.crm_apply_territory_assignment();

create or replace function private.crm_validate_team_assignment()
returns trigger language plpgsql set search_path = '' as $$
declare org_id uuid; team_id uuid; old_team_id uuid; territory_id uuid; expected_territory uuid;
begin
  org_id:=(to_jsonb(new)->>'organisation_id')::uuid;
  team_id:=nullif(to_jsonb(new)->>'assigned_team_id','')::uuid;
  territory_id:=nullif(to_jsonb(new)->>'territory_id','')::uuid;
  if tg_op='UPDATE' then old_team_id:=nullif(to_jsonb(old)->>'assigned_team_id','')::uuid; end if;
  if territory_id is not null then expected_territory:=private.crm_territory_for_record(org_id,to_jsonb(new)||jsonb_build_object('_table',tg_table_name)); end if;
  if team_id is not null and (tg_op='INSERT' or team_id is distinct from old_team_id)
    and not private.has_crm_permission(org_id,'leads.assign')
    and not private.crm_user_is_team_member(org_id,team_id)
    and not (expected_territory=territory_id and exists(select 1 from public.crm_territories t where t.organisation_id=org_id and t.id=territory_id and t.team_id=team_id)) then
    raise exception 'CRM permission to assign records to this team is required' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_team_assignment() from public,anon,authenticated;
create trigger crm_accounts_validate_team_assignment before insert or update of assigned_team_id on public.crm_accounts
  for each row execute function private.crm_validate_team_assignment();
create trigger crm_contacts_validate_team_assignment before insert or update of assigned_team_id on public.crm_contacts
  for each row execute function private.crm_validate_team_assignment();

drop policy "Team members view assigned leads" on public.crm_leads;
drop policy "Team members update assigned leads" on public.crm_leads;
drop policy "Team members view assigned opportunities" on public.crm_opportunities;
drop policy "Team members update assigned opportunities" on public.crm_opportunities;
drop policy "Team members view assigned deal history" on public.crm_opportunity_stage_history;

create policy "Team members view assigned accounts" on public.crm_accounts for select to authenticated
  using (private.has_crm_permission(organisation_id,'accounts.view_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id));
create policy "Team members update assigned accounts" on public.crm_accounts for update to authenticated
  using (private.has_crm_permission(organisation_id,'accounts.edit_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id))
  with check (private.has_crm_permission(organisation_id,'accounts.edit_own') and
    (private.crm_user_is_team_member(organisation_id,assigned_team_id) or (assigned_team_id is null and private.has_crm_permission(organisation_id,'leads.assign'))
      or (territory_id is not null and territory_id=private.crm_territory_for_record(organisation_id,to_jsonb(crm_accounts))
        and exists(select 1 from public.crm_territories t where t.organisation_id=crm_accounts.organisation_id and t.id=crm_accounts.territory_id and t.team_id=crm_accounts.assigned_team_id))));
create policy "Team members view assigned contacts" on public.crm_contacts for select to authenticated
  using (private.has_crm_permission(organisation_id,'contacts.view_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id));
create policy "Team members update assigned contacts" on public.crm_contacts for update to authenticated
  using (private.has_crm_permission(organisation_id,'contacts.edit_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id))
  with check (private.has_crm_permission(organisation_id,'contacts.edit_own') and
    (private.crm_user_is_team_member(organisation_id,assigned_team_id) or (assigned_team_id is null and private.has_crm_permission(organisation_id,'leads.assign'))
      or (territory_id is not null and territory_id=private.crm_territory_for_record(organisation_id,to_jsonb(crm_contacts)||jsonb_build_object('_table','crm_contacts'))
        and exists(select 1 from public.crm_territories t where t.organisation_id=crm_contacts.organisation_id and t.id=crm_contacts.territory_id and t.team_id=crm_contacts.assigned_team_id))));
create policy "Team members view assigned leads" on public.crm_leads for select to authenticated
  using (private.has_crm_permission(organisation_id,'leads.view_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id));
create policy "Team members update assigned leads" on public.crm_leads for update to authenticated
  using (private.has_crm_permission(organisation_id,'leads.edit_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id))
  with check (private.has_crm_permission(organisation_id,'leads.edit_own') and
    (private.crm_user_is_team_member(organisation_id,assigned_team_id) or (assigned_team_id is null and private.has_crm_permission(organisation_id,'leads.assign'))
      or (territory_id is not null and territory_id=private.crm_territory_for_record(organisation_id,to_jsonb(crm_leads))
        and exists(select 1 from public.crm_territories t where t.organisation_id=crm_leads.organisation_id and t.id=crm_leads.territory_id and t.team_id=crm_leads.assigned_team_id)))
    and (status<>'converted' or (converted_contact_id is not null and converted_opportunity_id is not null)));
create policy "Team members view assigned opportunities" on public.crm_opportunities for select to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id));
create policy "Team members update assigned opportunities" on public.crm_opportunities for update to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.edit_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id))
  with check (private.has_crm_permission(organisation_id,'opportunities.edit_own') and
    (private.crm_user_is_team_member(organisation_id,assigned_team_id) or (assigned_team_id is null and private.has_crm_permission(organisation_id,'leads.assign'))
      or (territory_id is not null and territory_id=private.crm_territory_for_record(organisation_id,to_jsonb(crm_opportunities)||jsonb_build_object('_table','crm_opportunities'))
        and exists(select 1 from public.crm_territories t where t.organisation_id=crm_opportunities.organisation_id and t.id=crm_opportunities.territory_id and t.team_id=crm_opportunities.assigned_team_id))));
create policy "Team members view assigned deal history" on public.crm_opportunity_stage_history for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_stage_history.organisation_id and o.id=crm_opportunity_stage_history.opportunity_id
    and private.has_crm_permission(o.organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members view assigned quotes" on public.crm_quotes for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_quotes.organisation_id and o.id=crm_quotes.opportunity_id
    and private.has_crm_permission(o.organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members view assigned quote lines" on public.crm_quote_line_items for select to authenticated
  using (exists(select 1 from public.crm_quotes q join public.crm_opportunities o on o.organisation_id=q.organisation_id and o.id=q.opportunity_id
    where q.organisation_id=crm_quote_line_items.organisation_id and q.id=crm_quote_line_items.quote_id
      and private.has_crm_permission(o.organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members view assigned quote versions" on public.crm_quote_versions for select to authenticated
  using (exists(select 1 from public.crm_quotes q join public.crm_opportunities o on o.organisation_id=q.organisation_id and o.id=q.opportunity_id
    where q.organisation_id=crm_quote_versions.organisation_id and q.id=crm_quote_versions.quote_id
      and private.has_crm_permission(o.organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members view assigned sales orders" on public.crm_sales_orders for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_sales_orders.organisation_id and o.id=crm_sales_orders.opportunity_id
    and private.has_crm_permission(o.organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members view assigned sales order lines" on public.crm_sales_order_line_items for select to authenticated
  using (exists(select 1 from public.crm_sales_orders so join public.crm_opportunities o on o.organisation_id=so.organisation_id and o.id=so.opportunity_id
    where so.organisation_id=crm_sales_order_line_items.organisation_id and so.id=crm_sales_order_line_items.order_id
      and private.has_crm_permission(o.organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
