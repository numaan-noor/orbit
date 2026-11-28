-- CRM proposals with immutable saved-version snapshots and delivery-safe status changes.
create table public.crm_quotes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  quote_number bigint generated always as identity,
  version integer not null default 1 check (version > 0),
  account_id uuid,
  contact_id uuid,
  opportunity_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 180),
  status text not null default 'draft' check (status in ('draft','sent','accepted','rejected','expired')),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  valid_until date,
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  terms text not null default '' check (char_length(terms) <= 10000),
  notes text not null default '' check (char_length(notes) <= 10000),
  owner_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,quote_number),
  foreign key (organisation_id,account_id) references public.crm_accounts(organisation_id,id) on delete set null (account_id),
  foreign key (organisation_id,contact_id) references public.crm_contacts(organisation_id,id) on delete set null (contact_id),
  foreign key (organisation_id,opportunity_id) references public.crm_opportunities(organisation_id,id) on delete set null (opportunity_id),
  foreign key (organisation_id,owner_id) references public.organisation_memberships(organisation_id,user_id) on delete set null (owner_id)
);
create index crm_quotes_org_created_idx on public.crm_quotes(organisation_id,created_at desc);
create index crm_quotes_opportunity_idx on public.crm_quotes(organisation_id,opportunity_id);
alter table public.crm_quotes enable row level security;
revoke all on public.crm_quotes from anon,authenticated;
grant select on public.crm_quotes to authenticated;
create policy "CRM opportunity roles view quotes" on public.crm_quotes for select to authenticated
  using (private.has_crm_permission(organisation_id,'opportunities.view_all') or (private.has_crm_permission(organisation_id,'opportunities.view_own') and (owner_id=(select auth.uid()) or created_by=(select auth.uid()))));
create trigger crm_quotes_touch_audit before insert or update or delete on public.crm_quotes
  for each row execute function private.crm_touch_and_audit();

create table public.crm_quote_line_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  quote_id uuid not null,
  product_id uuid,
  sku text,
  name text not null check (char_length(btrim(name)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 10000),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  line_total numeric(16,2) generated always as (round(quantity*unit_price*(1-discount_percent/100)*(1+tax_rate/100),2)) stored,
  created_at timestamptz not null default now(),
  unique (organisation_id,id),
  foreign key (organisation_id,quote_id) references public.crm_quotes(organisation_id,id) on delete cascade,
  foreign key (organisation_id,product_id) references public.crm_products(organisation_id,id) on delete set null (product_id)
);
create index crm_quote_line_items_quote_idx on public.crm_quote_line_items(organisation_id,quote_id);
alter table public.crm_quote_line_items enable row level security;
revoke all on public.crm_quote_line_items from anon,authenticated;
grant select on public.crm_quote_line_items to authenticated;
create policy "CRM opportunity roles view quote lines" on public.crm_quote_line_items for select to authenticated
  using (exists(select 1 from public.crm_quotes q where q.organisation_id=crm_quote_line_items.organisation_id and q.id=crm_quote_line_items.quote_id
    and (private.has_crm_permission(q.organisation_id,'opportunities.view_all') or (private.has_crm_permission(q.organisation_id,'opportunities.view_own') and (q.owner_id=(select auth.uid()) or q.created_by=(select auth.uid()))))));

create or replace function private.crm_prevent_product_deactivation_with_deals()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status='active' and new.status='inactive' and (
    exists(select 1 from public.crm_opportunity_products l where l.organisation_id=old.organisation_id and l.product_id=old.id)
    or exists(select 1 from public.crm_quote_line_items l where l.organisation_id=old.organisation_id and l.product_id=old.id)
  ) then
    raise exception 'This catalogue item is used in a quote or opportunity and cannot be deactivated' using errcode='23503';
  end if;
  return new;
end $$;
revoke all on function private.crm_prevent_product_deactivation_with_deals() from public,anon,authenticated;

create table public.crm_quote_versions (
  id bigint generated always as identity primary key,
  organisation_id uuid not null,
  quote_id uuid not null,
  version integer not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organisation_id,quote_id,version),
  foreign key (organisation_id,quote_id) references public.crm_quotes(organisation_id,id) on delete cascade
);
alter table public.crm_quote_versions enable row level security;
revoke all on public.crm_quote_versions from anon,authenticated;
grant select on public.crm_quote_versions to authenticated;
create policy "CRM opportunity roles view quote versions" on public.crm_quote_versions for select to authenticated
  using (exists(select 1 from public.crm_quotes q where q.organisation_id=crm_quote_versions.organisation_id and q.id=crm_quote_versions.quote_id
    and (private.has_crm_permission(q.organisation_id,'opportunities.view_all') or (private.has_crm_permission(q.organisation_id,'opportunities.view_own') and (q.owner_id=(select auth.uid()) or q.created_by=(select auth.uid()))))));

create or replace function public.save_crm_quote(
  target_organisation_id uuid,target_quote_id uuid,target_title text,target_account_id uuid,target_contact_id uuid,
  target_opportunity_id uuid,target_currency text,target_valid_until date,target_terms text,target_notes text,line_items jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_quote_id uuid; quote_owner uuid; quote_creator uuid; quote_status text; next_version integer; item_count integer; product_count integer;
  subtotal_value numeric(14,2); discount_value numeric(14,2); tax_value numeric(14,2); total_value numeric(14,2);
begin
  if not private.is_organisation_member(target_organisation_id) or not private.has_crm_permission(target_organisation_id,'opportunities.create') then
    raise exception 'Not authorised to create CRM quotations' using errcode='42501';
  end if;
  if target_currency !~ '^[A-Z]{3}$' or char_length(btrim(target_title)) not between 2 and 180 then
    raise exception 'Enter a valid quote title and three-letter currency code' using errcode='22023';
  end if;
  if line_items is null or jsonb_typeof(line_items) is distinct from 'array' then
    raise exception 'Quotation line items must be an array' using errcode='22023';
  end if;
  if jsonb_array_length(line_items) not between 1 and 100 then
    raise exception 'A quotation needs between 1 and 100 line items' using errcode='22023';
  end if;
  select count(*) into item_count from jsonb_to_recordset(line_items) as x(product_id uuid,name text,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric);
  if exists(select 1 from jsonb_to_recordset(line_items) as x(product_id uuid,name text,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric)
      where quantity is null or quantity<=0 or unit_price is null or unit_price<0
        or coalesce(discount_percent,0) not between 0 and 100 or coalesce(tax_rate,0) not between 0 and 100
        or (product_id is null and char_length(btrim(coalesce(name,''))) not between 2 and 180)) then
    raise exception 'A quote line has an invalid name, quantity, price, discount, or tax rate' using errcode='22023';
  end if;
  select count(*) into product_count from jsonb_to_recordset(line_items) as x(product_id uuid)
    join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id and p.status='active' and p.currency=target_currency;
  if product_count <> (select count(*) from jsonb_to_recordset(line_items) as x(product_id uuid) where product_id is not null) then
    raise exception 'Selected products must be active in this organisation and use the quotation currency' using errcode='23503';
  end if;
  if exists(select 1 from jsonb_to_recordset(line_items) as x(product_id uuid,discount_percent numeric)
    join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id
    where coalesce(x.discount_percent,0)>0 and not p.discount_eligible) then
    raise exception 'A selected product does not allow discounts' using errcode='22023';
  end if;
  if target_account_id is not null and not exists(select 1 from public.crm_accounts a where a.organisation_id=target_organisation_id and a.id=target_account_id
    and (private.has_crm_permission(target_organisation_id,'accounts.view_all') or (private.has_crm_permission(target_organisation_id,'accounts.view_own') and (a.owner_id=auth.uid() or a.created_by=auth.uid())))) then
    raise exception 'The selected account is unavailable' using errcode='23503';
  end if;
  if target_contact_id is not null and not exists(select 1 from public.crm_contacts c where c.organisation_id=target_organisation_id and c.id=target_contact_id
    and (private.has_crm_permission(target_organisation_id,'contacts.view_all') or (private.has_crm_permission(target_organisation_id,'contacts.view_own') and (c.owner_id=auth.uid() or c.created_by=auth.uid())))) then
    raise exception 'The selected contact is unavailable' using errcode='23503';
  end if;
  if target_contact_id is not null and exists(select 1 from public.crm_contacts c where c.organisation_id=target_organisation_id and c.id=target_contact_id
      and c.account_id is not null and target_account_id is distinct from c.account_id) then
    raise exception 'The quotation account must match the selected contact account' using errcode='23514';
  end if;
  if target_opportunity_id is not null and not exists(select 1 from public.crm_opportunities o where o.organisation_id=target_organisation_id and o.id=target_opportunity_id
    and (private.has_crm_permission(target_organisation_id,'opportunities.view_all') or (private.has_crm_permission(target_organisation_id,'opportunities.view_own') and (o.owner_id=auth.uid() or o.created_by=auth.uid())))) then
    raise exception 'The selected opportunity is unavailable' using errcode='42501';
  end if;
  if target_opportunity_id is not null and exists(select 1 from public.crm_opportunities o where o.organisation_id=target_organisation_id and o.id=target_opportunity_id
    and ((o.account_id is not null and target_account_id is not null and target_account_id<>o.account_id)
      or (o.contact_id is not null and target_contact_id is not null and target_contact_id<>o.contact_id))) then
    raise exception 'Quotation customer details must match the linked opportunity' using errcode='23514';
  end if;
  if target_quote_id is null then
    saved_quote_id := gen_random_uuid();
    insert into public.crm_quotes(id,organisation_id,account_id,contact_id,opportunity_id,title,currency,valid_until,terms,notes,owner_id,created_by)
    values(saved_quote_id,target_organisation_id,target_account_id,target_contact_id,target_opportunity_id,btrim(target_title),target_currency,target_valid_until,coalesce(target_terms,''),coalesce(target_notes,''),auth.uid(),auth.uid());
    next_version := 1;
  else
    select q.owner_id,q.created_by,q.status,q.version into quote_owner,quote_creator,quote_status,next_version from public.crm_quotes q
      where q.organisation_id=target_organisation_id and q.id=target_quote_id for update;
    if not found or quote_status<>'draft' or not (private.has_crm_permission(target_organisation_id,'opportunities.edit_all') or
      (private.has_crm_permission(target_organisation_id,'opportunities.edit_own') and (quote_owner=auth.uid() or quote_creator=auth.uid()))) then
      raise exception 'Only an editable draft quotation can be changed' using errcode='42501';
    end if;
    saved_quote_id := target_quote_id; next_version := next_version+1;
    update public.crm_quotes set account_id=target_account_id,contact_id=target_contact_id,opportunity_id=target_opportunity_id,
      title=btrim(target_title),currency=target_currency,valid_until=target_valid_until,terms=coalesce(target_terms,''),notes=coalesce(target_notes,''),version=next_version
      where organisation_id=target_organisation_id and id=saved_quote_id;
    delete from public.crm_quote_line_items li where li.organisation_id=target_organisation_id and li.quote_id=saved_quote_id;
  end if;
  insert into public.crm_quote_line_items(organisation_id,quote_id,product_id,sku,name,description,quantity,unit_price,discount_percent,tax_rate)
  select target_organisation_id,saved_quote_id,p.id,p.sku,p.name,coalesce(nullif(x.description,''),p.description),x.quantity,
      coalesce(x.unit_price,p.unit_price),coalesce(x.discount_percent,0),coalesce(x.tax_rate,p.tax_rate)
    from jsonb_to_recordset(line_items) as x(product_id uuid,name text,sku text,description text,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric)
    join public.crm_products p on p.organisation_id=target_organisation_id and p.id=x.product_id
  union all
  select target_organisation_id,saved_quote_id,x.product_id,x.sku,btrim(x.name),coalesce(x.description,''),x.quantity,
      x.unit_price,coalesce(x.discount_percent,0),coalesce(x.tax_rate,0)
    from jsonb_to_recordset(line_items) as x(product_id uuid,name text,sku text,description text,quantity numeric,unit_price numeric,discount_percent numeric,tax_rate numeric)
    where x.product_id is null;
  select round(coalesce(sum(quantity*unit_price),0),2),round(coalesce(sum(quantity*unit_price*discount_percent/100),0),2),
    round(coalesce(sum(quantity*unit_price*(1-discount_percent/100)*tax_rate/100),0),2),coalesce(sum(line_total),0)
    into subtotal_value,discount_value,tax_value,total_value from public.crm_quote_line_items li where li.organisation_id=target_organisation_id and li.quote_id=saved_quote_id;
  update public.crm_quotes set subtotal=subtotal_value,discount_amount=discount_value,tax_amount=tax_value,total_amount=total_value
    where organisation_id=target_organisation_id and id=saved_quote_id;
  insert into public.crm_quote_versions(organisation_id,quote_id,version,snapshot,created_by)
  select target_organisation_id,saved_quote_id,next_version,
    jsonb_build_object('title',target_title,'currency',target_currency,'account_id',target_account_id,'contact_id',target_contact_id,
      'opportunity_id',target_opportunity_id,'valid_until',target_valid_until,'terms',coalesce(target_terms,''),'notes',coalesce(target_notes,''),
      'subtotal',subtotal_value,'discount_amount',discount_value,'tax_amount',tax_value,'total_amount',total_value,
      'items',coalesce(jsonb_agg(to_jsonb(i) order by i.created_at,i.id),'[]'::jsonb)),auth.uid()
  from public.crm_quote_line_items i where i.organisation_id=target_organisation_id and i.quote_id=saved_quote_id;
  return saved_quote_id;
end $$;
revoke all on function public.save_crm_quote(uuid,uuid,text,uuid,uuid,uuid,text,date,text,text,jsonb) from public,anon;
grant execute on function public.save_crm_quote(uuid,uuid,text,uuid,uuid,uuid,text,date,text,text,jsonb) to authenticated;

create or replace function public.crm_update_quote_status(target_organisation_id uuid,target_quote_id uuid,next_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.crm_quotes%rowtype;
begin
  if next_status not in ('accepted','rejected','expired') then
    raise exception 'Quote status is not allowed through this action; sent requires a configured delivery provider' using errcode='22023';
  end if;
  select * into q from public.crm_quotes where organisation_id=target_organisation_id and id=target_quote_id for update;
  if not found or q.status not in ('draft','sent') or not (private.has_crm_permission(target_organisation_id,'opportunities.edit_all') or
    (private.has_crm_permission(target_organisation_id,'opportunities.edit_own') and (q.owner_id=auth.uid() or q.created_by=auth.uid()))) then
    raise exception 'Quote is unavailable or cannot transition from its current status' using errcode='42501';
  end if;
  update public.crm_quotes set status=next_status where organisation_id=target_organisation_id and id=target_quote_id;
end $$;
revoke all on function public.crm_update_quote_status(uuid,uuid,text) from public,anon;
grant execute on function public.crm_update_quote_status(uuid,uuid,text) to authenticated;
