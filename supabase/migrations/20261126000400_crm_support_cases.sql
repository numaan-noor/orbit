-- Tenant-scoped support cases and agent/customer-facing conversation foundation.
create table public.crm_tickets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  ticket_number bigint generated always as identity,
  subject text not null check (char_length(btrim(subject)) between 3 and 180),
  description text not null default '' check (char_length(description) <= 20000),
  status text not null default 'open' check (status in ('open','in_progress','waiting_customer','escalated','resolved','closed')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  category text not null default 'general' check (char_length(btrim(category)) between 1 and 80),
  contact_id uuid,
  account_id uuid,
  assigned_to uuid,
  due_at timestamptz,
  first_response_at timestamptz,
  resolved_at timestamptz,
  resolution text not null default '' check (char_length(resolution) <= 10000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,ticket_number),
  foreign key (organisation_id,contact_id) references public.crm_contacts(organisation_id,id) on delete set null (contact_id),
  foreign key (organisation_id,account_id) references public.crm_accounts(organisation_id,id) on delete set null (account_id),
  foreign key (organisation_id,assigned_to) references public.organisation_memberships(organisation_id,user_id) on delete set null (assigned_to),
  check (resolved_at is null or status in ('resolved','closed'))
);
create index crm_tickets_queue_idx on public.crm_tickets(organisation_id,status,priority,created_at desc);
create index crm_tickets_assignee_idx on public.crm_tickets(organisation_id,assigned_to,status,due_at);
alter table public.crm_tickets enable row level security;
revoke all on public.crm_tickets from anon,authenticated;
grant select,insert,update on public.crm_tickets to authenticated;
create policy "CRM ticket roles read cases" on public.crm_tickets for select to authenticated
  using (private.has_crm_permission(organisation_id,'tickets.view_all') or (created_by=(select auth.uid()) and private.has_crm_permission(organisation_id,'tickets.create')));
create policy "CRM ticket roles create cases" on public.crm_tickets for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'tickets.create') and created_by=(select auth.uid()) and (assigned_to is null or assigned_to=(select auth.uid()) or private.has_crm_permission(organisation_id,'tickets.assign'))
    and (contact_id is null or private.has_crm_permission(organisation_id,'contacts.view_all') or exists(select 1 from public.crm_contacts c where c.organisation_id=crm_tickets.organisation_id and c.id=crm_tickets.contact_id))
    and (account_id is null or private.has_crm_permission(organisation_id,'accounts.view_all') or exists(select 1 from public.crm_accounts a where a.organisation_id=crm_tickets.organisation_id and a.id=crm_tickets.account_id)));
create policy "CRM ticket roles update cases" on public.crm_tickets for update to authenticated
  using (private.has_crm_permission(organisation_id,'tickets.edit_all') or (created_by=(select auth.uid()) and private.has_crm_permission(organisation_id,'tickets.create')))
  with check (private.has_crm_permission(organisation_id,'tickets.edit_all') or (created_by=(select auth.uid()) and private.has_crm_permission(organisation_id,'tickets.create')));

create table public.crm_ticket_comments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  ticket_id uuid not null,
  author_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  is_internal boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (organisation_id,ticket_id) references public.crm_tickets(organisation_id,id) on delete cascade
);
create index crm_ticket_comments_timeline_idx on public.crm_ticket_comments(organisation_id,ticket_id,created_at);
alter table public.crm_ticket_comments enable row level security;
revoke all on public.crm_ticket_comments from anon,authenticated;
grant select,insert on public.crm_ticket_comments to authenticated;
create policy "CRM ticket roles read comments" on public.crm_ticket_comments for select to authenticated
  using (private.has_crm_permission(organisation_id,'tickets.view_all') or (author_id=(select auth.uid()) and exists(select 1 from public.crm_tickets t where t.organisation_id=crm_ticket_comments.organisation_id and t.id=crm_ticket_comments.ticket_id and t.created_by=(select auth.uid()))));
create policy "CRM ticket roles add comments" on public.crm_ticket_comments for insert to authenticated
  with check (author_id=(select auth.uid()) and (private.has_crm_permission(organisation_id,'tickets.edit_all') or private.has_crm_permission(organisation_id,'tickets.create'))
    and exists(select 1 from public.crm_tickets t where t.organisation_id=crm_ticket_comments.organisation_id and t.id=crm_ticket_comments.ticket_id));

create or replace function private.crm_mark_ticket_response()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.crm_tickets set first_response_at=coalesce(first_response_at,now())
    where organisation_id=new.organisation_id and id=new.ticket_id;
  return new;
end $$;
revoke all on function private.crm_mark_ticket_response() from public,anon,authenticated;
create trigger crm_ticket_first_response after insert on public.crm_ticket_comments
  for each row execute function private.crm_mark_ticket_response();

create table public.crm_ticket_history (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  ticket_id uuid not null,
  actor_id uuid references auth.users(id) on delete set null,
  field_name text not null,
  old_value text,
  new_value text,
  changed_at timestamptz not null default now(),
  foreign key (organisation_id,ticket_id) references public.crm_tickets(organisation_id,id) on delete cascade
);
alter table public.crm_ticket_history enable row level security;
revoke all on public.crm_ticket_history from anon,authenticated;
grant select on public.crm_ticket_history to authenticated;
create policy "CRM ticket roles read history" on public.crm_ticket_history for select to authenticated
  using (private.has_crm_permission(organisation_id,'tickets.view_all'));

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
  return new;
end $$;
revoke all on function private.crm_track_ticket_changes() from public,anon,authenticated;
create trigger crm_ticket_track_changes before update on public.crm_tickets for each row execute function private.crm_track_ticket_changes();
create trigger crm_ticket_audit before insert or update or delete on public.crm_tickets for each row execute function private.crm_touch_and_audit();
