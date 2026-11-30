-- Platform subscription plans, configurable entitlements, organisation subscriptions,
-- application activation controls, member/invitation management, and separated platform/tenant audit RPCs.

-- ============================================================================
-- 1. Platform plans & configurable entitlements (data-driven, never hardcoded)
-- ============================================================================

create table if not exists public.platform_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9]+(_[a-z0-9]+)*$' and char_length(code) between 2 and 40),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  monthly_price_cents integer not null default 0 check (monthly_price_cents >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  entitlements jsonb not null default '{}'::jsonb check (jsonb_typeof(entitlements) = 'object'),
  is_active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists platform_plans_single_default_idx
  on public.platform_plans (is_default) where is_default;

drop trigger if exists platform_plans_touch_updated_at on public.platform_plans;
create trigger platform_plans_touch_updated_at
  before update on public.platform_plans
  for each row execute function private.touch_updated_at();

alter table public.platform_plans enable row level security;
revoke all on public.platform_plans from public, anon, authenticated;
grant select on public.platform_plans to authenticated;

drop policy if exists "Authenticated users view active plans and platform admins view all" on public.platform_plans;
create policy "Authenticated users view active plans and platform admins view all"
  on public.platform_plans for select to authenticated
  using (is_active or private.is_platform_admin());

-- Seed configurable baseline plan rows as database data (editable by platform_admin).
insert into public.platform_plans (code, name, description, monthly_price_cents, currency, entitlements, is_active, is_default)
values
  (
    'foundation',
    'Foundation',
    'Core multi-tenant workspace with Travel operations and essential CRM.',
    0,
    'INR',
    '{"applications":["travel","crm"],"max_members":15,"travel_bookings":true,"travel_suppliers":true,"crm_automation":true,"custom_fields":true}'::jsonb,
    true,
    true
  ),
  (
    'scale',
    'Scale',
    'Expanded team capacity and full suite application entitlements.',
    4900,
    'INR',
    '{"applications":["travel","crm"],"max_members":100,"travel_bookings":true,"travel_suppliers":true,"crm_automation":true,"custom_fields":true}'::jsonb,
    true,
    false
  )
on conflict (code) do nothing;

-- ============================================================================
-- 2. Organisation subscriptions & entitlement evaluation
-- ============================================================================

create table if not exists public.organisation_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null unique references public.organisations(id) on delete cascade,
  plan_id uuid not null references public.platform_plans(id) on delete restrict,
  status text not null default 'active' check (status in ('trialing', 'active', 'past_due', 'suspended', 'cancelled')),
  billing_provider text not null default 'manual' check (billing_provider in ('manual', 'external_pending', 'stripe')),
  external_customer_ref text check (external_customer_ref is null or char_length(external_customer_ref) <= 160),
  external_subscription_ref text check (external_subscription_ref is null or char_length(external_subscription_ref) <= 160),
  entitlement_overrides jsonb not null default '{}'::jsonb check (jsonb_typeof(entitlement_overrides) = 'object'),
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists organisation_subscriptions_plan_idx
  on public.organisation_subscriptions(plan_id, status);

drop trigger if exists organisation_subscriptions_touch_updated_at on public.organisation_subscriptions;
create trigger organisation_subscriptions_touch_updated_at
  before update on public.organisation_subscriptions
  for each row execute function private.touch_updated_at();

alter table public.organisation_subscriptions enable row level security;
revoke all on public.organisation_subscriptions from public, anon, authenticated;
grant select on public.organisation_subscriptions to authenticated;

drop policy if exists "Members and platform admins read organisation subscriptions" on public.organisation_subscriptions;
create policy "Members and platform admins read organisation subscriptions"
  on public.organisation_subscriptions for select to authenticated
  using (private.is_organisation_member(organisation_id) or private.is_platform_admin());

create or replace function private.provision_organisation_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  default_plan_id uuid;
begin
  select p.id into default_plan_id
  from public.platform_plans p
  where p.is_active and p.is_default
  order by p.created_at asc
  limit 1;

  if default_plan_id is null then
    select p.id into default_plan_id
    from public.platform_plans p
    where p.is_active
    order by p.created_at asc
    limit 1;
  end if;

  if default_plan_id is not null then
    insert into public.organisation_subscriptions (organisation_id, plan_id, status, billing_provider, updated_by)
    values (new.id, default_plan_id, 'active', 'manual', new.created_by)
    on conflict (organisation_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.provision_organisation_subscription() from public, anon, authenticated;

drop trigger if exists organisations_provision_subscription on public.organisations;
create trigger organisations_provision_subscription
  after insert on public.organisations
  for each row execute function private.provision_organisation_subscription();

-- Backfill subscriptions for any pre-existing organisations.
insert into public.organisation_subscriptions (organisation_id, plan_id, status, billing_provider, updated_by)
select
  o.id,
  (
    select p.id from public.platform_plans p
    where p.is_active
    order by p.is_default desc, p.created_at asc
    limit 1
  ),
  'active',
  'manual',
  o.created_by
from public.organisations o
where exists (select 1 from public.platform_plans p where p.is_active)
on conflict (organisation_id) do nothing;

create or replace function private.organisation_effective_entitlements(target_organisation_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.id is null or s.status not in ('trialing', 'active', 'past_due') then '{}'::jsonb
    else coalesce(p.entitlements, '{}'::jsonb) || coalesce(s.entitlement_overrides, '{}'::jsonb)
  end
  from public.organisation_subscriptions s
  join public.platform_plans p on p.id = s.plan_id
  where s.organisation_id = target_organisation_id;
$$;
revoke all on function private.organisation_effective_entitlements(uuid) from public, anon;
grant execute on function private.organisation_effective_entitlements(uuid) to authenticated;

create or replace function private.organisation_has_entitlement(
  target_organisation_id uuid,
  entitlement_key text,
  expected_item text default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  entitlements jsonb;
  raw_val jsonb;
begin
  select private.organisation_effective_entitlements(target_organisation_id) into entitlements;
  if entitlements is null or entitlements = '{}'::jsonb then
    return false;
  end if;
  raw_val := entitlements -> entitlement_key;
  if raw_val is null then
    return false;
  end if;
  if jsonb_typeof(raw_val) = 'boolean' then
    return (raw_val #>> '{}')::boolean;
  end if;
  if jsonb_typeof(raw_val) = 'array' and expected_item is not null then
    return raw_val @> jsonb_build_array(expected_item);
  end if;
  if jsonb_typeof(raw_val) = 'number' then
    return (raw_val #>> '{}')::numeric > 0;
  end if;
  return false;
end;
$$;
revoke all on function private.organisation_has_entitlement(uuid, text, text) from public, anon;
grant execute on function private.organisation_has_entitlement(uuid, text, text) to authenticated;

create or replace function public.get_organisation_entitlements(target_organisation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sub_row record;
begin
  if auth.uid() is null
    or (not private.is_organisation_member(target_organisation_id) and not private.is_platform_admin()) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;

  select
    s.id as subscription_id,
    s.organisation_id,
    s.status,
    s.billing_provider,
    s.current_period_start,
    s.current_period_end,
    s.entitlement_overrides,
    p.id as plan_id,
    p.code as plan_code,
    p.name as plan_name,
    p.description as plan_description,
    p.monthly_price_cents,
    p.currency,
    p.entitlements as plan_entitlements,
    private.organisation_effective_entitlements(target_organisation_id) as effective_entitlements
  into sub_row
  from public.organisation_subscriptions s
  join public.platform_plans p on p.id = s.plan_id
  where s.organisation_id = target_organisation_id;

  if not found then
    return jsonb_build_object(
      'organisation_id', target_organisation_id,
      'status', 'none',
      'effective_entitlements', '{}'::jsonb
    );
  end if;

  return to_jsonb(sub_row);
end;
$$;
revoke all on function public.get_organisation_entitlements(uuid) from public, anon;
grant execute on function public.get_organisation_entitlements(uuid) to authenticated;

-- ============================================================================
-- 3. Application catalogue visibility & entitlement-gated activation controls
-- ============================================================================

drop policy if exists "Authenticated users can view available applications" on public.applications;
create policy "Authenticated users view available applications and platform admins view all"
  on public.applications for select to authenticated
  using (is_available or private.is_platform_admin());

create or replace function public.set_organisation_application_status(
  target_organisation_id uuid,
  target_application_id uuid,
  next_status text
)
returns public.organisation_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  app_row public.applications;
  sub_status text;
  result_row public.organisation_applications;
begin
  if actor_id is null
    or (not private.is_organisation_admin(target_organisation_id) and not private.is_platform_admin()) then
    raise exception 'Organisation administrator or platform administrator permission required' using errcode = '42501';
  end if;
  if next_status not in ('active', 'suspended') then
    raise exception 'Application status must be active or suspended' using errcode = '22023';
  end if;

  select * into app_row from public.applications where id = target_application_id;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  if next_status = 'active' then
    if not app_row.is_available and not private.is_platform_admin() then
      raise exception 'This application is currently unavailable in the catalogue' using errcode = '42501';
    end if;
    select s.status into sub_status
    from public.organisation_subscriptions s
    where s.organisation_id = target_organisation_id;
    if sub_status is null or sub_status not in ('trialing', 'active', 'past_due') then
      raise exception 'An active organisation subscription is required to enable applications' using errcode = '42501';
    end if;
    if not private.organisation_has_entitlement(target_organisation_id, 'applications', app_row.slug) then
      raise exception 'Current subscription plan does not include the % application', app_row.name using errcode = '42501';
    end if;
  end if;

  insert into public.organisation_applications (organisation_id, application_id, status, activated_by)
  values (target_organisation_id, target_application_id, next_status, actor_id)
  on conflict (organisation_id, application_id) do update
    set status = excluded.status,
        activated_by = excluded.activated_by,
        activated_at = now()
  returning * into result_row;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    case when next_status = 'active' then 'application.activated' else 'application.suspended' end,
    'application',
    target_application_id,
    jsonb_build_object('slug', app_row.slug, 'status', next_status)
  );

  return result_row;
end;
$$;
revoke all on function public.set_organisation_application_status(uuid, uuid, text) from public, anon;
grant execute on function public.set_organisation_application_status(uuid, uuid, text) to authenticated;

-- ============================================================================
-- 4. Organisation members, roles, invitations & tenant audit log RPCs
-- ============================================================================

create table if not exists public.organisation_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  email text not null check (
    char_length(email) between 3 and 254
    and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  role text not null check (role in ('owner', 'admin', 'employee')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invite_token uuid not null unique default gen_random_uuid(),
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists organisation_invitations_pending_email_idx
  on public.organisation_invitations (organisation_id, lower(email))
  where status = 'pending';
create index if not exists organisation_invitations_org_idx
  on public.organisation_invitations (organisation_id, created_at desc);

drop trigger if exists organisation_invitations_touch_updated_at on public.organisation_invitations;
create trigger organisation_invitations_touch_updated_at
  before update on public.organisation_invitations
  for each row execute function private.touch_updated_at();

alter table public.organisation_invitations enable row level security;
revoke all on public.organisation_invitations from public, anon, authenticated;
grant select on public.organisation_invitations to authenticated;

drop policy if exists "Admins view org invitations and invitees view own pending invitations" on public.organisation_invitations;
create policy "Admins view org invitations and invitees view own pending invitations"
  on public.organisation_invitations for select to authenticated
  using (
    private.is_organisation_admin(organisation_id)
    or (
      status = 'pending'
      and expires_at > now()
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

create or replace function public.list_organisation_members(target_organisation_id uuid)
returns table (
  user_id uuid,
  email text,
  full_name text,
  role text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;

  return query
  select
    m.user_id,
    u.email::text,
    coalesce(u.raw_user_meta_data ->> 'full_name', '')::text,
    m.role,
    m.created_at
  from public.organisation_memberships m
  join auth.users u on u.id = m.user_id
  where m.organisation_id = target_organisation_id
  order by
    case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,
    m.created_at asc;
end;
$$;
revoke all on function public.list_organisation_members(uuid) from public, anon;
grant execute on function public.list_organisation_members(uuid) to authenticated;

create or replace function public.create_organisation_invitation(
  target_organisation_id uuid,
  invite_email text,
  target_role text default 'employee'
)
returns public.organisation_invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  clean_email text := lower(btrim(coalesce(invite_email, '')));
  max_members integer;
  occupied_seats integer;
  created_invite public.organisation_invitations;
begin
  if actor_id is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;
  if target_role not in ('owner', 'admin', 'employee') then
    raise exception 'Choose owner, admin or employee role' using errcode = '22023';
  end if;
  select m.role into actor_role
  from public.organisation_memberships m
  where m.organisation_id = target_organisation_id and m.user_id = actor_id;
  if target_role = 'owner' and actor_role is distinct from 'owner' then
    raise exception 'Only an organisation owner can invite another owner' using errcode = '42501';
  end if;
  if char_length(clean_email) not between 3 and 254
    or clean_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address to invite' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.organisation_memberships m
    join auth.users u on u.id = m.user_id
    where m.organisation_id = target_organisation_id and lower(u.email) = clean_email
  ) then
    raise exception 'This user is already a member of the organisation' using errcode = '23505';
  end if;

  select nullif(private.organisation_effective_entitlements(target_organisation_id) ->> 'max_members', '')::integer
  into max_members;
  if max_members is null or max_members < 1 then
    raise exception 'Current subscription plan does not permit adding members' using errcode = '42501';
  end if;
  select
    (select count(*) from public.organisation_memberships m where m.organisation_id = target_organisation_id) +
    (select count(*) from public.organisation_invitations i where i.organisation_id = target_organisation_id and i.status = 'pending' and i.expires_at > now())
  into occupied_seats;
  if occupied_seats >= max_members then
    raise exception 'Workspace seat limit (% members) reached for your subscription plan', max_members using errcode = '23514';
  end if;

  update public.organisation_invitations
  set status = 'expired'
  where organisation_id = target_organisation_id
    and lower(email) = clean_email
    and status = 'pending'
    and expires_at <= now();

  insert into public.organisation_invitations (organisation_id, email, role, invited_by)
  values (target_organisation_id, clean_email, target_role, actor_id)
  returning * into created_invite;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    'organisation.invitation_created',
    'organisation_invitation',
    created_invite.id,
    jsonb_build_object('email', clean_email, 'role', target_role)
  );

  return created_invite;
end;
$$;
revoke all on function public.create_organisation_invitation(uuid, text, text) from public, anon;
grant execute on function public.create_organisation_invitation(uuid, text, text) to authenticated;

create or replace function public.revoke_organisation_invitation(
  target_organisation_id uuid,
  target_invitation_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  inv_row public.organisation_invitations;
begin
  if actor_id is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;

  update public.organisation_invitations
  set status = 'revoked'
  where organisation_id = target_organisation_id
    and id = target_invitation_id
    and status = 'pending'
  returning * into inv_row;
  if not found then
    raise exception 'Pending invitation not found' using errcode = 'P0002';
  end if;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    'organisation.invitation_revoked',
    'organisation_invitation',
    inv_row.id,
    jsonb_build_object('email', inv_row.email)
  );
end;
$$;
revoke all on function public.revoke_organisation_invitation(uuid, uuid) from public, anon;
grant execute on function public.revoke_organisation_invitation(uuid, uuid) to authenticated;

create or replace function public.accept_organisation_invitation(target_token uuid)
returns public.organisation_memberships
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
  inv_row public.organisation_invitations;
  max_members integer;
  current_members integer;
  membership_row public.organisation_memberships;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select lower(u.email) into actor_email from auth.users u where u.id = actor_id;
  if actor_email is null then
    raise exception 'User email not available' using errcode = '42501';
  end if;

  select * into inv_row
  from public.organisation_invitations i
  where i.invite_token = target_token
  for update;

  if not found or inv_row.status <> 'pending' then
    raise exception 'Invitation is no longer valid' using errcode = '22023';
  end if;
  if inv_row.expires_at <= now() then
    update public.organisation_invitations set status = 'expired' where id = inv_row.id;
    raise exception 'Invitation has expired' using errcode = '22023';
  end if;
  if lower(inv_row.email) <> actor_email then
    raise exception 'This invitation belongs to a different email address' using errcode = '42501';
  end if;

  select nullif(private.organisation_effective_entitlements(inv_row.organisation_id) ->> 'max_members', '')::integer
  into max_members;
  select count(*) into current_members
  from public.organisation_memberships m
  where m.organisation_id = inv_row.organisation_id;
  if max_members is not null and current_members >= max_members then
    raise exception 'Workspace seat limit reached for this subscription plan' using errcode = '23514';
  end if;

  insert into public.organisation_memberships (organisation_id, user_id, role)
  values (inv_row.organisation_id, actor_id, inv_row.role)
  on conflict (organisation_id, user_id) do update set role = excluded.role
  returning * into membership_row;

  update public.organisation_invitations
  set status = 'accepted', accepted_by = actor_id, accepted_at = now()
  where id = inv_row.id;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    inv_row.organisation_id,
    actor_id,
    'organisation.invitation_accepted',
    'organisation_invitation',
    inv_row.id,
    jsonb_build_object('role', inv_row.role)
  );

  return membership_row;
end;
$$;
revoke all on function public.accept_organisation_invitation(uuid) from public, anon;
grant execute on function public.accept_organisation_invitation(uuid) to authenticated;

create or replace function public.update_organisation_member_role(
  target_organisation_id uuid,
  target_user_id uuid,
  next_role text
)
returns public.organisation_memberships
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  target_row public.organisation_memberships;
  owner_count integer;
begin
  if actor_id is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;
  if next_role not in ('owner', 'admin', 'employee') then
    raise exception 'Invalid organisation role' using errcode = '22023';
  end if;
  select m.role into actor_role
  from public.organisation_memberships m
  where m.organisation_id = target_organisation_id and m.user_id = actor_id;

  select * into target_row
  from public.organisation_memberships m
  where m.organisation_id = target_organisation_id and m.user_id = target_user_id
  for update;
  if not found then
    raise exception 'Organisation member not found' using errcode = 'P0002';
  end if;

  if (target_row.role = 'owner' or next_role = 'owner') and actor_role is distinct from 'owner' then
    raise exception 'Only an organisation owner can assign or change owner roles' using errcode = '42501';
  end if;

  if target_row.role = 'owner' and next_role <> 'owner' then
    select count(*) into owner_count
    from public.organisation_memberships m
    where m.organisation_id = target_organisation_id and m.role = 'owner';
    if owner_count <= 1 then
      raise exception 'An organisation must keep at least one owner' using errcode = '23514';
    end if;
  end if;

  update public.organisation_memberships
  set role = next_role
  where id = target_row.id
  returning * into target_row;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    'organisation.member_role_updated',
    'organisation_membership',
    target_row.id,
    jsonb_build_object('target_user_id', target_user_id, 'role', next_role)
  );

  return target_row;
end;
$$;
revoke all on function public.update_organisation_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.update_organisation_member_role(uuid, uuid, text) to authenticated;

create or replace function public.remove_organisation_member(
  target_organisation_id uuid,
  target_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  target_row public.organisation_memberships;
  owner_count integer;
begin
  if actor_id is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;
  select m.role into actor_role
  from public.organisation_memberships m
  where m.organisation_id = target_organisation_id and m.user_id = actor_id;

  select * into target_row
  from public.organisation_memberships m
  where m.organisation_id = target_organisation_id and m.user_id = target_user_id
  for update;
  if not found then
    raise exception 'Organisation member not found' using errcode = 'P0002';
  end if;
  if target_row.role = 'owner' and actor_role is distinct from 'owner' then
    raise exception 'Only an organisation owner can remove another owner' using errcode = '42501';
  end if;
  if target_row.role = 'owner' then
    select count(*) into owner_count
    from public.organisation_memberships m
    where m.organisation_id = target_organisation_id and m.role = 'owner';
    if owner_count <= 1 then
      raise exception 'An organisation must keep at least one owner' using errcode = '23514';
    end if;
  end if;

  delete from public.organisation_memberships where id = target_row.id;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    'organisation.member_removed',
    'organisation_membership',
    target_row.id,
    jsonb_build_object('target_user_id', target_user_id, 'previous_role', target_row.role)
  );
end;
$$;
revoke all on function public.remove_organisation_member(uuid, uuid) from public, anon;
grant execute on function public.remove_organisation_member(uuid, uuid) to authenticated;

-- ============================================================================
-- 5. Platform administration workflows (strictly gated by private.is_platform_admin)
-- ============================================================================

create or replace function public.platform_list_organisations()
returns table (
  organisation_id uuid,
  name text,
  slug text,
  created_at timestamptz,
  member_count bigint,
  active_app_count bigint,
  plan_id uuid,
  plan_code text,
  plan_name text,
  subscription_status text,
  billing_provider text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_platform_admin() then
    raise exception 'Platform administrator permission required' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.name,
    o.slug,
    o.created_at,
    (select count(*) from public.organisation_memberships m where m.organisation_id = o.id),
    (select count(*) from public.organisation_applications oa where oa.organisation_id = o.id and oa.status = 'active'),
    p.id,
    p.code,
    p.name,
    coalesce(s.status, 'none'),
    coalesce(s.billing_provider, 'manual')
  from public.organisations o
  left join public.organisation_subscriptions s on s.organisation_id = o.id
  left join public.platform_plans p on p.id = s.plan_id
  order by o.created_at desc;
end;
$$;
revoke all on function public.platform_list_organisations() from public, anon;
grant execute on function public.platform_list_organisations() to authenticated;

create or replace function public.platform_upsert_plan(
  plan_code text,
  plan_name text,
  plan_description text,
  price_cents integer,
  plan_currency text,
  plan_entitlements jsonb,
  active boolean default true,
  default_plan boolean default false
)
returns public.platform_plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_code text := lower(btrim(coalesce(plan_code, '')));
  saved_plan public.platform_plans;
begin
  if actor_id is null or not private.is_platform_admin() then
    raise exception 'Platform administrator permission required' using errcode = '42501';
  end if;
  if clean_code !~ '^[a-z0-9]+(_[a-z0-9]+)*$' or char_length(clean_code) not between 2 and 40 then
    raise exception 'Plan code must use 2-40 lowercase letters, numbers or underscores' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(plan_name, ''))) not between 2 and 80 then
    raise exception 'Plan name must be 2-80 characters' using errcode = '22023';
  end if;
  if price_cents is null or price_cents < 0 or plan_currency !~ '^[A-Z]{3}$' then
    raise exception 'Price and 3-letter currency are required' using errcode = '22023';
  end if;
  if plan_entitlements is null or jsonb_typeof(plan_entitlements) is distinct from 'object' then
    raise exception 'Plan entitlements must be a JSON object' using errcode = '22023';
  end if;

  if default_plan then
    update public.platform_plans set is_default = false where is_default and code <> clean_code;
  end if;

  insert into public.platform_plans (
    code, name, description, monthly_price_cents, currency, entitlements, is_active, is_default
  ) values (
    clean_code, btrim(plan_name), coalesce(btrim(plan_description), ''), price_cents, plan_currency,
    plan_entitlements, active, default_plan
  )
  on conflict (code) do update set
    name = excluded.name,
    description = excluded.description,
    monthly_price_cents = excluded.monthly_price_cents,
    currency = excluded.currency,
    entitlements = excluded.entitlements,
    is_active = excluded.is_active,
    is_default = excluded.is_default
  returning * into saved_plan;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    null,
    actor_id,
    'platform.plan_saved',
    'platform_plan',
    saved_plan.id,
    jsonb_build_object('code', saved_plan.code, 'monthly_price_cents', saved_plan.monthly_price_cents, 'is_active', saved_plan.is_active)
  );

  return saved_plan;
end;
$$;
revoke all on function public.platform_upsert_plan(text, text, text, integer, text, jsonb, boolean, boolean) from public, anon;
grant execute on function public.platform_upsert_plan(text, text, text, integer, text, jsonb, boolean, boolean) to authenticated;

create or replace function public.platform_assign_organisation_subscription(
  target_organisation_id uuid,
  target_plan_id uuid,
  next_status text default 'active',
  overrides jsonb default '{}'::jsonb,
  provider text default 'manual'
)
returns public.organisation_subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  plan_row public.platform_plans;
  sub_row public.organisation_subscriptions;
begin
  if actor_id is null or not private.is_platform_admin() then
    raise exception 'Platform administrator permission required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organisations o where o.id = target_organisation_id) then
    raise exception 'Organisation not found' using errcode = 'P0002';
  end if;
  select * into plan_row from public.platform_plans p where p.id = target_plan_id;
  if not found then
    raise exception 'Platform plan not found' using errcode = 'P0002';
  end if;
  if next_status not in ('trialing', 'active', 'past_due', 'suspended', 'cancelled') then
    raise exception 'Unsupported subscription status' using errcode = '22023';
  end if;
  if provider not in ('manual', 'external_pending', 'stripe') then
    raise exception 'Unsupported billing provider' using errcode = '22023';
  end if;
  if overrides is null or jsonb_typeof(overrides) is distinct from 'object' then
    raise exception 'Entitlement overrides must be a JSON object' using errcode = '22023';
  end if;

  insert into public.organisation_subscriptions (
    organisation_id, plan_id, status, billing_provider, entitlement_overrides, updated_by
  ) values (
    target_organisation_id, target_plan_id, next_status, provider, overrides, actor_id
  )
  on conflict (organisation_id) do update set
    plan_id = excluded.plan_id,
    status = excluded.status,
    billing_provider = excluded.billing_provider,
    entitlement_overrides = excluded.entitlement_overrides,
    updated_by = actor_id,
    current_period_start = case
      when public.organisation_subscriptions.plan_id is distinct from excluded.plan_id then now()
      else public.organisation_subscriptions.current_period_start
    end
  returning * into sub_row;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    'platform.subscription_updated',
    'organisation_subscription',
    sub_row.id,
    jsonb_build_object('plan_code', plan_row.code, 'status', next_status, 'billing_provider', provider)
  );

  return sub_row;
end;
$$;
revoke all on function public.platform_assign_organisation_subscription(uuid, uuid, text, jsonb, text) from public, anon;
grant execute on function public.platform_assign_organisation_subscription(uuid, uuid, text, jsonb, text) to authenticated;

create or replace function public.platform_set_application_availability(
  target_application_id uuid,
  available boolean
)
returns public.applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  updated_app public.applications;
begin
  if actor_id is null or not private.is_platform_admin() then
    raise exception 'Platform administrator permission required' using errcode = '42501';
  end if;

  update public.applications
  set is_available = available
  where id = target_application_id
  returning * into updated_app;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    null,
    actor_id,
    'platform.application_availability_updated',
    'application',
    updated_app.id,
    jsonb_build_object('slug', updated_app.slug, 'is_available', available)
  );

  return updated_app;
end;
$$;
revoke all on function public.platform_set_application_availability(uuid, boolean) from public, anon;
grant execute on function public.platform_set_application_availability(uuid, boolean) to authenticated;

create or replace function public.platform_list_audit_events(event_limit integer default 60)
returns table (
  id uuid,
  organisation_id uuid,
  organisation_name text,
  actor_user_id uuid,
  event_type text,
  subject_type text,
  subject_id uuid,
  details jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_platform_admin() then
    raise exception 'Platform administrator permission required' using errcode = '42501';
  end if;

  return query
  select
    a.id,
    a.organisation_id,
    coalesce(o.name, 'Platform')::text,
    a.actor_user_id,
    a.event_type,
    a.subject_type,
    a.subject_id,
    a.details,
    a.created_at
  from public.audit_log a
  left join public.organisations o on o.id = a.organisation_id
  order by a.created_at desc
  limit least(greatest(coalesce(event_limit, 60), 1), 200);
end;
$$;
revoke all on function public.platform_list_audit_events(integer) from public, anon;
grant execute on function public.platform_list_audit_events(integer) to authenticated;
