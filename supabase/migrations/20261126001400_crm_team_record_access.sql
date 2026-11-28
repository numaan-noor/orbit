-- Team ownership for sales records with database-enforced team visibility.
alter table public.crm_leads add column assigned_team_id uuid;
alter table public.crm_leads add constraint crm_leads_assigned_team_fk
  foreign key (organisation_id,assigned_team_id) references public.crm_teams(organisation_id,id) on delete set null (assigned_team_id);
create index crm_leads_org_team_idx on public.crm_leads(organisation_id,assigned_team_id) where assigned_team_id is not null;

alter table public.crm_opportunities add column assigned_team_id uuid;
alter table public.crm_opportunities add constraint crm_opportunities_assigned_team_fk
  foreign key (organisation_id,assigned_team_id) references public.crm_teams(organisation_id,id) on delete set null (assigned_team_id);
create index crm_opportunities_org_team_idx on public.crm_opportunities(organisation_id,assigned_team_id) where assigned_team_id is not null;

create or replace function private.crm_user_is_team_member(target_organisation_id uuid,target_team_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_team_id is not null and private.is_organisation_member(target_organisation_id)
    and exists(select 1 from public.crm_team_members tm where tm.organisation_id=target_organisation_id
      and tm.team_id=target_team_id and tm.user_id=auth.uid())
$$;
revoke all on function private.crm_user_is_team_member(uuid,uuid) from public,anon;
grant execute on function private.crm_user_is_team_member(uuid,uuid) to authenticated;

create or replace function private.crm_validate_team_assignment()
returns trigger language plpgsql set search_path = '' as $$
declare org_id uuid; team_id uuid; old_team_id uuid;
begin
  org_id := (to_jsonb(new)->>'organisation_id')::uuid;
  team_id := nullif(to_jsonb(new)->>'assigned_team_id','')::uuid;
  if tg_op='UPDATE' then old_team_id := nullif(to_jsonb(old)->>'assigned_team_id','')::uuid; end if;
  if team_id is not null and (tg_op='INSERT' or team_id is distinct from old_team_id)
    and not private.has_crm_permission(org_id,'leads.assign')
    and not private.crm_user_is_team_member(org_id,team_id) then
    raise exception 'CRM permission to assign records to a team is required' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_team_assignment() from public,anon,authenticated;
create trigger crm_leads_validate_team_assignment before insert or update of assigned_team_id on public.crm_leads
  for each row execute function private.crm_validate_team_assignment();
create trigger crm_opportunities_validate_team_assignment before insert or update of assigned_team_id on public.crm_opportunities
  for each row execute function private.crm_validate_team_assignment();

create policy "Team members view assigned leads" on public.crm_leads for select to authenticated
  using (private.has_crm_permission(organisation_id,'leads.view_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id));
create policy "Team members update assigned leads" on public.crm_leads for update to authenticated
  using (private.has_crm_permission(organisation_id,'leads.edit_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id))
  with check (private.has_crm_permission(organisation_id,'leads.edit_own') and
    (private.crm_user_is_team_member(organisation_id,assigned_team_id) or (assigned_team_id is null and private.has_crm_permission(organisation_id,'leads.assign')))
    and (status <> 'converted' or (converted_contact_id is not null and converted_opportunity_id is not null)));

create policy "Team members view assigned opportunities" on public.crm_opportunities for select to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.view_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id));
create policy "Team members update assigned opportunities" on public.crm_opportunities for update to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.edit_own') and private.crm_user_is_team_member(organisation_id,assigned_team_id))
  with check (private.has_crm_permission(organisation_id,'opportunities.edit_own') and
    (private.crm_user_is_team_member(organisation_id,assigned_team_id) or (assigned_team_id is null and private.has_crm_permission(organisation_id,'leads.assign'))));
create policy "Team members view assigned deal history" on public.crm_opportunity_stage_history for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_stage_history.organisation_id
    and o.id=crm_opportunity_stage_history.opportunity_id and private.has_crm_permission(o.organisation_id,'opportunities.view_own')
    and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members view assigned deal products" on public.crm_opportunity_products for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_products.organisation_id
    and o.id=crm_opportunity_products.opportunity_id and private.has_crm_permission(o.organisation_id,'opportunities.view_own')
    and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));
create policy "Team members manage assigned deal products" on public.crm_opportunity_products for all to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_products.organisation_id
    and o.id=crm_opportunity_products.opportunity_id and private.has_crm_permission(o.organisation_id,'opportunities.edit_own')
    and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)))
  with check (private.has_crm_permission(organisation_id,'products.view_all') and exists(select 1 from public.crm_opportunities o
    where o.organisation_id=crm_opportunity_products.organisation_id and o.id=crm_opportunity_products.opportunity_id
      and private.has_crm_permission(o.organisation_id,'opportunities.edit_own')
      and private.crm_user_is_team_member(o.organisation_id,o.assigned_team_id)));

create or replace function public.crm_convert_lead(
  target_lead_id uuid, account_name text, opportunity_title text,
  opportunity_amount numeric, opportunity_currency text default 'INR',
  opportunity_close_date date default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.crm_leads; pipeline uuid; stage uuid; account uuid; contact uuid; opportunity uuid;
begin
  select * into l from public.crm_leads where id=target_lead_id
    and private.is_organisation_member(organisation_id) for update;
  if not found then raise exception 'Lead not found in an accessible organisation' using errcode='42501'; end if;
  if not private.has_crm_permission(l.organisation_id,'leads.convert') then
    raise exception 'CRM permission to convert leads required' using errcode='42501'; end if;
  if l.status='converted' or l.converted_contact_id is not null then raise exception 'Lead was already converted' using errcode='23505'; end if;
  if l.status='disqualified' then raise exception 'Disqualified leads cannot be converted' using errcode='22023'; end if;
  if not (private.has_crm_permission(l.organisation_id,'leads.edit_all') or
    (private.has_crm_permission(l.organisation_id,'leads.edit_own') and
      (l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(l.organisation_id,l.assigned_team_id)))) then
    raise exception 'CRM permission to convert this lead required' using errcode='42501';
  end if;
  if char_length(btrim(opportunity_title)) not between 2 and 180 or opportunity_amount is null
    or opportunity_amount<0 or opportunity_amount::text in ('NaN','Infinity','-Infinity')
    or opportunity_currency !~ '^[A-Z]{3}$' then raise exception 'Invalid opportunity details' using errcode='22023'; end if;
  select id into pipeline from public.crm_pipelines where organisation_id=l.organisation_id and is_default;
  select id into stage from public.crm_pipeline_stages where organisation_id=l.organisation_id and pipeline_id=pipeline order by position limit 1;
  if pipeline is null or stage is null then raise exception 'No sales pipeline is configured' using errcode='55000'; end if;
  if nullif(btrim(account_name),'') is not null then
    insert into public.crm_accounts(organisation_id,name,website,industry,company_size,country,state,city,address,owner_id,created_by)
      values(l.organisation_id,btrim(account_name),l.website,l.industry,l.company_size,l.country,l.state,l.city,l.address,coalesce(l.owner_id,auth.uid()),auth.uid()) returning id into account;
  end if;
  insert into public.crm_contacts(organisation_id,account_id,first_name,last_name,job_title,email,phone,alternate_phone,country,state,city,address,tags,custom_fields,notes,owner_id,created_by)
    values(l.organisation_id,account,l.first_name,l.last_name,l.job_title,l.email,l.phone,l.alternate_phone,l.country,l.state,l.city,l.address,l.tags,l.custom_fields,l.notes,coalesce(l.owner_id,auth.uid()),auth.uid()) returning id into contact;
  insert into public.crm_opportunities(organisation_id,pipeline_id,stage_id,account_id,contact_id,title,amount,currency,expected_close_date,owner_id,assigned_team_id,source,created_by)
    values(l.organisation_id,pipeline,stage,account,contact,btrim(opportunity_title),opportunity_amount,opportunity_currency,opportunity_close_date,coalesce(l.owner_id,auth.uid()),l.assigned_team_id,l.source,auth.uid()) returning id into opportunity;
  update public.crm_leads set status='converted',converted_contact_id=contact,converted_account_id=account,converted_opportunity_id=opportunity,updated_at=now()
    where id=l.id;
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id,details)
    values(l.organisation_id,auth.uid(),'crm.lead.converted','crm_lead',l.id,jsonb_build_object('contact_id',contact,'account_id',account,'opportunity_id',opportunity));
  return jsonb_build_object('contact_id',contact,'account_id',account,'opportunity_id',opportunity);
end $$;
revoke all on function public.crm_convert_lead(uuid,text,text,numeric,text,date) from public,anon;
grant execute on function public.crm_convert_lead(uuid,text,text,numeric,text,date) to authenticated;

create or replace function public.crm_dashboard_summary(target_organisation_id uuid,range_start date,range_end date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; start_at timestamptz; end_at timestamptz; today_start timestamptz; scope_all boolean;
begin
  if auth.uid() is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode='42501';
  end if;
  scope_all := private.has_crm_permission(target_organisation_id,'reports.view_all');
  if range_start is null or range_end is null or range_end < range_start or range_end-range_start>366 then
    raise exception 'Choose a date range of at most 367 days' using errcode='22023';
  end if;
  start_at:=range_start::timestamptz; end_at:=(range_end+1)::timestamptz; today_start:=date_trunc('day',now());
  select jsonb_build_object(
    'leads',jsonb_build_object(
      'total',(select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id))),
      'new',(select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.status='new' and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id))),
      'qualified',(select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.status='qualified' and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id))),
      'converted',(select count(*) from public.crm_leads l where l.organisation_id=target_organisation_id and l.status='converted' and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id))),
      'conversion_rate',coalesce((select round(100.0*count(*) filter(where status='converted')/nullif(count(*),0),1) from public.crm_leads l where l.organisation_id=target_organisation_id and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id))),0),
      'sources',coalesce((select jsonb_agg(jsonb_build_object('source',source,'count',n) order by n desc) from (select source,count(*) n from public.crm_leads l where l.organisation_id=target_organisation_id and l.created_at>=start_at and l.created_at<end_at and (scope_all or l.owner_id=auth.uid() or l.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,l.assigned_team_id)) group by source) src),'[]'::jsonb)
    ),
    'opportunities',jsonb_build_object(
      'total',(select count(*) from public.crm_opportunities o where o.organisation_id=target_organisation_id and o.created_at>=start_at and o.created_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id))),
      'open',(select count(*) from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and not s.is_won and not s.is_lost and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id))),
      'won',(select count(*) from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and s.is_won and o.updated_at>=start_at and o.updated_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id))),
      'lost',(select count(*) from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and s.is_lost and o.updated_at>=start_at and o.updated_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id))),
      'pipeline',coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'amount',amount,'weighted',weighted)) from (select o.currency,sum(o.amount) amount,sum(o.amount*s.probability/100.0) weighted from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and not s.is_won and not s.is_lost and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id)) group by o.currency) p),'[]'::jsonb),
      'won_revenue',coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'amount',amount)) from (select o.currency,sum(o.amount) amount from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=target_organisation_id and s.is_won and o.updated_at>=start_at and o.updated_at<end_at and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id)) group by o.currency) w),'[]'::jsonb),
      'stages',coalesce((select jsonb_agg(jsonb_build_object('name',name,'pipeline',pipeline,'count',count,'amount',amount,'currency',currency) order by pipeline,position) from (select s.name,p.name pipeline,s.position,o.currency,count(o.id) count,coalesce(sum(o.amount),0) amount from public.crm_pipeline_stages s join public.crm_pipelines p on p.organisation_id=s.organisation_id and p.id=s.pipeline_id left join public.crm_opportunities o on o.organisation_id=s.organisation_id and o.stage_id=s.id and (scope_all or o.owner_id=auth.uid() or o.created_by=auth.uid() or private.crm_user_is_team_member(target_organisation_id,o.assigned_team_id)) where s.organisation_id=target_organisation_id group by s.id,s.name,p.name,s.position,o.currency) sd),'[]'::jsonb)
    ),
    'activities',jsonb_build_object(
      'due_today',(select count(*) from public.crm_activities a where a.organisation_id=target_organisation_id and a.completed_at is null and a.due_at>=today_start and a.due_at<today_start+interval '1 day' and (scope_all or a.assigned_to=auth.uid() or a.created_by=auth.uid())),
      'overdue',(select count(*) from public.crm_activities a where a.organisation_id=target_organisation_id and a.completed_at is null and a.due_at<now() and (scope_all or a.assigned_to=auth.uid() or a.created_by=auth.uid())),
      'upcoming_meetings',(select count(*) from public.crm_activities a where a.organisation_id=target_organisation_id and a.activity_type='meeting' and a.completed_at is null and a.starts_at>=now() and a.starts_at<now()+interval '7 days' and (scope_all or a.assigned_to=auth.uid() or a.created_by=auth.uid()))
    ),
    'teams',coalesce((select jsonb_agg(jsonb_build_object(
      'id',t.id,'name',t.name,
      'member_count',(select count(*) from public.crm_team_members tm where tm.organisation_id=t.organisation_id and tm.team_id=t.id),
      'lead_count',(select count(*) from public.crm_leads l where l.organisation_id=t.organisation_id and l.assigned_team_id=t.id and l.created_at>=start_at and l.created_at<end_at),
      'opportunity_count',(select count(*) from public.crm_opportunities o where o.organisation_id=t.organisation_id and o.assigned_team_id=t.id and o.created_at>=start_at and o.created_at<end_at),
      'open_pipeline',coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'amount',amount)) from (select o.currency,sum(o.amount) amount from public.crm_opportunities o join public.crm_pipeline_stages s on s.organisation_id=o.organisation_id and s.id=o.stage_id where o.organisation_id=t.organisation_id and o.assigned_team_id=t.id and not s.is_won and not s.is_lost group by o.currency) team_pipeline),'[]'::jsonb)
    ) order by t.name) from public.crm_teams t where t.organisation_id=target_organisation_id and (scope_all or private.crm_user_is_team_member(target_organisation_id,t.id))),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.crm_dashboard_summary(uuid,date,date) from public,anon;
grant execute on function public.crm_dashboard_summary(uuid,date,date) to authenticated;
