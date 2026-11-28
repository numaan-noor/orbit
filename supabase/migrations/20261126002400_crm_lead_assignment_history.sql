-- Immutable tenant-scoped history for lead employee and team assignments.
create table public.crm_lead_assignment_history (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  lead_id uuid not null,
  assignment_type text not null check (assignment_type in ('employee','team')),
  previous_assignee_id uuid,
  new_assignee_id uuid,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (organisation_id,lead_id) references public.crm_leads(organisation_id,id) on delete cascade,
  check (previous_assignee_id is distinct from new_assignee_id)
);
create index crm_lead_assignment_history_timeline_idx
  on public.crm_lead_assignment_history(organisation_id,lead_id,changed_at desc);
alter table public.crm_lead_assignment_history enable row level security;
revoke all on public.crm_lead_assignment_history from anon,authenticated;
grant select on public.crm_lead_assignment_history to authenticated;
create policy "CRM users view accessible lead assignment history"
  on public.crm_lead_assignment_history for select to authenticated
  using (exists(
    select 1 from public.crm_leads l
    where l.organisation_id=crm_lead_assignment_history.organisation_id
      and l.id=crm_lead_assignment_history.lead_id
      and (private.has_crm_permission(l.organisation_id,'leads.view_all')
        or (private.has_crm_permission(l.organisation_id,'leads.view_own')
          and (l.owner_id=(select auth.uid()) or l.created_by=(select auth.uid())
            or private.crm_user_is_team_member(l.organisation_id,l.assigned_team_id))))
  ));

create or replace function private.crm_record_lead_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor_id uuid;
begin
  actor_id:=coalesce(auth.uid(),new.created_by);
  if tg_op='INSERT' then
    if new.owner_id is not null then
      insert into public.crm_lead_assignment_history(organisation_id,lead_id,assignment_type,new_assignee_id,changed_by)
        values(new.organisation_id,new.id,'employee',new.owner_id,actor_id);
    end if;
    if new.assigned_team_id is not null then
      insert into public.crm_lead_assignment_history(organisation_id,lead_id,assignment_type,new_assignee_id,changed_by)
        values(new.organisation_id,new.id,'team',new.assigned_team_id,actor_id);
    end if;
  else
    if old.owner_id is distinct from new.owner_id then
      insert into public.crm_lead_assignment_history(organisation_id,lead_id,assignment_type,previous_assignee_id,new_assignee_id,changed_by)
        values(new.organisation_id,new.id,'employee',old.owner_id,new.owner_id,actor_id);
    end if;
    if old.assigned_team_id is distinct from new.assigned_team_id then
      insert into public.crm_lead_assignment_history(organisation_id,lead_id,assignment_type,previous_assignee_id,new_assignee_id,changed_by)
        values(new.organisation_id,new.id,'team',old.assigned_team_id,new.assigned_team_id,actor_id);
    end if;
  end if;
  return new;
end $$;
revoke all on function private.crm_record_lead_assignment() from public,anon,authenticated;
create trigger crm_leads_record_assignment
  after insert or update of owner_id,assigned_team_id on public.crm_leads
  for each row execute function private.crm_record_lead_assignment();
