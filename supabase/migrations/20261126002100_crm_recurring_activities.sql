-- Recurring CRM tasks generate the next occurrence atomically when completed.
alter table public.crm_activities
  add column recurrence_frequency text not null default 'none'
    check (recurrence_frequency in ('none','daily','weekly','monthly')),
  add column recurrence_end_at timestamptz,
  add column recurrence_series_id uuid not null default gen_random_uuid(),
  add column recurrence_index integer not null default 0 check (recurrence_index >= 0),
  add constraint crm_activities_recurrence_valid check (
    (recurrence_frequency='none' and recurrence_end_at is null)
    or (recurrence_frequency<>'none' and activity_type in ('task','reminder') and due_at is not null
      and (recurrence_end_at is null or recurrence_end_at>due_at))
  ),
  add constraint crm_activities_recurrence_occurrence_unique
    unique (organisation_id,recurrence_series_id,recurrence_index);

create or replace function private.crm_create_next_recurring_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare next_due timestamptz; interval_value interval;
begin
  if old.completed_at is not null or new.completed_at is null or new.recurrence_frequency='none' then
    return new;
  end if;
  interval_value:=case new.recurrence_frequency
    when 'daily' then interval '1 day'
    when 'weekly' then interval '1 week'
    when 'monthly' then interval '1 month'
  end;
  next_due:=greatest(new.due_at,new.completed_at)+interval_value;
  if new.recurrence_end_at is not null and next_due>new.recurrence_end_at then return new; end if;
  insert into public.crm_activities(
    organisation_id,activity_type,subject,body,starts_at,due_at,priority,lead_id,contact_id,account_id,
    opportunity_id,assigned_to,created_by,recurrence_frequency,recurrence_end_at,recurrence_series_id,recurrence_index
  ) values (
    new.organisation_id,new.activity_type,new.subject,new.body,
    case when new.starts_at is null then null else greatest(new.starts_at,new.completed_at)+interval_value end,
    next_due,new.priority,new.lead_id,new.contact_id,new.account_id,new.opportunity_id,new.assigned_to,new.created_by,
    new.recurrence_frequency,new.recurrence_end_at,new.recurrence_series_id,new.recurrence_index+1
  ) on conflict (organisation_id,recurrence_series_id,recurrence_index) do nothing;
  return new;
end $$;
revoke all on function private.crm_create_next_recurring_activity() from public,anon,authenticated;
create trigger crm_activities_create_next_occurrence
  after update of completed_at on public.crm_activities
  for each row execute function private.crm_create_next_recurring_activity();
