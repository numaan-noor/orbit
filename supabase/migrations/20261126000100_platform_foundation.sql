-- ORBIT platform foundation: tenant organisations, memberships, platform roles and audit events.
-- PostgreSQL provides gen_random_uuid() natively.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 60),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.organisation_memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'employee')),
  created_at timestamptz not null default now(),
  unique (organisation_id, user_id)
);
create index organisation_memberships_user_idx on public.organisation_memberships(user_id, organisation_id);

-- Platform staff are managed out of band; tenant owners cannot grant platform access.
create table public.platform_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('platform_admin', 'platform_support')),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (char_length(event_type) between 1 and 120),
  subject_type text not null check (char_length(subject_type) between 1 and 80),
  subject_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_organisation_created_idx on public.audit_log(organisation_id, created_at desc);

create or replace function private.is_organisation_member(target_organisation_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organisation_memberships m
    where m.organisation_id = target_organisation_id and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_organisation_admin(target_organisation_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organisation_memberships m
    where m.organisation_id = target_organisation_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  );
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_memberships p
    where p.user_id = (select auth.uid()) and p.role = 'platform_admin'
  );
$$;

revoke all on function private.is_organisation_member(uuid) from public, anon;
revoke all on function private.is_organisation_admin(uuid) from public, anon;
revoke all on function private.is_platform_admin() from public, anon;
grant execute on function private.is_organisation_member(uuid) to authenticated;
grant execute on function private.is_organisation_admin(uuid) to authenticated;
grant execute on function private.is_platform_admin() to authenticated;

alter table public.organisations enable row level security;
alter table public.organisation_memberships enable row level security;
alter table public.platform_memberships enable row level security;
alter table public.audit_log enable row level security;

create policy "Organisation members can view their organisations"
  on public.organisations for select to authenticated
  using (private.is_organisation_member(id));

create policy "Members can view their own membership and admins can view their team"
  on public.organisation_memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.is_organisation_admin(organisation_id));

create policy "Users can view their own platform membership"
  on public.platform_memberships for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Organisation admins can view their audit log"
  on public.audit_log for select to authenticated
  using (
    (organisation_id is not null and private.is_organisation_admin(organisation_id))
    or private.is_platform_admin()
  );

-- No direct client inserts/updates/deletes are granted for these foundational tables.
revoke all on public.organisations, public.organisation_memberships,
  public.platform_memberships, public.audit_log from anon, authenticated;
grant select on public.organisations, public.organisation_memberships,
  public.platform_memberships, public.audit_log to authenticated;

create or replace function public.create_organisation(organisation_name text, organisation_slug text)
returns public.organisations
language plpgsql security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  created_organisation public.organisations;
  normalized_slug text := lower(btrim(organisation_slug));
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if char_length(btrim(organisation_name)) not between 2 and 120 then
    raise exception 'Organisation name must be between 2 and 120 characters' using errcode = '22023';
  end if;
  if char_length(normalized_slug) not between 2 and 60
    or normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Use 2-60 lowercase letters, numbers, and single hyphens in the URL name' using errcode = '22023';
  end if;

  insert into public.organisations(name, slug, created_by)
  values (btrim(organisation_name), normalized_slug, current_user_id)
  returning * into created_organisation;

  insert into public.organisation_memberships(organisation_id, user_id, role)
  values (created_organisation.id, current_user_id, 'owner');

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values (created_organisation.id, current_user_id, 'organisation.created', 'organisation', created_organisation.id);

  return created_organisation;
end;
$$;
revoke all on function public.create_organisation(text, text) from public, anon;
grant execute on function public.create_organisation(text, text) to authenticated;
