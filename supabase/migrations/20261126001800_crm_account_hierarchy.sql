-- Tenant-safe account parent/child relationships with cycle prevention.
alter table public.crm_accounts add column parent_account_id uuid;
alter table public.crm_accounts add constraint crm_accounts_parent_fk
  foreign key (organisation_id,parent_account_id) references public.crm_accounts(organisation_id,id)
  on delete set null (parent_account_id);
alter table public.crm_accounts add constraint crm_accounts_not_own_parent
  check (parent_account_id is distinct from id);
create index crm_accounts_parent_idx on public.crm_accounts(organisation_id,parent_account_id) where parent_account_id is not null;

create or replace function private.crm_validate_account_hierarchy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_account_id is null then return new; end if;
  if auth.uid() is not null and coalesce(auth.role(),'')<>'service_role'
    and not (private.has_crm_permission(new.organisation_id,'accounts.view_all') or exists(
      select 1 from public.crm_accounts p where p.organisation_id=new.organisation_id and p.id=new.parent_account_id
        and private.has_crm_permission(p.organisation_id,'accounts.view_own')
        and (p.owner_id=auth.uid() or p.created_by=auth.uid() or private.crm_user_is_team_member(p.organisation_id,p.assigned_team_id))
    )) then
    raise exception 'Parent account is not accessible to the current CRM user' using errcode='42501';
  end if;
  if new.parent_account_id=new.id then raise exception 'An account cannot be its own parent' using errcode='23514'; end if;
  if exists(
    with recursive ancestors(id,parent_account_id,path) as (
      select a.id,a.parent_account_id,array[a.id] from public.crm_accounts a
      where a.organisation_id=new.organisation_id and a.id=new.parent_account_id
      union all
      select a.id,a.parent_account_id,p.path||a.id
      from public.crm_accounts a join ancestors p on a.organisation_id=new.organisation_id and a.id=p.parent_account_id
      where a.id<>all(p.path)
    ) select 1 from ancestors where id=new.id
  ) then raise exception 'Account hierarchy cannot contain a cycle' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function private.crm_validate_account_hierarchy() from public,anon,authenticated;
create trigger crm_accounts_validate_hierarchy before insert or update of parent_account_id on public.crm_accounts
  for each row execute function private.crm_validate_account_hierarchy();
