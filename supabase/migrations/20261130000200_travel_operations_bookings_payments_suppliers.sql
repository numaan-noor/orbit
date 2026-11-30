-- ORBIT Travel operations: customers, supplier directory, bookings with enforced lifecycle,
-- supplier allocations, booking payment ledger, quotation transitions, and dashboard summary RPC.

-- Shared audit trigger helper for Travel tables that safely handles parent organisation cascade deletes.
create or replace function private.audit_travel_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_json jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  org_id uuid := (row_json ->> 'organisation_id')::uuid;
  record_id uuid := (row_json ->> 'id')::uuid;
  extra jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organisations o where o.id = org_id) then
    return old;
  end if;
  if row_json ? 'status' then
    extra := jsonb_build_object('status', row_json -> 'status');
  end if;
  if row_json ? 'booking_number' then
    extra := extra || jsonb_build_object('booking_number', row_json -> 'booking_number');
  end if;
  if row_json ? 'amount' and row_json ? 'payment_method' then
    extra := extra || jsonb_build_object(
      'amount', row_json -> 'amount',
      'currency', row_json -> 'currency',
      'payment_method', row_json -> 'payment_method',
      'reference', row_json -> 'reference'
    );
  end if;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    org_id,
    auth.uid(),
    lower(tg_table_name) || '.' || lower(tg_op),
    tg_table_name,
    record_id,
    extra
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.audit_travel_record() from public, anon, authenticated;

create or replace function private.is_travel_application_active(target_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organisation_applications oa
    join public.applications a on a.id = oa.application_id
    where oa.organisation_id = target_organisation_id
      and a.slug = 'travel'
      and oa.status = 'active'
  );
$$;
revoke all on function private.is_travel_application_active(uuid) from public, anon;
grant execute on function private.is_travel_application_active(uuid) to authenticated;

-- ============================================================================
-- 1. Travel Customers
-- ============================================================================

create table if not exists public.travel_customers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  crm_contact_id uuid,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  email text not null check (
    char_length(email) between 3 and 254
    and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  phone text check (phone is null or char_length(phone) <= 32),
  passport_number text check (passport_number is null or char_length(passport_number) <= 40),
  nationality text check (nationality is null or char_length(nationality) <= 80),
  notes text not null default '' check (char_length(notes) <= 4000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, crm_contact_id)
    references public.crm_contacts(organisation_id, id) on delete set null
);

create unique index if not exists travel_customers_org_email_idx
  on public.travel_customers (organisation_id, lower(email));
create index if not exists travel_customers_org_created_idx
  on public.travel_customers (organisation_id, created_at desc);

alter table public.travel_customers enable row level security;
revoke all on public.travel_customers from public, anon, authenticated;
grant select, insert, update, delete on public.travel_customers to authenticated;

drop policy if exists "Members read travel customers" on public.travel_customers;
create policy "Members read travel customers"
  on public.travel_customers for select to authenticated
  using (private.is_organisation_member(organisation_id));

drop policy if exists "Members create travel customers" on public.travel_customers;
create policy "Members create travel customers"
  on public.travel_customers for insert to authenticated
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "Creators and admins update travel customers" on public.travel_customers;
create policy "Creators and admins update travel customers"
  on public.travel_customers for update to authenticated
  using (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and (created_by = (select auth.uid()) or private.is_organisation_admin(organisation_id))
  )
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and (created_by = (select auth.uid()) or private.is_organisation_admin(organisation_id))
  );

drop policy if exists "Admins delete travel customers" on public.travel_customers;
create policy "Admins delete travel customers"
  on public.travel_customers for delete to authenticated
  using (
    private.is_organisation_admin(organisation_id)
    and private.is_travel_application_active(organisation_id)
  );

drop trigger if exists travel_customers_protect_ownership on public.travel_customers;
create trigger travel_customers_protect_ownership
  before update on public.travel_customers
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_customers_touch_updated_at on public.travel_customers;
create trigger travel_customers_touch_updated_at
  before update on public.travel_customers
  for each row execute function private.touch_updated_at();

drop trigger if exists travel_customers_audit on public.travel_customers;
create trigger travel_customers_audit
  after insert or update or delete on public.travel_customers
  for each row execute function private.audit_travel_record();

-- ============================================================================
-- 2. Travel Suppliers
-- ============================================================================

create table if not exists public.travel_suppliers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 140),
  supplier_type text not null check (
    supplier_type in ('airline', 'hotel', 'transport', 'activity_operator', 'dmc', 'visa_insurance', 'other')
  ),
  status text not null default 'active' check (status in ('active', 'inactive')),
  contact_name text not null default '' check (char_length(contact_name) <= 120),
  contact_email text check (
    contact_email is null or contact_email = '' or (
      char_length(contact_email) between 3 and 254
      and contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    )
  ),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 32),
  country text not null default '' check (char_length(country) <= 80),
  city text not null default '' check (char_length(city) <= 80),
  notes text not null default '' check (char_length(notes) <= 4000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id)
);

create index if not exists travel_suppliers_org_type_idx
  on public.travel_suppliers (organisation_id, status, supplier_type, name);

alter table public.travel_suppliers enable row level security;
revoke all on public.travel_suppliers from public, anon, authenticated;
grant select, insert, update, delete on public.travel_suppliers to authenticated;

drop policy if exists "Members read travel suppliers" on public.travel_suppliers;
create policy "Members read travel suppliers"
  on public.travel_suppliers for select to authenticated
  using (private.is_organisation_member(organisation_id));

drop policy if exists "Members create travel suppliers" on public.travel_suppliers;
create policy "Members create travel suppliers"
  on public.travel_suppliers for insert to authenticated
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and private.organisation_has_entitlement(organisation_id, 'travel_suppliers')
    and created_by = (select auth.uid())
  );

drop policy if exists "Creators and admins update travel suppliers" on public.travel_suppliers;
create policy "Creators and admins update travel suppliers"
  on public.travel_suppliers for update to authenticated
  using (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and (created_by = (select auth.uid()) or private.is_organisation_admin(organisation_id))
  )
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and (created_by = (select auth.uid()) or private.is_organisation_admin(organisation_id))
  );

drop policy if exists "Admins delete travel suppliers" on public.travel_suppliers;
create policy "Admins delete travel suppliers"
  on public.travel_suppliers for delete to authenticated
  using (
    private.is_organisation_admin(organisation_id)
    and private.is_travel_application_active(organisation_id)
  );

drop trigger if exists travel_suppliers_protect_ownership on public.travel_suppliers;
create trigger travel_suppliers_protect_ownership
  before update on public.travel_suppliers
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_suppliers_touch_updated_at on public.travel_suppliers;
create trigger travel_suppliers_touch_updated_at
  before update on public.travel_suppliers
  for each row execute function private.touch_updated_at();

drop trigger if exists travel_suppliers_audit on public.travel_suppliers;
create trigger travel_suppliers_audit
  after insert or update or delete on public.travel_suppliers
  for each row execute function private.audit_travel_record();

-- ============================================================================
-- 3. Travel Bookings & Supplier Links
-- ============================================================================

create table if not exists public.travel_bookings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  booking_number text not null,
  enquiry_id uuid,
  quotation_id uuid,
  customer_id uuid not null,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 120),
  customer_email text not null check (
    char_length(customer_email) between 3 and 254
    and customer_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  destination text not null check (char_length(btrim(destination)) between 2 and 160),
  travel_start_date date not null,
  travel_end_date date not null,
  traveller_count integer not null check (traveller_count between 1 and 100),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  paid_amount numeric(12, 2) not null default 0 check (paid_amount >= 0),
  status text not null default 'pending' check (
    status in ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled')
  ),
  owner_id uuid not null,
  primary_supplier_id uuid,
  notes text not null default '' check (char_length(notes) <= 5000),
  cancellation_reason text check (cancellation_reason is null or char_length(cancellation_reason) <= 500),
  cancelled_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (travel_end_date >= travel_start_date),
  unique (organisation_id, id),
  unique (organisation_id, booking_number),
  foreign key (organisation_id, enquiry_id)
    references public.travel_enquiries(organisation_id, id) on delete set null,
  foreign key (organisation_id, quotation_id)
    references public.travel_quotations(organisation_id, id) on delete set null,
  foreign key (organisation_id, customer_id)
    references public.travel_customers(organisation_id, id) on delete cascade,
  foreign key (organisation_id, owner_id)
    references public.organisation_memberships(organisation_id, user_id) on delete restrict,
  foreign key (organisation_id, primary_supplier_id)
    references public.travel_suppliers(organisation_id, id) on delete set null
);

create unique index if not exists travel_bookings_active_quote_idx
  on public.travel_bookings (organisation_id, quotation_id)
  where quotation_id is not null and status <> 'cancelled';
create index if not exists travel_bookings_org_status_idx
  on public.travel_bookings (organisation_id, status, travel_start_date);
create index if not exists travel_bookings_org_created_idx
  on public.travel_bookings (organisation_id, created_at desc);

alter table public.travel_bookings enable row level security;
revoke all on public.travel_bookings from public, anon, authenticated;
grant select, update on public.travel_bookings to authenticated;

drop policy if exists "Members read travel bookings" on public.travel_bookings;
create policy "Members read travel bookings"
  on public.travel_bookings for select to authenticated
  using (private.is_organisation_member(organisation_id));

drop policy if exists "Owners, creators, and admins update travel bookings" on public.travel_bookings;
create policy "Owners, creators, and admins update travel bookings"
  on public.travel_bookings for update to authenticated
  using (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and (
      owner_id = (select auth.uid())
      or created_by = (select auth.uid())
      or private.is_organisation_admin(organisation_id)
    )
  )
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and (
      owner_id = (select auth.uid())
      or created_by = (select auth.uid())
      or private.is_organisation_admin(organisation_id)
    )
  );

create or replace function private.protect_travel_customer_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.organisations o where o.id = old.organisation_id)
    and exists (
      select 1 from public.travel_bookings b
      where b.organisation_id = old.organisation_id and b.customer_id = old.id
    ) then
    raise exception 'Customers linked to bookings cannot be deleted' using errcode = '23503';
  end if;
  return old;
end;
$$;
revoke all on function private.protect_travel_customer_in_use() from public, anon, authenticated;

drop trigger if exists travel_customers_prevent_delete_with_bookings on public.travel_customers;
create trigger travel_customers_prevent_delete_with_bookings
  before delete on public.travel_customers
  for each row execute function private.protect_travel_customer_in_use();

create or replace function private.validate_travel_booking_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed boolean;
begin
  if new.booking_number is distinct from old.booking_number then
    raise exception 'Booking reference number cannot be changed' using errcode = '42501';
  end if;
  if new.paid_amount is distinct from old.paid_amount
    and current_setting('orbit.syncing_booking_payments', true) is distinct from 'on' then
    raise exception 'Paid amount can only change through payment records' using errcode = '42501';
  end if;
  if new.primary_supplier_id is not null
    and new.primary_supplier_id is distinct from old.primary_supplier_id
    and not exists (
      select 1 from public.travel_suppliers s
      where s.organisation_id = new.organisation_id
        and s.id = new.primary_supplier_id
        and s.status = 'active'
    ) then
    raise exception 'Select an active supplier in this organisation' using errcode = '23514';
  end if;

  if new.status is distinct from old.status then
    allowed := case old.status
      when 'pending' then new.status in ('confirmed', 'cancelled')
      when 'confirmed' then new.status in ('in_progress', 'completed', 'cancelled')
      when 'in_progress' then new.status in ('completed', 'cancelled')
      else false
    end;
    if not allowed then
      raise exception 'Invalid booking status transition from % to %', old.status, new.status using errcode = '22023';
    end if;
    if new.status = 'cancelled' then
      new.cancelled_at := coalesce(new.cancelled_at, now());
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.validate_travel_booking_update() from public, anon, authenticated;

drop trigger if exists travel_bookings_protect_ownership on public.travel_bookings;
create trigger travel_bookings_protect_ownership
  before update on public.travel_bookings
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_bookings_validate_update on public.travel_bookings;
create trigger travel_bookings_validate_update
  before update on public.travel_bookings
  for each row execute function private.validate_travel_booking_update();

drop trigger if exists travel_bookings_touch_updated_at on public.travel_bookings;
create trigger travel_bookings_touch_updated_at
  before update on public.travel_bookings
  for each row execute function private.touch_updated_at();

drop trigger if exists travel_bookings_audit on public.travel_bookings;
create trigger travel_bookings_audit
  after insert or update or delete on public.travel_bookings
  for each row execute function private.audit_travel_record();

create table if not exists public.travel_booking_suppliers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  booking_id uuid not null,
  supplier_id uuid not null,
  service_description text not null default '' check (char_length(service_description) <= 200),
  confirmation_reference text not null default '' check (char_length(confirmation_reference) <= 120),
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'cancelled')),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, booking_id, supplier_id),
  foreign key (organisation_id, booking_id)
    references public.travel_bookings(organisation_id, id) on delete cascade,
  foreign key (organisation_id, supplier_id)
    references public.travel_suppliers(organisation_id, id) on delete cascade
);

create index if not exists travel_booking_suppliers_booking_idx
  on public.travel_booking_suppliers (organisation_id, booking_id);

create or replace function private.validate_travel_booking_supplier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.booking_id is distinct from old.booking_id then
    raise exception 'Booking supplier allocation cannot be moved to another booking' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' or new.supplier_id is distinct from old.supplier_id)
    and not exists (
      select 1 from public.travel_suppliers s
      where s.organisation_id = new.organisation_id
        and s.id = new.supplier_id
        and s.status = 'active'
    ) then
    raise exception 'Only active suppliers in this organisation can be linked to a booking' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_travel_booking_supplier() from public, anon, authenticated;

drop trigger if exists travel_booking_suppliers_validate on public.travel_booking_suppliers;
create trigger travel_booking_suppliers_validate
  before insert or update on public.travel_booking_suppliers
  for each row execute function private.validate_travel_booking_supplier();

drop trigger if exists travel_booking_suppliers_protect_ownership on public.travel_booking_suppliers;
create trigger travel_booking_suppliers_protect_ownership
  before update on public.travel_booking_suppliers
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_booking_suppliers_touch_updated_at on public.travel_booking_suppliers;
create trigger travel_booking_suppliers_touch_updated_at
  before update on public.travel_booking_suppliers
  for each row execute function private.touch_updated_at();

alter table public.travel_booking_suppliers enable row level security;
revoke all on public.travel_booking_suppliers from public, anon, authenticated;
grant select, insert, update, delete on public.travel_booking_suppliers to authenticated;

drop policy if exists "Members read travel booking suppliers" on public.travel_booking_suppliers;
create policy "Members read travel booking suppliers"
  on public.travel_booking_suppliers for select to authenticated
  using (private.is_organisation_member(organisation_id));

drop policy if exists "Booking editors manage booking suppliers" on public.travel_booking_suppliers;
drop policy if exists "Booking editors insert booking suppliers" on public.travel_booking_suppliers;
create policy "Booking editors insert booking suppliers"
  on public.travel_booking_suppliers for insert to authenticated
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and private.organisation_has_entitlement(organisation_id, 'travel_suppliers')
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.travel_bookings b
      where b.organisation_id = travel_booking_suppliers.organisation_id
        and b.id = travel_booking_suppliers.booking_id
        and (
          b.owner_id = (select auth.uid())
          or b.created_by = (select auth.uid())
          or private.is_organisation_admin(b.organisation_id)
        )
    )
  );

drop policy if exists "Booking editors update booking suppliers" on public.travel_booking_suppliers;
create policy "Booking editors update booking suppliers"
  on public.travel_booking_suppliers for update to authenticated
  using (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and exists (
      select 1 from public.travel_bookings b
      where b.organisation_id = travel_booking_suppliers.organisation_id
        and b.id = travel_booking_suppliers.booking_id
        and (
          b.owner_id = (select auth.uid())
          or b.created_by = (select auth.uid())
          or private.is_organisation_admin(b.organisation_id)
        )
    )
  )
  with check (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and exists (
      select 1 from public.travel_bookings b
      where b.organisation_id = travel_booking_suppliers.organisation_id
        and b.id = travel_booking_suppliers.booking_id
        and (
          b.owner_id = (select auth.uid())
          or b.created_by = (select auth.uid())
          or private.is_organisation_admin(b.organisation_id)
        )
    )
  );

drop policy if exists "Booking editors delete booking suppliers" on public.travel_booking_suppliers;
create policy "Booking editors delete booking suppliers"
  on public.travel_booking_suppliers for delete to authenticated
  using (
    private.is_organisation_member(organisation_id)
    and private.is_travel_application_active(organisation_id)
    and exists (
      select 1 from public.travel_bookings b
      where b.organisation_id = travel_booking_suppliers.organisation_id
        and b.id = travel_booking_suppliers.booking_id
        and (
          b.owner_id = (select auth.uid())
          or b.created_by = (select auth.uid())
          or private.is_organisation_admin(b.organisation_id)
        )
    )
  );

create or replace function private.protect_travel_supplier_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.organisations o where o.id = old.organisation_id)
    and exists (
      select 1 from public.travel_booking_suppliers bs
      where bs.organisation_id = old.organisation_id and bs.supplier_id = old.id
    ) then
    raise exception 'Suppliers linked to bookings cannot be deleted; mark inactive instead' using errcode = '23503';
  end if;
  return old;
end;
$$;
revoke all on function private.protect_travel_supplier_in_use() from public, anon, authenticated;

drop trigger if exists travel_suppliers_prevent_delete_in_use on public.travel_suppliers;
create trigger travel_suppliers_prevent_delete_in_use
  before delete on public.travel_suppliers
  for each row execute function private.protect_travel_supplier_in_use();

-- ============================================================================
-- 4. Booking Payment Ledger
-- ============================================================================

create table if not exists public.travel_booking_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  booking_id uuid not null,
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  payment_method text not null check (
    payment_method in ('bank_transfer', 'card', 'upi', 'cash', 'cheque', 'other')
  ),
  status text not null default 'recorded' check (
    status in ('pending', 'recorded', 'refunded', 'failed')
  ),
  reference text not null default '' check (char_length(reference) <= 120),
  paid_at date not null default current_date,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, booking_id)
    references public.travel_bookings(organisation_id, id) on delete cascade
);

create index if not exists travel_booking_payments_booking_idx
  on public.travel_booking_payments (organisation_id, booking_id, paid_at desc, created_at desc);

alter table public.travel_booking_payments enable row level security;
revoke all on public.travel_booking_payments from public, anon, authenticated;
grant select on public.travel_booking_payments to authenticated;

drop policy if exists "Members read travel booking payments" on public.travel_booking_payments;
create policy "Members read travel booking payments"
  on public.travel_booking_payments for select to authenticated
  using (private.is_organisation_member(organisation_id));

drop trigger if exists travel_booking_payments_protect_ownership on public.travel_booking_payments;
create trigger travel_booking_payments_protect_ownership
  before update on public.travel_booking_payments
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_booking_payments_touch_updated_at on public.travel_booking_payments;
create trigger travel_booking_payments_touch_updated_at
  before update on public.travel_booking_payments
  for each row execute function private.touch_updated_at();

drop trigger if exists travel_booking_payments_audit on public.travel_booking_payments;
create trigger travel_booking_payments_audit
  after insert or update or delete on public.travel_booking_payments
  for each row execute function private.audit_travel_record();

-- ============================================================================
-- 5. Travel Operational RPCs
-- ============================================================================

create or replace function public.update_travel_quotation_status(
  target_organisation_id uuid,
  target_quotation_id uuid,
  next_status text
)
returns public.travel_quotations
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  q_row public.travel_quotations;
  allowed boolean;
begin
  if actor_id is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if not private.is_travel_application_active(target_organisation_id) then
    raise exception 'ORBIT Travel is suspended for this organisation' using errcode = '42501';
  end if;
  if next_status not in ('draft', 'sent', 'accepted', 'rejected', 'expired') then
    raise exception 'Invalid quotation status' using errcode = '22023';
  end if;

  select * into q_row
  from public.travel_quotations q
  where q.organisation_id = target_organisation_id and q.id = target_quotation_id
  for update;
  if not found then
    raise exception 'Quotation not found in this organisation' using errcode = 'P0002';
  end if;

  if q_row.created_by <> actor_id and not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Quotation owner or organisation administrator required' using errcode = '42501';
  end if;

  if next_status is distinct from q_row.status then
    allowed := case q_row.status
      when 'draft' then next_status in ('sent', 'accepted', 'rejected', 'expired')
      when 'sent' then next_status in ('accepted', 'rejected', 'expired')
      else false
    end;
    if not allowed then
      raise exception 'Invalid quotation transition from % to %', q_row.status, next_status using errcode = '22023';
    end if;
  end if;

  update public.travel_quotations
  set status = next_status
  where id = q_row.id
  returning * into q_row;

  insert into public.audit_log (organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    actor_id,
    'travel_quotation.status_updated',
    'travel_quotation',
    q_row.id,
    jsonb_build_object('quotation_number', q_row.quotation_number, 'status', next_status)
  );

  return q_row;
end;
$$;
revoke all on function public.update_travel_quotation_status(uuid, uuid, text) from public, anon;
grant execute on function public.update_travel_quotation_status(uuid, uuid, text) to authenticated;

create or replace function public.create_travel_booking(
  target_organisation_id uuid,
  target_enquiry_id uuid default null,
  target_quotation_id uuid default null,
  target_customer_id uuid default null,
  customer_name text default null,
  customer_email text default null,
  customer_phone text default null,
  booking_destination text default null,
  start_date date default null,
  end_date date default null,
  travellers integer default null,
  booking_currency text default 'INR',
  booking_total numeric default null,
  primary_supplier uuid default null,
  booking_notes text default ''
)
returns public.travel_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  enq_row public.travel_enquiries;
  quote_row public.travel_quotations;
  cust_row public.travel_customers;
  resolved_name text;
  resolved_email text;
  resolved_phone text;
  resolved_destination text;
  resolved_start date;
  resolved_end date;
  resolved_travellers integer;
  resolved_currency text;
  resolved_total numeric(12, 2);
  resolved_customer_id uuid;
  resolved_enquiry_id uuid := target_enquiry_id;
  booking_ref text;
  created_booking public.travel_bookings;
begin
  if actor_id is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if not private.is_travel_application_active(target_organisation_id) then
    raise exception 'ORBIT Travel is not active for this organisation' using errcode = '42501';
  end if;
  if not private.organisation_has_entitlement(target_organisation_id, 'travel_bookings') then
    raise exception 'Travel bookings are not enabled for the current subscription plan' using errcode = '42501';
  end if;

  if target_quotation_id is not null then
    select * into quote_row
    from public.travel_quotations q
    where q.organisation_id = target_organisation_id and q.id = target_quotation_id;
    if not found then
      raise exception 'Quotation not found in this organisation' using errcode = '42501';
    end if;
    if quote_row.status in ('rejected', 'expired') then
      raise exception 'Rejected or expired quotations cannot become bookings' using errcode = '22023';
    end if;
    if resolved_enquiry_id is null then
      resolved_enquiry_id := quote_row.enquiry_id;
    elsif resolved_enquiry_id <> quote_row.enquiry_id then
      raise exception 'Quotation belongs to a different enquiry' using errcode = '22023';
    end if;
  end if;

  if resolved_enquiry_id is not null then
    select * into enq_row
    from public.travel_enquiries e
    where e.organisation_id = target_organisation_id and e.id = resolved_enquiry_id;
    if not found then
      raise exception 'Enquiry not found in this organisation' using errcode = '42501';
    end if;
  end if;

  if target_customer_id is not null then
    select * into cust_row
    from public.travel_customers c
    where c.organisation_id = target_organisation_id and c.id = target_customer_id;
    if not found then
      raise exception 'Travel customer not found in this organisation' using errcode = '42501';
    end if;
  end if;

  if primary_supplier is not null and not exists (
    select 1 from public.travel_suppliers s
    where s.organisation_id = target_organisation_id
      and s.id = primary_supplier
      and s.status = 'active'
  ) then
    raise exception 'Choose an active supplier in this organisation' using errcode = '23514';
  end if;

  resolved_name := btrim(coalesce(nullif(customer_name, ''), cust_row.full_name, enq_row.customer_name, ''));
  resolved_email := lower(btrim(coalesce(nullif(customer_email, ''), cust_row.email, enq_row.customer_email, '')));
  resolved_phone := coalesce(nullif(btrim(customer_phone), ''), cust_row.phone, enq_row.customer_phone);
  resolved_destination := btrim(coalesce(nullif(booking_destination, ''), enq_row.destination, ''));
  resolved_start := coalesce(start_date, enq_row.departure_date);
  resolved_end := coalesce(end_date, enq_row.return_date, resolved_start);
  resolved_travellers := coalesce(travellers, enq_row.traveller_count, 1);
  resolved_currency := coalesce(nullif(btrim(booking_currency), ''), quote_row.currency, enq_row.currency, 'INR');
  resolved_total := coalesce(booking_total, quote_row.total_amount, 0);

  if char_length(resolved_name) not between 2 and 120
    or char_length(resolved_email) not between 3 and 254
    or resolved_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or char_length(resolved_destination) not between 2 and 160
    or resolved_start is null
    or resolved_end is null
    or resolved_end < resolved_start
    or resolved_travellers not between 1 and 100
    or resolved_currency !~ '^[A-Z]{3}$'
    or resolved_total < 0 then
    raise exception 'Provide valid customer, destination, date range, traveller count, and total amount' using errcode = '22023';
  end if;

  if target_customer_id is not null then
    resolved_customer_id := target_customer_id;
  else
    insert into public.travel_customers (
      organisation_id, full_name, email, phone, created_by
    ) values (
      target_organisation_id, resolved_name, resolved_email, resolved_phone, actor_id
    )
    on conflict (organisation_id, lower(email)) do update set
      full_name = excluded.full_name,
      phone = coalesce(excluded.phone, public.travel_customers.phone)
    returning id into resolved_customer_id;
  end if;

  booking_ref := 'BK-' || to_char(current_date, 'YYYY') || '-'
    || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.travel_bookings (
    organisation_id, booking_number, enquiry_id, quotation_id, customer_id,
    customer_name, customer_email, destination, travel_start_date, travel_end_date,
    traveller_count, currency, total_amount, status, owner_id, primary_supplier_id,
    notes, created_by
  ) values (
    target_organisation_id, booking_ref, resolved_enquiry_id, target_quotation_id, resolved_customer_id,
    resolved_name, resolved_email, resolved_destination, resolved_start, resolved_end,
    resolved_travellers, resolved_currency, resolved_total, 'pending', actor_id, primary_supplier,
    coalesce(btrim(booking_notes), ''), actor_id
  )
  returning * into created_booking;

  if primary_supplier is not null then
    insert into public.travel_booking_suppliers (
      organisation_id, booking_id, supplier_id, service_description, status, created_by
    ) values (
      target_organisation_id, created_booking.id, primary_supplier, 'Primary supplier', 'requested', actor_id
    )
    on conflict (organisation_id, booking_id, supplier_id) do nothing;
  end if;

  if target_quotation_id is not null and quote_row.status in ('draft', 'sent') then
    update public.travel_quotations set status = 'accepted' where id = target_quotation_id;
  end if;
  if resolved_enquiry_id is not null then
    update public.travel_enquiries set status = 'confirmed'
    where id = resolved_enquiry_id and status <> 'lost';
  end if;

  return created_booking;
end;
$$;
revoke all on function public.create_travel_booking(uuid, uuid, uuid, uuid, text, text, text, text, date, date, integer, text, numeric, uuid, text) from public, anon;
grant execute on function public.create_travel_booking(uuid, uuid, uuid, uuid, text, text, text, text, date, date, integer, text, numeric, uuid, text) to authenticated;

create or replace function public.transition_travel_booking_status(
  target_organisation_id uuid,
  target_booking_id uuid,
  next_status text,
  reason text default null
)
returns public.travel_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  b_row public.travel_bookings;
begin
  if actor_id is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if not private.is_travel_application_active(target_organisation_id) then
    raise exception 'ORBIT Travel is suspended for this organisation' using errcode = '42501';
  end if;
  if next_status not in ('confirmed', 'in_progress', 'completed', 'cancelled') then
    raise exception 'Unsupported booking status transition' using errcode = '22023';
  end if;

  select * into b_row
  from public.travel_bookings b
  where b.organisation_id = target_organisation_id and b.id = target_booking_id
  for update;
  if not found then
    raise exception 'Booking not found in this organisation' using errcode = 'P0002';
  end if;

  if b_row.owner_id <> actor_id
    and b_row.created_by <> actor_id
    and not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Only the booking owner or an organisation administrator can change booking status' using errcode = '42501';
  end if;

  update public.travel_bookings
  set
    status = next_status,
    cancellation_reason = case
      when next_status = 'cancelled' then coalesce(nullif(btrim(reason), ''), cancellation_reason)
      else cancellation_reason
    end
  where id = b_row.id
  returning * into b_row;

  return b_row;
end;
$$;
revoke all on function public.transition_travel_booking_status(uuid, uuid, text, text) from public, anon;
grant execute on function public.transition_travel_booking_status(uuid, uuid, text, text) to authenticated;

create or replace function public.record_travel_booking_payment(
  target_organisation_id uuid,
  target_booking_id uuid,
  payment_amount numeric,
  payment_currency text,
  method text,
  payment_status text default 'recorded',
  payment_reference text default '',
  payment_date date default current_date,
  payment_notes text default ''
)
returns public.travel_booking_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  b_row public.travel_bookings;
  created_payment public.travel_booking_payments;
  recalculated_paid numeric(12, 2);
begin
  if actor_id is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if not private.is_travel_application_active(target_organisation_id) then
    raise exception 'ORBIT Travel is suspended for this organisation' using errcode = '42501';
  end if;

  select * into b_row
  from public.travel_bookings b
  where b.organisation_id = target_organisation_id and b.id = target_booking_id
  for update;
  if not found then
    raise exception 'Booking not found in this organisation' using errcode = 'P0002';
  end if;

  if b_row.owner_id <> actor_id
    and b_row.created_by <> actor_id
    and not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Booking payment permissions required' using errcode = '42501';
  end if;
  if b_row.status = 'cancelled' then
    raise exception 'Payments cannot be recorded on a cancelled booking' using errcode = '22023';
  end if;
  if payment_amount is null or payment_amount <= 0 or payment_amount > 9999999999 then
    raise exception 'Payment amount must be greater than zero' using errcode = '22023';
  end if;
  if payment_currency is distinct from b_row.currency then
    raise exception 'Payment currency must match the booking currency (%)' , b_row.currency using errcode = '22023';
  end if;
  if method not in ('bank_transfer', 'card', 'upi', 'cash', 'cheque', 'other') then
    raise exception 'Unsupported payment method' using errcode = '22023';
  end if;
  if payment_status not in ('pending', 'recorded', 'refunded', 'failed') then
    raise exception 'Unsupported payment status' using errcode = '22023';
  end if;

  insert into public.travel_booking_payments (
    organisation_id, booking_id, amount, currency, payment_method, status, reference, paid_at, notes, created_by
  ) values (
    target_organisation_id, target_booking_id, payment_amount, payment_currency, method,
    payment_status, coalesce(btrim(payment_reference), ''), coalesce(payment_date, current_date),
    coalesce(btrim(payment_notes), ''), actor_id
  )
  returning * into created_payment;

  select coalesce(sum(p.amount) filter (where p.status = 'recorded'), 0)::numeric(12, 2)
  into recalculated_paid
  from public.travel_booking_payments p
  where p.organisation_id = target_organisation_id and p.booking_id = target_booking_id;

  perform set_config('orbit.syncing_booking_payments', 'on', true);
  update public.travel_bookings
  set paid_amount = recalculated_paid
  where id = b_row.id;
  perform set_config('orbit.syncing_booking_payments', '', true);

  return created_payment;
end;
$$;
revoke all on function public.record_travel_booking_payment(uuid, uuid, numeric, text, text, text, text, date, text) from public, anon;
grant execute on function public.record_travel_booking_payment(uuid, uuid, numeric, text, text, text, text, date, text) to authenticated;

create or replace function public.update_travel_payment_status(
  target_organisation_id uuid,
  target_payment_id uuid,
  next_status text
)
returns public.travel_booking_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  p_row public.travel_booking_payments;
  b_row public.travel_bookings;
  allowed boolean;
  recalculated_paid numeric(12, 2);
begin
  if actor_id is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if not private.is_travel_application_active(target_organisation_id) then
    raise exception 'ORBIT Travel is suspended for this organisation' using errcode = '42501';
  end if;
  if next_status not in ('pending', 'recorded', 'refunded', 'failed') then
    raise exception 'Unsupported payment status' using errcode = '22023';
  end if;

  select * into p_row
  from public.travel_booking_payments p
  where p.organisation_id = target_organisation_id and p.id = target_payment_id
  for update;
  if not found then
    raise exception 'Payment record not found' using errcode = 'P0002';
  end if;

  select * into b_row
  from public.travel_bookings b
  where b.organisation_id = target_organisation_id and b.id = p_row.booking_id
  for update;

  if b_row.owner_id <> actor_id
    and b_row.created_by <> actor_id
    and not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Booking payment permissions required' using errcode = '42501';
  end if;

  if next_status is distinct from p_row.status then
    allowed := case p_row.status
      when 'pending' then next_status in ('recorded', 'failed')
      when 'recorded' then next_status in ('refunded')
      else false
    end;
    if not allowed then
      raise exception 'Invalid payment transition from % to %', p_row.status, next_status using errcode = '22023';
    end if;
  end if;

  update public.travel_booking_payments
  set status = next_status
  where id = p_row.id
  returning * into p_row;

  select coalesce(sum(p.amount) filter (where p.status = 'recorded'), 0)::numeric(12, 2)
  into recalculated_paid
  from public.travel_booking_payments p
  where p.organisation_id = target_organisation_id and p.booking_id = p_row.booking_id;

  perform set_config('orbit.syncing_booking_payments', 'on', true);
  update public.travel_bookings
  set paid_amount = recalculated_paid
  where id = p_row.booking_id;
  perform set_config('orbit.syncing_booking_payments', '', true);

  return p_row;
end;
$$;
revoke all on function public.update_travel_payment_status(uuid, uuid, text) from public, anon;
grant execute on function public.update_travel_payment_status(uuid, uuid, text) to authenticated;

create or replace function public.get_travel_dashboard_summary(
  target_organisation_id uuid,
  period_kind text default 'month'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  period_start timestamptz;
  enq_total integer;
  enq_new integer;
  enq_confirmed integer;
  quotes_sent integer;
  quotes_accepted_count integer;
  quotes_accepted_value numeric(12, 2);
  bookings_active integer;
  bookings_value numeric(12, 2);
  payments_collected numeric(12, 2);
  active_suppliers integer;
  total_customers integer;
  status_breakdown jsonb;
  admin_financials jsonb := null;
begin
  if auth.uid() is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if period_kind not in ('month', 'year') then
    raise exception 'Period must be month or year' using errcode = '22023';
  end if;

  period_start := case
    when period_kind = 'year' then date_trunc('year', now())
    else date_trunc('month', now())
  end;

  select
    count(*) filter (where e.created_at >= period_start)::integer,
    count(*) filter (where e.status = 'new')::integer,
    count(*) filter (where e.status = 'confirmed')::integer
  into enq_total, enq_new, enq_confirmed
  from public.travel_enquiries e
  where e.organisation_id = target_organisation_id;

  select
    jsonb_build_object(
      'new', count(*) filter (where e.status = 'new' and e.created_at >= period_start),
      'quoted', count(*) filter (where e.status = 'quoted' and e.created_at >= period_start),
      'in_progress', count(*) filter (where e.status = 'in_progress' and e.created_at >= period_start),
      'confirmed', count(*) filter (where e.status = 'confirmed' and e.created_at >= period_start)
    )
  into status_breakdown
  from public.travel_enquiries e
  where e.organisation_id = target_organisation_id;

  select
    count(*) filter (where q.status = 'sent' and q.created_at >= period_start)::integer,
    count(*) filter (where q.status = 'accepted' and q.created_at >= period_start)::integer,
    coalesce(sum(q.total_amount) filter (where q.status = 'accepted' and q.created_at >= period_start), 0)::numeric(12, 2)
  into quotes_sent, quotes_accepted_count, quotes_accepted_value
  from public.travel_quotations q
  where q.organisation_id = target_organisation_id;

  select
    count(*) filter (where b.status in ('pending', 'confirmed', 'in_progress'))::integer,
    coalesce(sum(b.total_amount) filter (where b.status <> 'cancelled' and b.created_at >= period_start), 0)::numeric(12, 2)
  into bookings_active, bookings_value
  from public.travel_bookings b
  where b.organisation_id = target_organisation_id;

  select
    coalesce(sum(p.amount) filter (where p.status = 'recorded' and p.paid_at >= period_start::date), 0)::numeric(12, 2)
  into payments_collected
  from public.travel_booking_payments p
  where p.organisation_id = target_organisation_id;

  select count(*)::integer into active_suppliers
  from public.travel_suppliers s
  where s.organisation_id = target_organisation_id and s.status = 'active';

  select count(*)::integer into total_customers
  from public.travel_customers c
  where c.organisation_id = target_organisation_id;

  if private.is_organisation_admin(target_organisation_id) then
    select jsonb_build_object(
      'quotation_internal_cost', coalesce(sum(f.internal_cost), 0)::numeric(12, 2),
      'quotation_projected_profit', coalesce(sum(f.profit_amount), 0)::numeric(12, 2)
    )
    into admin_financials
    from public.travel_quotation_financials f
    where f.organisation_id = target_organisation_id and f.created_at >= period_start;
  end if;

  return jsonb_build_object(
    'enquiries_in_period', enq_total,
    'enquiries_new_total', enq_new,
    'enquiries_confirmed_total', enq_confirmed,
    'enquiries_total', (select count(*)::integer from public.travel_enquiries where organisation_id = target_organisation_id),
    'quotations_sent_in_period', quotes_sent,
    'quotations_accepted_count', quotes_accepted_count,
    'quotations_accepted_value', quotes_accepted_value,
    'bookings_active', bookings_active,
    'bookings_value_in_period', bookings_value,
    'payments_collected_in_period', payments_collected,
    'active_suppliers', active_suppliers,
    'total_customers', total_customers,
    'enquiry_status_breakdown', status_breakdown,
    'admin_financials', admin_financials
  );
end;
$$;
revoke all on function public.get_travel_dashboard_summary(uuid, text) from public, anon;
grant execute on function public.get_travel_dashboard_summary(uuid, text) to authenticated;
