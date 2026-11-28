-- Tenant-scoped CRM automation definitions, executions and event dispatch.
create table public.crm_automation_rules (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  trigger_event text not null check (trigger_event in (
    'lead.created','lead.status_changed','lead.assigned',
    'opportunity.created','opportunity.stage_changed','opportunity.won','opportunity.lost',
    'task.overdue','quote.accepted','ticket.created','ticket.status_changed')),
  conditions jsonb not null default '[]'::jsonb check (jsonb_typeof(conditions)='array' and jsonb_array_length(conditions)<=10),
  actions jsonb not null check (jsonb_typeof(actions)='array' and jsonb_array_length(actions) between 1 and 10),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id)
);
create index crm_automation_rules_dispatch_idx on public.crm_automation_rules(organisation_id,trigger_event) where is_active;
create or replace function private.can_manage_crm_automation(target_organisation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_organisation_admin(target_organisation_id) or exists (
    select 1 from public.crm_membership_roles r where r.organisation_id=target_organisation_id
      and r.user_id=auth.uid() and r.role='crm_admin'
  )
$$;
revoke all on function private.can_manage_crm_automation(uuid) from public,anon;
grant execute on function private.can_manage_crm_automation(uuid) to authenticated;
alter table public.crm_automation_rules enable row level security;
revoke all on public.crm_automation_rules from anon,authenticated;
grant select,insert,update,delete on public.crm_automation_rules to authenticated;
create policy "CRM managers view automation rules" on public.crm_automation_rules for select to authenticated
  using (private.can_manage_crm_automation(organisation_id));
create policy "CRM managers create automation rules" on public.crm_automation_rules for insert to authenticated
  with check (private.can_manage_crm_automation(organisation_id) and created_by=(select auth.uid()));
create policy "CRM managers update automation rules" on public.crm_automation_rules for update to authenticated
  using (private.can_manage_crm_automation(organisation_id)) with check (private.can_manage_crm_automation(organisation_id));
create policy "CRM managers delete automation rules" on public.crm_automation_rules for delete to authenticated
  using (private.can_manage_crm_automation(organisation_id));
create trigger crm_automation_rules_touch_audit before insert or update or delete on public.crm_automation_rules
  for each row execute function private.crm_touch_and_audit();

create table public.crm_automation_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  rule_id uuid not null,
  trigger_event text not null,
  subject_type text not null,
  subject_id uuid not null,
  event_key text not null,
  event_data jsonb not null default '{}'::jsonb,
  status text not null default 'running' check (status in ('running','succeeded','failed','skipped')),
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (organisation_id,id),
  unique (organisation_id,rule_id,event_key),
  foreign key (organisation_id,rule_id) references public.crm_automation_rules(organisation_id,id) on delete cascade
);
create index crm_automation_runs_history_idx on public.crm_automation_runs(organisation_id,started_at desc);
alter table public.crm_automation_runs enable row level security;
revoke all on public.crm_automation_runs from anon,authenticated;
grant select on public.crm_automation_runs to authenticated;
create policy "CRM managers view automation history" on public.crm_automation_runs for select to authenticated
  using (private.can_manage_crm_automation(organisation_id));

create or replace function private.crm_validate_automation_rule()
returns trigger language plpgsql set search_path = '' as $$
declare item jsonb; action_type text; condition_field text; allowed_actions text[]; allowed_conditions text[];
begin
  if jsonb_typeof(new.conditions)<>'array' or jsonb_typeof(new.actions)<>'array' then
    raise exception 'Conditions and actions must be JSON arrays' using errcode='22023';
  end if;
  for item in select value from jsonb_array_elements(new.conditions) loop
    condition_field:=item->>'field';
    allowed_conditions:=case
      when new.trigger_event like 'lead.%' then array['source','status','amount','owner_id','assigned_team_id','industry']
      when new.trigger_event like 'opportunity.%' then array['source','amount','stage_id','owner_id','assigned_team_id','industry']
      when new.trigger_event like 'ticket.%' then array['status','owner_id']
      when new.trigger_event='quote.accepted' then array['status','amount','stage_id','owner_id']
      else array['owner_id'] end;
    if condition_field is null or (not (condition_field=any(allowed_conditions))
      and not (condition_field ~ '^custom_fields\.[a-z][a-z0-9_]{1,39}$' and (new.trigger_event like 'lead.%' or new.trigger_event like 'opportunity.%'))) then
      raise exception 'Unsupported automation condition field' using errcode='22023';
    end if;
    if coalesce(item->>'operator','') not in ('equals','not_equals','contains','greater_than','less_than') or length(coalesce(item->>'value',''))>200 then
      raise exception 'Invalid automation condition' using errcode='22023';
    end if;
    if item->>'operator' in ('greater_than','less_than') and condition_field not in ('amount','custom_fields') and condition_field !~ '^custom_fields\.' then
      raise exception 'Numeric comparisons require a numeric field' using errcode='22023';
    end if;
  end loop;
  for item in select value from jsonb_array_elements(new.actions) loop
    action_type:=item->>'type';
    if coalesce(action_type,'') not in ('assign_employee','assign_team','update_status','update_stage','create_task','create_reminder','add_tag','send_notification','record_activity') then
      raise exception 'Unsupported automation action' using errcode='22023';
    end if;
    if action_type in ('create_task','create_reminder','record_activity') and length(btrim(coalesce(item->>'subject',''))) not between 1 and 180 then
      raise exception 'Activity actions need a subject of at most 180 characters' using errcode='22023';
    end if;
    if action_type='add_tag' and length(btrim(coalesce(item->>'value',''))) not between 1 and 40 then
      raise exception 'Automation tags need 1 to 40 characters' using errcode='22023';
    end if;
    if action_type='update_status' and length(btrim(coalesce(item->>'value',''))) not between 1 and 40 then
      raise exception 'Status actions need a value' using errcode='22023';
    end if;
    if action_type='update_status' and new.trigger_event like 'lead.%' and item->>'value' not in ('new','contacted','qualified','converted','disqualified') then
      raise exception 'Invalid lead status for automation' using errcode='22023';
    end if;
    if action_type='update_status' and new.trigger_event like 'ticket.%' and item->>'value' not in ('open','in_progress','waiting_customer','escalated','resolved','closed') then
      raise exception 'Invalid ticket status for automation' using errcode='22023';
    end if;
    if length(coalesce(item->>'body',''))>1000 then raise exception 'Automation action details cannot exceed 1000 characters' using errcode='22023'; end if;
    allowed_actions:=case
      when new.trigger_event like 'lead.%' then array['assign_employee','assign_team','update_status','create_task','create_reminder','add_tag','send_notification','record_activity']
      when new.trigger_event like 'opportunity.%' then array['assign_employee','assign_team','update_stage','create_task','create_reminder','send_notification','record_activity']
      when new.trigger_event like 'ticket.%' then array['assign_employee','update_status','create_task','create_reminder','send_notification','record_activity']
      else array['create_task','create_reminder','send_notification','record_activity'] end;
    if not action_type=any(allowed_actions) then raise exception 'This action is not supported for the selected trigger' using errcode='22023'; end if;
    if action_type='assign_employee' and (coalesce(item->>'user_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=(item->>'user_id')::uuid)) then
      raise exception 'Assigned employee must be a member of this organisation' using errcode='22023';
    end if;
    if action_type='assign_team' and (coalesce(item->>'team_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists(select 1 from public.crm_teams t where t.organisation_id=new.organisation_id and t.id=(item->>'team_id')::uuid)) then
      raise exception 'Assigned team must belong to this organisation' using errcode='22023';
    end if;
    if action_type='send_notification' and nullif(item->>'user_id','') is not null and (item->>'user_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists(select 1 from public.organisation_memberships m where m.organisation_id=new.organisation_id and m.user_id=(item->>'user_id')::uuid)) then
      raise exception 'Notification recipient must belong to this organisation' using errcode='22023';
    end if;
    if action_type='update_stage' and (coalesce(item->>'stage_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists(select 1 from public.crm_pipeline_stages s where s.organisation_id=new.organisation_id and s.id=(item->>'stage_id')::uuid)) then
      raise exception 'Selected stage must belong to this organisation' using errcode='22023';
    end if;
    if action_type in ('create_task','create_reminder') and coalesce(item->>'due_in_days','1') !~ '^[0-9]{1,3}$' then
      raise exception 'Due days must be a whole number between 0 and 365' using errcode='22023';
    end if;
    if action_type in ('create_task','create_reminder') and coalesce((item->>'due_in_days')::integer,1) not between 0 and 365 then
      raise exception 'Due days must be between 0 and 365' using errcode='22023';
    end if;
  end loop;
  if tg_op='UPDATE' then new.updated_at:=now(); end if;
  return new;
end $$;
revoke all on function private.crm_validate_automation_rule() from public,anon,authenticated;
create trigger crm_automation_rules_validate before insert or update on public.crm_automation_rules
  for each row execute function private.crm_validate_automation_rule();

-- Automation rules are created by CRM administrators; the runner may assign records to
-- their configured teams even when the original record editor is not a team member.
create or replace function private.crm_validate_team_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare org_id uuid; team_id uuid; old_team_id uuid; record_id uuid; territory_id uuid; expected_territory uuid;
begin
  org_id:=(to_jsonb(new)->>'organisation_id')::uuid;
  record_id:=(to_jsonb(new)->>'id')::uuid;
  team_id:=nullif(to_jsonb(new)->>'assigned_team_id','')::uuid;
  territory_id:=nullif(to_jsonb(new)->>'territory_id','')::uuid;
  if tg_op='UPDATE' then old_team_id:=nullif(to_jsonb(old)->>'assigned_team_id','')::uuid; end if;
  if territory_id is not null then expected_territory:=private.crm_territory_for_record(org_id,to_jsonb(new)||jsonb_build_object('_table',tg_table_name)); end if;
  if team_id is not null and (tg_op='INSERT' or team_id is distinct from old_team_id)
    and not private.has_crm_permission(org_id,'leads.assign')
    and not private.crm_user_is_team_member(org_id,team_id)
    and not (expected_territory=territory_id and exists(select 1 from public.crm_territories t where t.organisation_id=org_id and t.id=territory_id and t.team_id=team_id))
    and not exists(select 1 from public.crm_automation_runs r where r.organisation_id=org_id and r.subject_type=tg_table_name and r.subject_id=record_id and r.status='running') then
    raise exception 'CRM permission to assign records to a team is required' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_team_assignment() from public,anon,authenticated;

create or replace function private.crm_dispatch_automation(
  target_organisation_id uuid, target_event text, target_type text, target_id uuid, before_data jsonb, after_data jsonb, target_key text
) returns void language plpgsql security definer set search_path = '' as $$
declare rule_row record; run_id uuid; condition_row jsonb; action_row jsonb; actual text; expected text; matches boolean; all_match boolean; recipient uuid; activity_kind text;
begin
  if pg_trigger_depth()>1 then return; end if;
  for rule_row in select r.* from public.crm_automation_rules r
    where r.organisation_id=target_organisation_id and r.trigger_event=target_event and r.is_active
    order by r.created_at,r.id loop
    all_match:=true;
    for condition_row in select value from jsonb_array_elements(rule_row.conditions) loop
      if condition_row->>'field' like 'custom_fields.%' then
        actual:=after_data->'custom_fields'->>split_part(condition_row->>'field','.',2);
      elsif condition_row->>'field'='amount' then actual:=coalesce(after_data->>'amount',after_data->>'estimated_value',after_data->>'total_amount');
      elsif condition_row->>'field'='owner_id' then actual:=coalesce(after_data->>'owner_id',after_data->>'assigned_to');
      elsif condition_row->>'field'='industry' and target_type='crm_opportunities' then
        select a.industry into actual from public.crm_opportunities o left join public.crm_accounts a on a.organisation_id=o.organisation_id and a.id=o.account_id where o.organisation_id=target_organisation_id and o.id=target_id;
      elsif condition_row->>'field'='stage_id' and target_type='crm_quotes' then
        select o.stage_id::text into actual from public.crm_quotes q join public.crm_opportunities o on o.organisation_id=q.organisation_id and o.id=q.opportunity_id where q.organisation_id=target_organisation_id and q.id=target_id;
      else actual:=after_data->>(condition_row->>'field'); end if;
      expected:=condition_row->>'value';
      matches:=case condition_row->>'operator'
        when 'equals' then coalesce(lower(actual)=lower(expected),false)
        when 'not_equals' then coalesce(lower(actual)<>lower(expected),false)
        when 'contains' then coalesce(position(lower(expected) in lower(actual))>0,false)
        when 'greater_than' then case when coalesce(actual,'') ~ '^-?[0-9]+(\.[0-9]+)?$' and coalesce(expected,'') ~ '^-?[0-9]+(\.[0-9]+)?$' then actual::numeric>expected::numeric else false end
        when 'less_than' then case when coalesce(actual,'') ~ '^-?[0-9]+(\.[0-9]+)?$' and coalesce(expected,'') ~ '^-?[0-9]+(\.[0-9]+)?$' then actual::numeric<expected::numeric else false end
        else false end;
      if not matches then all_match:=false; exit; end if;
    end loop;
    if not all_match then continue; end if;
    insert into public.crm_automation_runs(organisation_id,rule_id,trigger_event,subject_type,subject_id,event_key,event_data)
      values(target_organisation_id,rule_row.id,target_event,target_type,target_id,target_key,coalesce(after_data,'{}'::jsonb))
      on conflict (organisation_id,rule_id,event_key) do nothing returning id into run_id;
    if run_id is null then continue; end if;
    begin
      for action_row in select value from jsonb_array_elements(rule_row.actions) loop
        case action_row->>'type'
          when 'assign_employee' then
            recipient:=nullif(action_row->>'user_id','')::uuid;
            if recipient is null or not exists(select 1 from public.organisation_memberships m where m.organisation_id=target_organisation_id and m.user_id=recipient) then
              raise exception 'Assigned employee is not a member of this organisation' using errcode='22023'; end if;
            if target_type='crm_leads' then update public.crm_leads set owner_id=recipient where organisation_id=target_organisation_id and id=target_id;
            elsif target_type='crm_opportunities' then update public.crm_opportunities set owner_id=recipient where organisation_id=target_organisation_id and id=target_id;
            elsif target_type='crm_tickets' then update public.crm_tickets set assigned_to=recipient where organisation_id=target_organisation_id and id=target_id;
            else raise exception 'Employee assignment is not supported for this record' using errcode='22023'; end if;
          when 'assign_team' then
            if target_type not in ('crm_leads','crm_opportunities') or not exists(select 1 from public.crm_teams t where t.organisation_id=target_organisation_id and t.id=nullif(action_row->>'team_id','')::uuid) then
              raise exception 'Team assignment needs a team in this organisation' using errcode='22023'; end if;
            if target_type='crm_leads' then update public.crm_leads set assigned_team_id=(action_row->>'team_id')::uuid where organisation_id=target_organisation_id and id=target_id;
            else update public.crm_opportunities set assigned_team_id=(action_row->>'team_id')::uuid where organisation_id=target_organisation_id and id=target_id; end if;
          when 'update_status' then
            if target_type='crm_leads' then update public.crm_leads set status=action_row->>'value' where organisation_id=target_organisation_id and id=target_id;
            elsif target_type='crm_tickets' then update public.crm_tickets set status=action_row->>'value' where organisation_id=target_organisation_id and id=target_id;
            else raise exception 'Status update is not supported for this record' using errcode='22023'; end if;
          when 'update_stage' then
            if target_type<>'crm_opportunities' or not exists(select 1 from public.crm_pipeline_stages s join public.crm_opportunities o on o.organisation_id=s.organisation_id and o.pipeline_id=s.pipeline_id where o.organisation_id=target_organisation_id and o.id=target_id and s.id=nullif(action_row->>'stage_id','')::uuid) then
              raise exception 'Stage must belong to this opportunity pipeline' using errcode='22023'; end if;
            update public.crm_opportunities set stage_id=(action_row->>'stage_id')::uuid where organisation_id=target_organisation_id and id=target_id;
          when 'add_tag' then
            if target_type<>'crm_leads' then raise exception 'Tags are currently supported on leads only' using errcode='22023'; end if;
            update public.crm_leads set tags=array(select distinct unnest(tags||array[btrim(action_row->>'value')])) where organisation_id=target_organisation_id and id=target_id;
          when 'create_task','create_reminder','record_activity' then
            activity_kind:=case when target_type='crm_activities' and nullif(after_data->>'lead_id','') is null and nullif(after_data->>'contact_id','') is null and nullif(after_data->>'account_id','') is null and nullif(after_data->>'opportunity_id','') is null then 'other'
              else case action_row->>'type' when 'create_task' then 'task' when 'create_reminder' then 'reminder' else 'note' end end;
            insert into public.crm_activities(organisation_id,activity_type,subject,body,due_at,assigned_to,lead_id,contact_id,account_id,opportunity_id,created_by)
            values(target_organisation_id,activity_kind,btrim(action_row->>'subject'),coalesce(action_row->>'body',''),
              case when action_row->>'type' in ('create_task','create_reminder') then now()+make_interval(days=>least(greatest(coalesce((action_row->>'due_in_days')::integer,1),0),365)) else null end,
              coalesce(nullif(action_row->>'user_id','')::uuid,nullif(after_data->>'owner_id','')::uuid),
              case when target_type='crm_leads' then target_id else nullif(after_data->>'lead_id','')::uuid end,
              nullif(after_data->>'contact_id','')::uuid,nullif(after_data->>'account_id','')::uuid,
              case when target_type='crm_opportunities' then target_id else nullif(after_data->>'opportunity_id','')::uuid end,
              coalesce(nullif(after_data->>'created_by','')::uuid,nullif(after_data->>'owner_id','')::uuid));
          when 'send_notification' then
            recipient:=coalesce(nullif(action_row->>'user_id','')::uuid,nullif(after_data->>'owner_id','')::uuid,nullif(after_data->>'assigned_to','')::uuid,nullif(after_data->>'created_by','')::uuid);
            if recipient is not null and exists(select 1 from public.organisation_memberships m where m.organisation_id=target_organisation_id and m.user_id=recipient) then
              insert into public.crm_notifications(organisation_id,recipient_user_id,notification_type,title,body,subject_type,subject_id)
              values(target_organisation_id,recipient,'automation.'||target_event,left(coalesce(action_row->>'subject',rule_row.name),180),left(coalesce(action_row->>'body','Automation rule executed.'),1000),target_type,target_id);
            end if;
          else raise exception 'Unsupported automation action' using errcode='22023';
        end case;
      end loop;
      update public.crm_automation_runs set status='succeeded',completed_at=now() where id=run_id;
    exception when others then
      update public.crm_automation_runs set status='failed',error_message=left(sqlerrm,1000),completed_at=now() where id=run_id;
    end;
  end loop;
end $$;
revoke all on function private.crm_dispatch_automation(uuid,text,text,uuid,jsonb,jsonb,text) from public,anon,authenticated;

create or replace function private.crm_automation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare before_row jsonb; after_row jsonb; org_id uuid; record_id uuid; event_name text; event_key text; stage_won boolean; stage_lost boolean;
begin
  if pg_trigger_depth()>1 then return new; end if;
  after_row:=to_jsonb(new); if tg_op='UPDATE' then before_row:=to_jsonb(old); end if;
  org_id:=(after_row->>'organisation_id')::uuid; record_id:=(after_row->>'id')::uuid;
  if tg_table_name='crm_leads' then
    if tg_op='INSERT' then event_name:='lead.created';
    elsif before_row->>'status' is distinct from after_row->>'status' then event_name:='lead.status_changed';
    elsif before_row->>'owner_id' is distinct from after_row->>'owner_id' then event_name:='lead.assigned'; end if;
  elsif tg_table_name='crm_opportunities' then
    if tg_op='INSERT' then event_name:='opportunity.created';
    elsif before_row->>'stage_id' is distinct from after_row->>'stage_id' then
      select s.is_won,s.is_lost into stage_won,stage_lost from public.crm_pipeline_stages s where s.organisation_id=org_id and s.id=(after_row->>'stage_id')::uuid;
      event_name:=case when stage_won then 'opportunity.won' when stage_lost then 'opportunity.lost' else 'opportunity.stage_changed' end;
    end if;
  elsif tg_table_name='crm_tickets' then
    if tg_op='INSERT' then event_name:='ticket.created';
    elsif before_row->>'status' is distinct from after_row->>'status' then event_name:='ticket.status_changed'; end if;
  elsif tg_table_name='crm_quotes' then
    if tg_op='UPDATE' and before_row->>'status' is distinct from after_row->>'status' and after_row->>'status'='accepted' then event_name:='quote.accepted'; end if;
  end if;
  if event_name is not null then
    event_key:=concat_ws(':',event_name,record_id::text,coalesce(after_row->>'updated_at',after_row->>'created_at',clock_timestamp()::text));
    perform private.crm_dispatch_automation(org_id,event_name,tg_table_name,record_id,before_row,after_row,event_key);
  end if;
  return new;
end $$;
revoke all on function private.crm_automation_event() from public,anon,authenticated;
create trigger crm_leads_automation after insert or update of status,owner_id on public.crm_leads for each row execute function private.crm_automation_event();
create trigger crm_opportunities_automation after insert or update of stage_id,owner_id on public.crm_opportunities for each row execute function private.crm_automation_event();
create trigger crm_tickets_automation after insert or update of status on public.crm_tickets for each row execute function private.crm_automation_event();
create trigger crm_quotes_automation after update of status on public.crm_quotes for each row execute function private.crm_automation_event();

-- Due tasks are processed by an authenticated CRM manager or a trusted scheduler calling this RPC.
create or replace function public.crm_process_overdue_automations(target_organisation_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare activity_row record; processed integer:=0;
begin
  if not private.can_manage_crm_automation(target_organisation_id) and coalesce(auth.role(),'')<>'service_role' then
    raise exception 'CRM administrator permission required' using errcode='42501';
  end if;
  for activity_row in select a.* from public.crm_activities a where a.organisation_id=target_organisation_id and a.activity_type in ('task','reminder') and a.completed_at is null and a.due_at<now() order by a.due_at limit 500 loop
    perform private.crm_dispatch_automation(target_organisation_id,'task.overdue','crm_activities',activity_row.id,null,to_jsonb(activity_row),concat('task.overdue:',activity_row.id::text,':',activity_row.due_at::text));
    processed:=processed+1;
  end loop;
  return processed;
end $$;
revoke all on function public.crm_process_overdue_automations(uuid) from public,anon;
grant execute on function public.crm_process_overdue_automations(uuid) to authenticated;
grant execute on function public.crm_process_overdue_automations(uuid) to service_role;
