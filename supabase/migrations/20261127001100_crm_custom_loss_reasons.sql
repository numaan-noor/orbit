-- Organisation-managed loss reason suggestions for sales opportunities.
create table public.crm_loss_reasons (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 2 and 80),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organisation_id,id)
);
create unique index crm_loss_reasons_label_idx
  on public.crm_loss_reasons(organisation_id,lower(label));
create index crm_loss_reasons_active_idx
  on public.crm_loss_reasons(organisation_id,label) where is_active;

alter table public.crm_loss_reasons enable row level security;
revoke all on public.crm_loss_reasons from anon,authenticated;
grant select,insert,update on public.crm_loss_reasons to authenticated;
create policy "Organisation members read CRM loss reasons" on public.crm_loss_reasons
  for select to authenticated using (private.is_organisation_member(organisation_id));
create policy "CRM admins create loss reasons" on public.crm_loss_reasons
  for insert to authenticated with check (
    created_by=(select auth.uid())
    and private.has_crm_permission(organisation_id,'pipelines.manage')
  );
create policy "CRM admins update loss reasons" on public.crm_loss_reasons
  for update to authenticated using (
    private.has_crm_permission(organisation_id,'pipelines.manage')
  ) with check (
    private.has_crm_permission(organisation_id,'pipelines.manage')
  );

create or replace function private.crm_protect_loss_reason()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organisation_id is distinct from old.organisation_id
      or new.created_by is distinct from old.created_by then
    raise exception 'Loss reason organisation and creator cannot be changed' using errcode='42501';
  end if;
  return new;
end
$$;
revoke all on function private.crm_protect_loss_reason() from public,anon,authenticated;
create trigger crm_loss_reasons_protect
  before update on public.crm_loss_reasons
  for each row execute function private.crm_protect_loss_reason();
