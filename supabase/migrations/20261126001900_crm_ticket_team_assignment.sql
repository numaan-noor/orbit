-- Route support cases to tenant-owned teams and scope support agents to their own cases.
alter table public.crm_tickets add column assigned_team_id uuid;
alter table public.crm_tickets add constraint crm_tickets_assigned_team_fk
  foreign key (organisation_id,assigned_team_id) references public.crm_teams(organisation_id,id)
  on delete set null (assigned_team_id);
create index crm_tickets_org_team_queue_idx
  on public.crm_tickets(organisation_id,assigned_team_id,status,due_at)
  where assigned_team_id is not null;

-- Keep the existing role matrix intact, while replacing the support-agent broad
-- ticket access with own/team ticket access.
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

create or replace function private.crm_validate_ticket_team_assignment()
returns trigger language plpgsql set search_path = '' as $$
declare previous_team uuid;
begin
  if tg_op='UPDATE' then previous_team:=old.assigned_team_id; end if;
  if new.assigned_team_id is not null
    and (tg_op='INSERT' or new.assigned_team_id is distinct from previous_team)
    and not private.has_crm_permission(new.organisation_id,'tickets.assign')
    and not private.crm_user_is_team_member(new.organisation_id,new.assigned_team_id) then
    raise exception 'CRM permission to assign cases to this team is required' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_ticket_team_assignment() from public,anon,authenticated;
create trigger crm_tickets_validate_team_assignment
  before insert or update of assigned_team_id on public.crm_tickets
  for each row execute function private.crm_validate_ticket_team_assignment();

create or replace function private.crm_validate_ticket_assignee()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null
    and new.assigned_to is distinct from auth.uid()
    and not private.has_crm_permission(new.organisation_id,'tickets.assign') then
    raise exception 'CRM permission to assign cases to another employee is required' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_ticket_assignee() from public,anon,authenticated;
create trigger crm_tickets_validate_assignee before update of assigned_to on public.crm_tickets
  for each row execute function private.crm_validate_ticket_assignee();

create or replace function private.crm_notify_ticket_team_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor_id uuid;
begin
  if new.assigned_team_id is null or (tg_op='UPDATE' and new.assigned_team_id is not distinct from old.assigned_team_id) then
    return new;
  end if;
  actor_id := coalesce(auth.uid(),new.created_by);
  insert into public.crm_notifications(organisation_id,recipient_user_id,notification_type,title,body,subject_type,subject_id)
  select new.organisation_id,tm.user_id,'crm_tickets.team_assigned','Support case assigned to your team',
    'CASE-'||lpad(new.ticket_number::text,6,'0')||': '||new.subject,'crm_tickets',new.id
  from public.crm_team_members tm
  where tm.organisation_id=new.organisation_id and tm.team_id=new.assigned_team_id and tm.user_id is distinct from actor_id;
  return new;
end $$;
revoke all on function private.crm_notify_ticket_team_assignment() from public,anon,authenticated;
create trigger crm_ticket_team_assignment_notification
  after insert or update of assigned_team_id on public.crm_tickets
  for each row execute function private.crm_notify_ticket_team_assignment();

drop policy "CRM ticket roles read cases" on public.crm_tickets;
create policy "CRM ticket roles read cases" on public.crm_tickets for select to authenticated
  using (private.has_crm_permission(organisation_id,'tickets.view_all')
    or (created_by=(select auth.uid()) and private.has_crm_permission(organisation_id,'tickets.create'))
    or (private.has_crm_permission(organisation_id,'tickets.view_own')
      and private.crm_user_is_team_member(organisation_id,assigned_team_id)));
drop policy "CRM ticket roles update cases" on public.crm_tickets;
create policy "CRM ticket roles update cases" on public.crm_tickets for update to authenticated
  using (private.has_crm_permission(organisation_id,'tickets.edit_all')
    or (created_by=(select auth.uid()) and private.has_crm_permission(organisation_id,'tickets.create'))
    or (private.has_crm_permission(organisation_id,'tickets.edit_own')
      and private.crm_user_is_team_member(organisation_id,assigned_team_id)))
  with check (private.has_crm_permission(organisation_id,'tickets.edit_all')
    or (created_by=(select auth.uid()) and private.has_crm_permission(organisation_id,'tickets.create'))
    or (private.has_crm_permission(organisation_id,'tickets.edit_own')
      and private.crm_user_is_team_member(organisation_id,assigned_team_id)));

drop policy "CRM ticket roles read comments" on public.crm_ticket_comments;
create policy "CRM ticket roles read comments" on public.crm_ticket_comments for select to authenticated
  using (exists(select 1 from public.crm_tickets t where t.organisation_id=crm_ticket_comments.organisation_id
    and t.id=crm_ticket_comments.ticket_id and (private.has_crm_permission(t.organisation_id,'tickets.view_all')
      or (t.created_by=(select auth.uid()) and private.has_crm_permission(t.organisation_id,'tickets.create'))
      or (private.has_crm_permission(t.organisation_id,'tickets.view_own')
        and private.crm_user_is_team_member(t.organisation_id,t.assigned_team_id)))));
drop policy "CRM ticket roles add comments" on public.crm_ticket_comments;
create policy "CRM ticket roles add comments" on public.crm_ticket_comments for insert to authenticated
  with check (author_id=(select auth.uid()) and exists(select 1 from public.crm_tickets t
    where t.organisation_id=crm_ticket_comments.organisation_id and t.id=crm_ticket_comments.ticket_id
      and (private.has_crm_permission(t.organisation_id,'tickets.edit_all')
        or (t.created_by=(select auth.uid()) and private.has_crm_permission(t.organisation_id,'tickets.create'))
        or (private.has_crm_permission(t.organisation_id,'tickets.edit_own')
          and private.crm_user_is_team_member(t.organisation_id,t.assigned_team_id)))));

drop policy "CRM ticket roles read history" on public.crm_ticket_history;
create policy "CRM ticket roles read history" on public.crm_ticket_history for select to authenticated
  using (exists(select 1 from public.crm_tickets t where t.organisation_id=crm_ticket_history.organisation_id
    and t.id=crm_ticket_history.ticket_id and (private.has_crm_permission(t.organisation_id,'tickets.view_all')
      or (t.created_by=(select auth.uid()) and private.has_crm_permission(t.organisation_id,'tickets.create'))
      or (private.has_crm_permission(t.organisation_id,'tickets.view_own')
        and private.crm_user_is_team_member(t.organisation_id,t.assigned_team_id)))));

create or replace function private.crm_track_ticket_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.status in ('resolved','closed') and old.status not in ('resolved','closed') then new.resolved_at := now();
  elsif new.status not in ('resolved','closed') then new.resolved_at := null; end if;
  if old.status is distinct from new.status then
    insert into public.crm_ticket_history(organisation_id,ticket_id,actor_id,field_name,old_value,new_value)
      values(new.organisation_id,new.id,auth.uid(),'status',old.status,new.status);
  end if;
  if old.assigned_to is distinct from new.assigned_to then
    insert into public.crm_ticket_history(organisation_id,ticket_id,actor_id,field_name,old_value,new_value)
      values(new.organisation_id,new.id,auth.uid(),'assigned_to',old.assigned_to::text,new.assigned_to::text);
  end if;
  if old.assigned_team_id is distinct from new.assigned_team_id then
    insert into public.crm_ticket_history(organisation_id,ticket_id,actor_id,field_name,old_value,new_value)
      values(new.organisation_id,new.id,auth.uid(),'assigned_team_id',old.assigned_team_id::text,new.assigned_team_id::text);
  end if;
  return new;
end $$;
