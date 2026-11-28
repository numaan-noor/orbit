-- In-app notifications are addressed to one organisation member and keep event text snapshots.
create table public.crm_notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  recipient_user_id uuid not null,
  notification_type text not null check (char_length(notification_type) between 1 and 80),
  title text not null check (char_length(title) between 1 and 180),
  body text not null default '' check (char_length(body) <= 1000),
  subject_type text not null check (char_length(subject_type) between 1 and 80),
  subject_id uuid not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (organisation_id,recipient_user_id) references public.organisation_memberships(organisation_id,user_id) on delete cascade
);
create index crm_notifications_unread_idx on public.crm_notifications(organisation_id,recipient_user_id,created_at desc) where read_at is null;
create index crm_notifications_history_idx on public.crm_notifications(organisation_id,recipient_user_id,created_at desc);
alter table public.crm_notifications enable row level security;
revoke all on public.crm_notifications from anon,authenticated;
grant select on public.crm_notifications to authenticated;
create policy "Users view own organisation notifications" on public.crm_notifications for select to authenticated
  using (recipient_user_id=(select auth.uid()) and private.is_organisation_member(organisation_id));

create or replace function private.crm_create_assignment_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
declare new_row jsonb; old_row jsonb; actor_id uuid; recipient_id uuid; subject_label text; subject_key text; event_title text; event_body text; previous_stage text; current_stage text;
begin
  new_row := to_jsonb(new);
  if tg_op='UPDATE' then old_row := to_jsonb(old); end if;
  actor_id := coalesce(auth.uid(),nullif(new_row->>'created_by','')::uuid);
  subject_key := (new_row->>'id')::uuid::text;
  subject_label := case tg_table_name
    when 'crm_leads' then concat_ws(' ',new_row->>'first_name',new_row->>'last_name')
    when 'crm_opportunities' then coalesce(new_row->>'title','Opportunity')
    when 'crm_activities' then coalesce(new_row->>'subject','Activity')
    when 'crm_tickets' then coalesce(new_row->>'subject','Support case')
    else 'CRM record' end;
  if tg_table_name in ('crm_leads','crm_opportunities') then recipient_id := nullif(new_row->>'owner_id','')::uuid;
  else recipient_id := nullif(new_row->>'assigned_to','')::uuid; end if;
  if recipient_id is not null and recipient_id is distinct from actor_id and (
      tg_op='INSERT' or old_row->>(case when tg_table_name in ('crm_leads','crm_opportunities') then 'owner_id' else 'assigned_to' end) is distinct from new_row->>(case when tg_table_name in ('crm_leads','crm_opportunities') then 'owner_id' else 'assigned_to' end)
    ) then
    event_title := case tg_table_name
      when 'crm_leads' then 'Lead assigned to you'
      when 'crm_opportunities' then 'Opportunity assigned to you'
      when 'crm_activities' then 'Activity assigned to you'
      else 'Support case assigned to you' end;
    insert into public.crm_notifications(organisation_id,recipient_user_id,notification_type,title,body,subject_type,subject_id)
    values((new_row->>'organisation_id')::uuid,recipient_id,tg_table_name||'.assigned',event_title,subject_label,tg_table_name,(new_row->>'id')::uuid);
  end if;
  if tg_table_name='crm_opportunities' and tg_op='UPDATE' and old_row->>'stage_id' is distinct from new_row->>'stage_id' then
    recipient_id := nullif(new_row->>'owner_id','')::uuid;
    if recipient_id is null or recipient_id=actor_id then recipient_id := nullif(new_row->>'created_by','')::uuid; end if;
    if recipient_id is not null and recipient_id is distinct from actor_id then
      select name into previous_stage from public.crm_pipeline_stages where organisation_id=(new_row->>'organisation_id')::uuid and id=(old_row->>'stage_id')::uuid;
      select name into current_stage from public.crm_pipeline_stages where organisation_id=(new_row->>'organisation_id')::uuid and id=(new_row->>'stage_id')::uuid;
      insert into public.crm_notifications(organisation_id,recipient_user_id,notification_type,title,body,subject_type,subject_id)
      values((new_row->>'organisation_id')::uuid,recipient_id,'opportunity.stage_changed','Deal stage changed',subject_label||': '||coalesce(previous_stage,'Unknown')||' → '||coalesce(current_stage,'Unknown'),'crm_opportunities',(new_row->>'id')::uuid);
    end if;
  end if;
  return new;
end $$;
revoke all on function private.crm_create_assignment_notification() from public,anon,authenticated;
create trigger crm_lead_assignment_notification after insert or update of owner_id on public.crm_leads
  for each row execute function private.crm_create_assignment_notification();
create trigger crm_opportunity_assignment_notification after insert or update of owner_id,stage_id on public.crm_opportunities
  for each row execute function private.crm_create_assignment_notification();
create trigger crm_activity_assignment_notification after insert or update of assigned_to on public.crm_activities
  for each row execute function private.crm_create_assignment_notification();
create trigger crm_ticket_assignment_notification after insert or update of assigned_to on public.crm_tickets
  for each row execute function private.crm_create_assignment_notification();

create or replace function public.crm_mark_notification_read(target_organisation_id uuid,target_notification_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if not private.is_organisation_member(target_organisation_id) then raise exception 'Organisation membership required' using errcode='42501'; end if;
  update public.crm_notifications set read_at=coalesce(read_at,now())
  where organisation_id=target_organisation_id and id=target_notification_id and recipient_user_id=auth.uid();
  get diagnostics affected = row_count;
  return affected=1;
end $$;
revoke all on function public.crm_mark_notification_read(uuid,uuid) from public,anon;
grant execute on function public.crm_mark_notification_read(uuid,uuid) to authenticated;
