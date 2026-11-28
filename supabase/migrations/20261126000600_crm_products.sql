-- Product/service catalogue and opportunity line items with tenant-safe totals.
create table public.crm_products (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  sku text check (sku is null or char_length(sku) <= 80),
  name text not null check (char_length(btrim(name)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 10000),
  category text not null default '' check (char_length(category) <= 100),
  product_type text not null default 'product' check (product_type in ('product','service')),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  discount_eligible boolean not null default true,
  status text not null default 'active' check (status in ('active','inactive')),
  image_url text,
  custom_fields jsonb not null default '{}'::jsonb check (jsonb_typeof(custom_fields)='object'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,sku)
);
create index crm_products_org_status_idx on public.crm_products(organisation_id,status,name);
alter table public.crm_products enable row level security;
revoke all on public.crm_products from anon,authenticated;
grant select,insert,update,delete on public.crm_products to authenticated;
create policy "CRM roles view products" on public.crm_products for select to authenticated
  using (private.has_crm_permission(organisation_id,'products.view_all'));
create policy "CRM roles create products" on public.crm_products for insert to authenticated
  with check (private.has_crm_permission(organisation_id,'products.manage') and created_by=(select auth.uid()));
create policy "CRM roles update products" on public.crm_products for update to authenticated
  using (private.has_crm_permission(organisation_id,'products.manage'))
  with check (private.has_crm_permission(organisation_id,'products.manage'));
create policy "CRM roles delete products" on public.crm_products for delete to authenticated
  using (private.has_crm_permission(organisation_id,'products.manage'));
create trigger crm_products_touch_audit before insert or update or delete on public.crm_products
  for each row execute function private.crm_touch_and_audit();
create or replace function private.crm_prevent_product_deactivation_with_deals()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status='active' and new.status='inactive' and exists(select 1 from public.crm_opportunity_products l where l.organisation_id=old.organisation_id and l.product_id=old.id) then
    raise exception 'This catalogue item is used by an opportunity and cannot be deactivated' using errcode='23503';
  end if;
  return new;
end $$;
revoke all on function private.crm_prevent_product_deactivation_with_deals() from public,anon,authenticated;
create trigger crm_products_prevent_deactivation before update of status on public.crm_products
  for each row execute function private.crm_prevent_product_deactivation_with_deals();

create table public.crm_opportunity_products (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  opportunity_id uuid not null,
  product_id uuid not null,
  sku text,
  name text not null check (char_length(btrim(name)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 10000),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  line_total numeric(16,2) generated always as (round(quantity * unit_price * (1 - discount_percent / 100) * (1 + tax_rate / 100),2)) stored,
  created_at timestamptz not null default now(),
  unique (organisation_id,id),
  foreign key (organisation_id,opportunity_id) references public.crm_opportunities(organisation_id,id) on delete cascade,
  foreign key (organisation_id,product_id) references public.crm_products(organisation_id,id) on delete restrict
);
create index crm_opportunity_products_deal_idx on public.crm_opportunity_products(organisation_id,opportunity_id);
alter table public.crm_opportunity_products enable row level security;
revoke all on public.crm_opportunity_products from anon,authenticated;
grant select on public.crm_opportunity_products to authenticated;
revoke insert,update,delete on public.crm_opportunity_products from authenticated;
create policy "CRM roles view opportunity products" on public.crm_opportunity_products for select to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_products.organisation_id and o.id=crm_opportunity_products.opportunity_id
    and (private.has_crm_permission(o.organisation_id,'opportunities.view_all') or (private.has_crm_permission(o.organisation_id,'opportunities.view_own') and (o.owner_id=(select auth.uid()) or o.created_by=(select auth.uid()))))));
create policy "CRM roles manage opportunity products" on public.crm_opportunity_products for all to authenticated
  using (exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_products.organisation_id and o.id=crm_opportunity_products.opportunity_id
    and (private.has_crm_permission(o.organisation_id,'opportunities.edit_all') or (private.has_crm_permission(o.organisation_id,'opportunities.edit_own') and (o.owner_id=(select auth.uid()) or o.created_by=(select auth.uid()))))))
  with check (private.has_crm_permission(organisation_id,'products.view_all') and exists(select 1 from public.crm_opportunities o where o.organisation_id=crm_opportunity_products.organisation_id and o.id=crm_opportunity_products.opportunity_id
    and (private.has_crm_permission(o.organisation_id,'opportunities.edit_all') or (private.has_crm_permission(o.organisation_id,'opportunities.edit_own') and (o.owner_id=(select auth.uid()) or o.created_by=(select auth.uid()))))));

-- Only platform/CRM administrators and organisation administrators manage the catalogue.
create or replace function private.has_crm_permission(target_organisation_id uuid, requested_permission text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare assigned_role text;
begin
  if not private.is_organisation_member(target_organisation_id) then return false; end if;
  if private.is_organisation_admin(target_organisation_id) then return true; end if;
  select r.role into assigned_role from public.crm_membership_roles r where r.organisation_id=target_organisation_id and r.user_id=auth.uid();
  assigned_role := coalesce(assigned_role,'sales_representative');
  return case assigned_role
    when 'crm_admin' then true
    when 'sales_manager' then requested_permission = any(array[
      'leads.view_all','leads.create','leads.edit_all','leads.delete','leads.assign','leads.convert',
      'accounts.view_all','accounts.create','accounts.edit_all','accounts.delete','contacts.view_all','contacts.create','contacts.edit_all','contacts.delete',
      'opportunities.view_all','opportunities.create','opportunities.edit_all','opportunities.delete','pipelines.view','pipelines.manage',
      'activities.view_all','activities.create','activities.edit_all','activities.delete','reports.view_all','records.export','products.view_all'
    ])
    when 'sales_representative' then requested_permission = any(array[
      'leads.view_own','leads.create','leads.edit_own','leads.convert','accounts.view_own','accounts.create','accounts.edit_own',
      'contacts.view_own','contacts.create','contacts.edit_own','opportunities.view_own','opportunities.create','opportunities.edit_own',
      'pipelines.view','activities.view_own','activities.create','activities.edit_own','reports.view_self','records.export','products.view_all'
    ])
    when 'marketing_manager' then requested_permission = any(array[
      'leads.view_all','leads.create','leads.edit_all','leads.assign','contacts.view_all','contacts.create','contacts.edit_all',
      'accounts.view_all','campaigns.view_all','campaigns.manage','reports.marketing','records.export','pipelines.view'
    ])
    when 'support_agent' then requested_permission = any(array[
      'contacts.view_all','accounts.view_all','tickets.view_all','tickets.create','tickets.edit_all','activities.view_all','activities.create','pipelines.view'
    ])
    when 'read_only' then requested_permission = any(array[
      'leads.view_all','contacts.view_all','accounts.view_all','opportunities.view_all','activities.view_all','reports.view_all','pipelines.view','products.view_all'
    ])
    else false
  end;
end $$;
revoke all on function private.has_crm_permission(uuid,text) from public,anon;
grant execute on function private.has_crm_permission(uuid,text) to authenticated;
drop policy "Members can view their own membership and admins can view their team" on public.organisation_memberships;
create policy "Members and authorised CRM admins view organisation team" on public.organisation_memberships for select to authenticated
  using (user_id=(select auth.uid()) or private.is_organisation_admin(organisation_id)
    or private.has_crm_permission(organisation_id,'users.manage'));

create or replace function public.save_crm_opportunity_products(target_organisation_id uuid,target_opportunity_id uuid,line_items jsonb)
returns numeric language plpgsql security definer set search_path = '' as $$
declare deal public.crm_opportunities%rowtype; expected_count integer; inserted_count integer; total numeric;
begin
  if line_items is null or jsonb_typeof(line_items) is distinct from 'array' then
    raise exception 'Opportunity products must be supplied as an array' using errcode='22023';
  end if;
  if jsonb_array_length(line_items) > 100 then
    raise exception 'Provide at most 100 opportunity products' using errcode='22023';
  end if;
  select * into deal from public.crm_opportunities o where o.organisation_id=target_organisation_id and o.id=target_opportunity_id for update;
  if not found or not (private.has_crm_permission(target_organisation_id,'opportunities.edit_all') or
    (private.has_crm_permission(target_organisation_id,'opportunities.edit_own') and (deal.owner_id=auth.uid() or deal.created_by=auth.uid()))) then
    raise exception 'Opportunity is not accessible for editing' using errcode='42501';
  end if;
  if not private.has_crm_permission(target_organisation_id,'products.view_all') then
    raise exception 'Product access is required to add opportunity line items' using errcode='42501';
  end if;
  select count(*) into expected_count from jsonb_to_recordset(line_items) as x(product_id uuid,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric);
  if exists(select 1 from jsonb_to_recordset(line_items) as x(product_id uuid,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric)
      where product_id is null or quantity is null or quantity <= 0 or unit_price is null or unit_price < 0
        or coalesce(discount_percent,0) not between 0 and 100 or coalesce(tax_rate,0) not between 0 and 100) then
    raise exception 'Invalid product quantity, price, discount, or tax rate' using errcode='22023';
  end if;
  if (select count(*) from jsonb_to_recordset(line_items) as x(product_id uuid)
      join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id and p.status='active') <> expected_count then
    raise exception 'One or more products are unavailable in this organisation' using errcode='23503';
  end if;
  if exists(select 1 from jsonb_to_recordset(line_items) as x(product_id uuid,discount_percent numeric)
      join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id
      where coalesce(x.discount_percent,0)>0 and not p.discount_eligible) then
    raise exception 'A selected product does not allow discounts' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_to_recordset(line_items) as x(product_id uuid)
      join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id
      where p.currency<>deal.currency) then
    raise exception 'Opportunity products must use the opportunity currency' using errcode='22023';
  end if;
  delete from public.crm_opportunity_products where organisation_id=target_organisation_id and opportunity_id=target_opportunity_id;
  insert into public.crm_opportunity_products(organisation_id,opportunity_id,product_id,sku,name,description,quantity,unit_price,discount_percent,tax_rate)
  select target_organisation_id,target_opportunity_id,p.id,p.sku,p.name,p.description,x.quantity,x.unit_price,coalesce(x.discount_percent,0),coalesce(x.tax_rate,p.tax_rate)
    from jsonb_to_recordset(line_items) as x(product_id uuid,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric)
    join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id and p.status='active';
  select coalesce(sum(line_total),0) into total from public.crm_opportunity_products where organisation_id=target_organisation_id and opportunity_id=target_opportunity_id;
  update public.crm_opportunities set amount=total where organisation_id=target_organisation_id and id=target_opportunity_id;
  return total;
end $$;
revoke all on function public.save_crm_opportunity_products(uuid,uuid,jsonb) from public,anon;
grant execute on function public.save_crm_opportunity_products(uuid,uuid,jsonb) to authenticated;
