-- CRM users with lead assignment authority need member IDs for assignment controls.
drop policy "Members and CRM managers view organisation team" on public.organisation_memberships;
create policy "Members and authorised CRM assigners view organisation team"
  on public.organisation_memberships for select to authenticated
  using (user_id=(select auth.uid())
    or private.is_organisation_admin(organisation_id)
    or private.has_crm_permission(organisation_id,'users.manage')
    or private.can_manage_crm_teams(organisation_id)
    or private.has_crm_permission(organisation_id,'leads.assign'));

create or replace function private.crm_notify_lead_team_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor_id uuid; lead_name text;
begin
  if new.assigned_team_id is null or (tg_op='UPDATE' and new.assigned_team_id is not distinct from old.assigned_team_id) then
    return new;
  end if;
  actor_id:=coalesce(auth.uid(),new.created_by);
  lead_name:=concat_ws(' ',new.first_name,new.last_name);
  insert into public.crm_notifications(organisation_id,recipient_user_id,notification_type,title,body,subject_type,subject_id)
  select new.organisation_id,tm.user_id,'crm_leads.team_assigned','Lead assigned to your team',lead_name,'crm_leads',new.id
  from public.crm_team_members tm
  where tm.organisation_id=new.organisation_id and tm.team_id=new.assigned_team_id and tm.user_id is distinct from actor_id;
  return new;
end $$;
revoke all on function private.crm_notify_lead_team_assignment() from public,anon,authenticated;
create trigger crm_lead_team_assignment_notification
  after insert or update of assigned_team_id on public.crm_leads
  for each row execute function private.crm_notify_lead_team_assignment();
