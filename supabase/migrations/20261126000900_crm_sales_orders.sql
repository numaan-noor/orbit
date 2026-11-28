-- Sales orders retain a commercial snapshot of the accepted quote and are not invoices.
create table public.crm_sales_orders (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  order_number bigint generated always as identity,
  quote_id uuid not null,
  opportunity_id uuid,
  account_id uuid,
  contact_id uuid,
  status text not null default 'confirmed' check (status in ('confirmed','processing','fulfilled','cancelled')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(14,2) not null check (subtotal >= 0),
  discount_amount numeric(14,2) not null check (discount_amount >= 0),
  tax_amount numeric(14,2) not null check (tax_amount >= 0),
  total_amount numeric(14,2) not null check (total_amount >= 0),
  expected_delivery_date date,
  created_by uuid not null references auth.users(id) on delete restrict,
  owner_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,order_number),
  unique (organisation_id,quote_id),
  foreign key (organisation_id,quote_id) references public.crm_quotes(organisation_id,id) on delete restrict,
  foreign key (organisation_id,opportunity_id) references public.crm_opportunities(organisation_id,id) on delete set null (opportunity_id),
  foreign key (organisation_id,account_id) references public.crm_accounts(organisation_id,id) on delete set null (account_id),
  foreign key (organisation_id,contact_id) references public.crm_contacts(organisation_id,id) on delete set null (contact_id),
  foreign key (organisation_id,owner_id) references public.organisation_memberships(organisation_id,user_id) on delete set null (owner_id)
);
create index crm_sales_orders_org_created_idx on public.crm_sales_orders(organisation_id,created_at desc);
alter table public.crm_sales_orders enable row level security;
revoke all on public.crm_sales_orders from anon,authenticated;
grant select on public.crm_sales_orders to authenticated;
create policy "CRM opportunity roles view orders" on public.crm_sales_orders for select to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.view_all') or
    (private.has_crm_permission(organisation_id,'opportunities.view_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))));
create trigger crm_sales_orders_touch_audit before insert or update or delete on public.crm_sales_orders
  for each row execute function private.crm_touch_and_audit();

create table public.crm_sales_order_line_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  sku text,
  name text not null,
  description text not null default '',
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null check (discount_percent between 0 and 100),
  tax_rate numeric(5,2) not null check (tax_rate between 0 and 100),
  line_total numeric(16,2) generated always as (round(quantity*unit_price*(1-discount_percent/100)*(1+tax_rate/100),2)) stored,
  created_at timestamptz not null default now(),
  foreign key (organisation_id,order_id) references public.crm_sales_orders(organisation_id,id) on delete cascade,
  foreign key (organisation_id,product_id) references public.crm_products(organisation_id,id) on delete set null (product_id)
);
create index crm_sales_order_lines_order_idx on public.crm_sales_order_line_items(organisation_id,order_id);
alter table public.crm_sales_order_line_items enable row level security;
revoke all on public.crm_sales_order_line_items from anon,authenticated;
grant select on public.crm_sales_order_line_items to authenticated;
create policy "CRM opportunity roles view order lines" on public.crm_sales_order_line_items for select to authenticated
  using (exists (select 1 from public.crm_sales_orders o where o.organisation_id=crm_sales_order_line_items.organisation_id and o.id=crm_sales_order_line_items.order_id
    and (private.has_crm_permission(o.organisation_id,'opportunities.view_all') or
      (private.has_crm_permission(o.organisation_id,'opportunities.view_own') and (o.owner_id=(select auth.uid()) or o.created_by=(select auth.uid()))))));

create or replace function public.crm_convert_accepted_quote_to_order(target_organisation_id uuid,target_quote_id uuid,target_expected_delivery_date date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare q public.crm_quotes%rowtype; new_order_id uuid;
begin
  if not private.is_organisation_member(target_organisation_id) or not private.has_crm_permission(target_organisation_id,'opportunities.create') then
    raise exception 'Not authorised to create sales orders' using errcode='42501';
  end if;
  select * into q from public.crm_quotes where organisation_id=target_organisation_id and id=target_quote_id for update;
  if not found or q.status <> 'accepted' then
    raise exception 'Only an accepted quotation can be converted into an order' using errcode='22023';
  end if;
  if not (private.has_crm_permission(target_organisation_id,'opportunities.view_all') or
      (private.has_crm_permission(target_organisation_id,'opportunities.view_own') and (q.owner_id=auth.uid() or q.created_by=auth.uid()))) then
    raise exception 'Quotation is unavailable' using errcode='42501';
  end if;
  insert into public.crm_sales_orders(organisation_id,quote_id,opportunity_id,account_id,contact_id,currency,subtotal,discount_amount,tax_amount,total_amount,expected_delivery_date,created_by,owner_id)
  values(target_organisation_id,q.id,q.opportunity_id,q.account_id,q.contact_id,q.currency,q.subtotal,q.discount_amount,q.tax_amount,q.total_amount,target_expected_delivery_date,auth.uid(),coalesce(q.owner_id,auth.uid()))
  returning id into new_order_id;
  insert into public.crm_sales_order_line_items(organisation_id,order_id,product_id,sku,name,description,quantity,unit_price,discount_percent,tax_rate)
  select organisation_id,new_order_id,product_id,sku,name,description,quantity,unit_price,discount_percent,tax_rate
  from public.crm_quote_line_items where organisation_id=target_organisation_id and quote_id=q.id;
  return new_order_id;
end $$;
revoke all on function public.crm_convert_accepted_quote_to_order(uuid,uuid,date) from public,anon;
grant execute on function public.crm_convert_accepted_quote_to_order(uuid,uuid,date) to authenticated;

create or replace function public.crm_update_sales_order_status(target_organisation_id uuid,target_order_id uuid,next_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare current_status text; order_owner uuid; order_creator uuid;
begin
  select status,owner_id,created_by into current_status,order_owner,order_creator
  from public.crm_sales_orders where organisation_id=target_organisation_id and id=target_order_id for update;
  if not found or not (private.has_crm_permission(target_organisation_id,'opportunities.edit_all') or
      (private.has_crm_permission(target_organisation_id,'opportunities.edit_own') and (order_owner=auth.uid() or order_creator=auth.uid()))) then
    raise exception 'Sales order is unavailable for editing' using errcode='42501';
  end if;
  if not ((current_status='confirmed' and next_status in ('processing','cancelled')) or
      (current_status='processing' and next_status in ('fulfilled','cancelled'))) then
    raise exception 'Invalid sales order status transition' using errcode='22023';
  end if;
  update public.crm_sales_orders set status=next_status where organisation_id=target_organisation_id and id=target_order_id;
end $$;
revoke all on function public.crm_update_sales_order_status(uuid,uuid,text) from public,anon;
grant execute on function public.crm_update_sales_order_status(uuid,uuid,text) to authenticated;
