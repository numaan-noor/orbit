-- Figma handoff's workspace, Travel dashboard, enquiry and quotation screens backed by tenant data.

alter table public.organisations
  add column updated_at timestamptz not null default now();

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  description text not null,
  category text not null,
  is_available boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.organisation_applications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'suspended')),
  activated_by uuid not null references auth.users(id) on delete restrict,
  activated_at timestamptz not null default now(),
  unique (organisation_id, application_id)
);

insert into public.applications (slug, name, description, category, is_available)
values ('travel', 'ORBIT Travel', 'Enquiries, itineraries and quotations for travel businesses.', 'Travel', true)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  is_available = excluded.is_available;

insert into public.organisation_applications(organisation_id, application_id, activated_by)
select o.id, a.id, o.created_by
from public.organisations o
cross join public.applications a
where a.slug = 'travel' and a.is_available
on conflict (organisation_id, application_id) do nothing;

alter table public.applications enable row level security;
alter table public.organisation_applications enable row level security;
create policy "Authenticated users can view available applications"
  on public.applications for select to authenticated using (is_available);
create policy "Organisation members can view their application activations"
  on public.organisation_applications for select to authenticated
  using (private.is_organisation_member(organisation_id));
revoke all on public.applications, public.organisation_applications from anon, authenticated;
grant select on public.applications, public.organisation_applications to authenticated;

-- New workspaces begin with the first ORBIT application enabled in the same transaction.
create or replace function public.create_organisation(organisation_name text, organisation_slug text)
returns public.organisations
language plpgsql security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  created_organisation public.organisations;
  normalized_slug text := lower(btrim(organisation_slug));
  travel_application_id uuid;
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

  select id into strict travel_application_id from public.applications
  where slug = 'travel' and is_available;
  insert into public.organisation_applications(organisation_id, application_id, activated_by)
  values (created_organisation.id, travel_application_id, current_user_id);

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values
    (created_organisation.id, current_user_id, 'organisation.created', 'organisation', created_organisation.id),
    (created_organisation.id, current_user_id, 'application.activated', 'application', travel_application_id);

  return created_organisation;
end;
$$;
revoke all on function public.create_organisation(text, text) from public, anon;
grant execute on function public.create_organisation(text, text) to authenticated;

create or replace function public.update_organisation_details(
  target_organisation_id uuid,
  organisation_name text,
  organisation_slug text
)
returns public.organisations
language plpgsql security definer
set search_path = ''
as $$
declare
  updated_organisation public.organisations;
  normalized_slug text := lower(btrim(organisation_slug));
begin
  if auth.uid() is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;
  if char_length(btrim(organisation_name)) not between 2 and 120 then
    raise exception 'Organisation name must be between 2 and 120 characters' using errcode = '22023';
  end if;
  if char_length(normalized_slug) not between 2 and 60
    or normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Use 2-60 lowercase letters, numbers, and single hyphens in the URL name' using errcode = '22023';
  end if;

  update public.organisations
  set name = btrim(organisation_name), slug = normalized_slug, updated_at = now()
  where id = target_organisation_id
  returning * into updated_organisation;
  if not found then
    raise exception 'Organisation not found' using errcode = 'P0002';
  end if;

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values (target_organisation_id, auth.uid(), 'organisation.updated', 'organisation', target_organisation_id);
  return updated_organisation;
end;
$$;
revoke all on function public.update_organisation_details(uuid, text, text) from public, anon;
grant execute on function public.update_organisation_details(uuid, text, text) to authenticated;

create table public.travel_enquiries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 120),
  customer_email text not null check (
    char_length(customer_email) between 3 and 254
    and customer_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 32),
  destination text not null check (char_length(btrim(destination)) between 2 and 160),
  departure_date date not null,
  return_date date not null,
  traveller_count integer not null check (traveller_count between 1 and 100),
  budget_amount numeric(12, 2) check (budget_amount is null or budget_amount >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  source text not null default 'Website' check (char_length(source) between 1 and 80),
  status text not null default 'new' check (status in ('new', 'contacted', 'quoted', 'in_progress', 'confirmed', 'lost')),
  notes text not null default '' check (char_length(notes) <= 5000),
  created_by uuid not null references auth.users(id) on delete restrict,
  assigned_to uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, assigned_to)
    references public.organisation_memberships(organisation_id, user_id) on delete set null (assigned_to),
  check (return_date >= departure_date)
);
create index travel_enquiries_org_created_idx on public.travel_enquiries(organisation_id, created_at desc);
create index travel_enquiries_org_status_idx on public.travel_enquiries(organisation_id, status, departure_date);
alter table public.travel_enquiries enable row level security;
create policy "Members can read enquiries in their organisation"
  on public.travel_enquiries for select to authenticated
  using (private.is_organisation_member(organisation_id));
create policy "Members can create enquiries in their organisation"
  on public.travel_enquiries for insert to authenticated
  with check (private.is_organisation_member(organisation_id) and created_by = (select auth.uid()));
create policy "Owners and enquiry creators can update organisation enquiries"
  on public.travel_enquiries for update to authenticated
  using (private.is_organisation_member(organisation_id)
    and (created_by = (select auth.uid()) or private.is_organisation_admin(organisation_id)))
  with check (private.is_organisation_member(organisation_id)
    and (created_by = (select auth.uid()) or private.is_organisation_admin(organisation_id)));
create policy "Organisation administrators can delete enquiries"
  on public.travel_enquiries for delete to authenticated
  using (private.is_organisation_admin(organisation_id));
revoke all on public.travel_enquiries from anon, authenticated;
grant select, insert, update, delete on public.travel_enquiries to authenticated;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_updated_at() from public, anon, authenticated;
create trigger travel_enquiries_touch_updated_at
  before update on public.travel_enquiries
  for each row execute function private.touch_updated_at();

create or replace function private.audit_travel_enquiry()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  changed_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    (changed_row ->> 'organisation_id')::uuid,
    auth.uid(),
    'travel_enquiry.' || lower(tg_op),
    'travel_enquiry',
    (changed_row ->> 'id')::uuid,
    jsonb_build_object('status', changed_row -> 'status')
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.audit_travel_enquiry() from public, anon, authenticated;
create trigger travel_enquiries_audit
  after insert or update or delete on public.travel_enquiries
  for each row execute function private.audit_travel_enquiry();

create table public.travel_quotations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  enquiry_id uuid not null,
  quotation_number text not null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired')),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  line_items jsonb not null check (jsonb_typeof(line_items) = 'array'),
  itinerary_days jsonb not null default '[]'::jsonb check (jsonb_typeof(itinerary_days) = 'array'),
  inclusions text not null default '' check (char_length(inclusions) <= 5000),
  exclusions text not null default '' check (char_length(exclusions) <= 5000),
  terms text not null default '' check (char_length(terms) <= 5000),
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  discount_amount numeric(12, 2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  internal_cost numeric(12, 2) not null check (internal_cost >= 0),
  profit_amount numeric(12, 2) not null,
  valid_until date,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (organisation_id, quotation_number),
  foreign key (organisation_id, enquiry_id)
    references public.travel_enquiries(organisation_id, id) on delete restrict
);
create index travel_quotations_org_created_idx on public.travel_quotations(organisation_id, created_at desc);
create index travel_quotations_org_status_idx on public.travel_quotations(organisation_id, status, created_at desc);
alter table public.travel_quotations enable row level security;
create policy "Members can read quotations in their organisation"
  on public.travel_quotations for select to authenticated
  using (private.is_organisation_member(organisation_id));
revoke all on public.travel_quotations from anon, authenticated;
grant select on public.travel_quotations to authenticated;

create trigger travel_quotations_touch_updated_at
  before update on public.travel_quotations
  for each row execute function private.touch_updated_at();

create or replace function public.create_travel_quotation(
  target_enquiry_id uuid,
  quotation_items jsonb,
  quotation_days jsonb default '[]'::jsonb,
  discount numeric default 0,
  valid_through date default null,
  quotation_inclusions text default '',
  quotation_exclusions text default '',
  quotation_terms text default ''
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  target_organisation_id uuid;
  item jsonb;
  item_description text;
  item_quantity numeric;
  item_cost numeric;
  item_price numeric;
  calculated_subtotal numeric(12, 2) := 0;
  calculated_cost numeric(12, 2) := 0;
  calculated_total numeric(12, 2);
  new_quotation_id uuid;
  new_quotation_number text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select e.organisation_id into target_organisation_id
  from public.travel_enquiries e
  where e.id = target_enquiry_id and private.is_organisation_member(e.organisation_id);
  if target_organisation_id is null then
    raise exception 'Enquiry not found in an accessible organisation' using errcode = '42501';
  end if;
  if quotation_items is null or jsonb_typeof(quotation_items) is distinct from 'array'
    or jsonb_array_length(quotation_items) not between 1 and 50 then
    raise exception 'A quotation needs between 1 and 50 cost rows' using errcode = '22023';
  end if;
  if quotation_days is null or jsonb_typeof(quotation_days) is distinct from 'array'
    or jsonb_array_length(quotation_days) > 30 then
    raise exception 'An itinerary can contain at most 30 days' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(quotation_days) as day(value)
    where jsonb_typeof(day.value) is distinct from 'string'
      or char_length(btrim(day.value #>> '{}')) not between 1 and 180
  ) then
    raise exception 'Itinerary day labels must be between 1 and 180 characters' using errcode = '22023';
  end if;

  for item in select value from jsonb_array_elements(quotation_items)
  loop
    if jsonb_typeof(item) is distinct from 'object'
      or jsonb_typeof(item -> 'description') is distinct from 'string'
      or char_length(btrim(item ->> 'description')) not between 1 and 180
      or jsonb_typeof(item -> 'quantity') is distinct from 'number'
      or jsonb_typeof(item -> 'unit_cost') is distinct from 'number'
      or jsonb_typeof(item -> 'unit_price') is distinct from 'number' then
      raise exception 'Each cost row needs a description, quantity, cost and selling price' using errcode = '22023';
    end if;
    item_description := btrim(item ->> 'description');
    item_quantity := (item ->> 'quantity')::numeric;
    item_cost := (item ->> 'unit_cost')::numeric;
    item_price := (item ->> 'unit_price')::numeric;
    if item_quantity <= 0 or item_quantity > 9999
      or item_cost < 0 or item_cost > 100000000
      or item_price < 0 or item_price > 100000000 then
      raise exception 'Quantity and prices are outside the allowed range' using errcode = '22023';
    end if;
    calculated_cost := calculated_cost + item_quantity * item_cost;
    calculated_subtotal := calculated_subtotal + item_quantity * item_price;
  end loop;

  if calculated_subtotal > 9999999999 or calculated_cost > 9999999999
    or discount is null or discount < 0 or discount > calculated_subtotal then
    raise exception 'Discount or quotation totals are outside the allowed range' using errcode = '22023';
  end if;
  if valid_through is not null and valid_through < current_date then
    raise exception 'Quotation validity cannot be in the past' using errcode = '22023';
  end if;
  if char_length(coalesce(quotation_inclusions, '')) > 5000
    or char_length(coalesce(quotation_exclusions, '')) > 5000
    or char_length(coalesce(quotation_terms, '')) > 5000 then
    raise exception 'Quotation terms must be 5,000 characters or less' using errcode = '22023';
  end if;
  calculated_total := calculated_subtotal - discount;
  new_quotation_number := 'QT-' || to_char(current_date, 'YYYY') || '-'
    || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.travel_quotations (
    organisation_id, enquiry_id, quotation_number, currency, line_items, itinerary_days,
    inclusions, exclusions, terms,
    subtotal, discount_amount, total_amount, internal_cost, profit_amount, valid_until, created_by
  ) values (
    target_organisation_id, target_enquiry_id, new_quotation_number, 'INR', quotation_items, quotation_days,
    coalesce(quotation_inclusions, ''), coalesce(quotation_exclusions, ''), coalesce(quotation_terms, ''),
    calculated_subtotal, discount, calculated_total, calculated_cost, calculated_total - calculated_cost,
    valid_through, current_user_id
  ) returning id into new_quotation_id;

  update public.travel_enquiries
  set status = 'quoted'
  where id = target_enquiry_id and status in ('new', 'contacted');

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id, current_user_id, 'travel_quotation.created', 'travel_quotation', new_quotation_id,
    jsonb_build_object('quotation_number', new_quotation_number, 'total_amount', calculated_total)
  );
  return new_quotation_id;
end;
$$;
revoke all on function public.create_travel_quotation(uuid, jsonb, jsonb, numeric, date, text, text, text) from public, anon;
grant execute on function public.create_travel_quotation(uuid, jsonb, jsonb, numeric, date, text, text, text) to authenticated;
