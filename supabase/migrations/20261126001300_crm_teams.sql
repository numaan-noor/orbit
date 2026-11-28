-- Tenant-owned CRM teams and memberships. Team assignments are groundwork for later
-- territory and team-scoped record access; current record ownership policies remain intact.
create table public.crm_teams (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  leader_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,name),
  foreign key (organisation_id,leader_id) references public.organisation_memberships(organisation_id,user_id) on delete set null (leader_id)
);
create index crm_teams_org_idx on public.crm_teams(organisation_id,name);

create table public.crm_team_members (
  organisation_id uuid not null,
  team_id uuid not null,
  user_id uuid not null,
  added_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (organisation_id,team_id,user_id),
  foreign key (organisation_id,team_id) references public.crm_teams(organisation_id,id) on delete cascade,
  foreign key (organisation_id,user_id) references public.organisation_memberships(organisation_id,user_id) on delete cascade
);
create index crm_team_members_user_idx on public.crm_team_members(organisation_id,user_id);

alter table public.crm_teams enable row level security;
alter table public.crm_team_members enable row level security;
revoke all on public.crm_teams,public.crm_team_members from anon,authenticated;
grant select,insert,update,delete on public.crm_teams to authenticated;
grant select,insert,delete on public.crm_team_members to authenticated;

create or replace function private.can_manage_crm_teams(target_organisation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_organisation_admin(target_organisation_id) or exists (
    select 1 from public.crm_membership_roles r
    where r.organisation_id=target_organisation_id and r.user_id=auth.uid()
      and r.role in ('crm_admin','sales_manager')
  )
$$;
revoke all on function private.can_manage_crm_teams(uuid) from public,anon;
grant execute on function private.can_manage_crm_teams(uuid) to authenticated;

drop policy "Members and authorised CRM admins view organisation team" on public.organisation_memberships;
create policy "Members and CRM managers view organisation team" on public.organisation_memberships for select to authenticated
  using (user_id=(select auth.uid()) or private.is_organisation_admin(organisation_id)
    or private.has_crm_permission(organisation_id,'users.manage') or private.can_manage_crm_teams(organisation_id));

create policy "CRM members view teams" on public.crm_teams for select to authenticated
  using (private.is_organisation_member(organisation_id));
create policy "CRM managers create teams" on public.crm_teams for insert to authenticated
  with check (private.can_manage_crm_teams(organisation_id) and created_by=(select auth.uid()));
create policy "CRM managers update teams" on public.crm_teams for update to authenticated
  using (private.can_manage_crm_teams(organisation_id)) with check (private.can_manage_crm_teams(organisation_id));
create policy "CRM managers delete teams" on public.crm_teams for delete to authenticated
  using (private.can_manage_crm_teams(organisation_id));
create policy "CRM members view team membership" on public.crm_team_members for select to authenticated
  using (private.is_organisation_member(organisation_id));
create policy "CRM managers add team membership" on public.crm_team_members for insert to authenticated
  with check (private.can_manage_crm_teams(organisation_id) and added_by=(select auth.uid()));
create policy "CRM managers remove team membership" on public.crm_team_members for delete to authenticated
  using (private.can_manage_crm_teams(organisation_id));

create trigger crm_teams_touch_audit before insert or update or delete on public.crm_teams
  for each row execute function private.crm_touch_and_audit();
