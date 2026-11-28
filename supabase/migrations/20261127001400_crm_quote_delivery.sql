-- Outbound quotation email is prepared under tenant permissions and delivered by an Edge Function.
create table public.crm_quote_deliveries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  quote_id uuid not null,
  requested_by uuid not null,
  idempotency_key uuid not null,
  recipient_email text not null check (char_length(recipient_email) between 3 and 254),
  status text not null default 'queued' check (status in ('queued','sent','failed','not_sent','unknown')),
  provider_name text,
  provider_message_id text,
  delivery_error text check (delivery_error is null or char_length(delivery_error) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id,id),
  unique (organisation_id,idempotency_key),
  foreign key (organisation_id,quote_id) references public.crm_quotes(organisation_id,id) on delete cascade,
  foreign key (organisation_id,requested_by) references public.organisation_memberships(organisation_id,user_id) on delete restrict
);
create unique index crm_quote_deliveries_active_idx
  on public.crm_quote_deliveries(organisation_id,quote_id)
  where status in ('queued','unknown');
create index crm_quote_deliveries_history_idx
  on public.crm_quote_deliveries(organisation_id,quote_id,created_at desc);
alter table public.crm_quote_deliveries enable row level security;
revoke all on public.crm_quote_deliveries from anon,authenticated;
grant select on public.crm_quote_deliveries to authenticated;
create policy "CRM users view deliveries for accessible quotes" on public.crm_quote_deliveries
  for select to authenticated using (
    exists (
      select 1 from public.crm_quotes q
      where q.organisation_id=crm_quote_deliveries.organisation_id
        and q.id=crm_quote_deliveries.quote_id
        and (private.has_crm_permission(q.organisation_id,'opportunities.view_all')
          or (private.has_crm_permission(q.organisation_id,'opportunities.view_own')
            and (q.owner_id=(select auth.uid()) or q.created_by=(select auth.uid()))))
    )
  );
create trigger crm_quote_deliveries_audit
  before insert or update on public.crm_quote_deliveries
  for each row execute function private.crm_touch_and_audit();

create or replace function public.crm_prepare_quote_delivery(
  target_organisation_id uuid,
  target_quote_id uuid,
  request_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  quote_row public.crm_quotes%rowtype;
  recipient text;
  recipient_name text;
  opted_out_value boolean;
  communication_value text;
  prepared_id uuid;
  prepared_status text;
  organisation_name text;
  display_quote_number text;
  items jsonb;
begin
  if auth.uid() is null or request_idempotency_key is null
    or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership and an idempotency key are required' using errcode='42501';
  end if;

  select * into quote_row from public.crm_quotes q
    where q.organisation_id=target_organisation_id and q.id=target_quote_id for update;
  if not found or not (private.has_crm_permission(target_organisation_id,'opportunities.edit_all')
    or (private.has_crm_permission(target_organisation_id,'opportunities.edit_own')
      and (quote_row.owner_id=auth.uid() or quote_row.created_by=auth.uid()))) then
    raise exception 'Quotation is unavailable or cannot be sent by this CRM user' using errcode='42501';
  end if;
  if quote_row.status not in ('draft','sent') or (quote_row.valid_until is not null and quote_row.valid_until < current_date) then
    raise exception 'Only a current draft or sent quotation can be emailed' using errcode='23514';
  end if;

  select c.email, concat_ws(' ',c.first_name,c.last_name), c.opted_out, c.communication_preference
    into recipient,recipient_name,opted_out_value,communication_value
    from public.crm_contacts c
    where c.organisation_id=target_organisation_id and c.id=quote_row.contact_id
      and (private.has_crm_permission(target_organisation_id,'contacts.view_all')
        or (private.has_crm_permission(target_organisation_id,'contacts.view_own')
          and (c.owner_id=auth.uid() or c.created_by=auth.uid())));
  if recipient is null or opted_out_value or communication_value='none' or communication_value='phone' then
    raise exception 'The quotation contact needs a valid email preference and address' using errcode='23514';
  end if;

  select d.id,d.status into prepared_id,prepared_status from public.crm_quote_deliveries d
    where d.organisation_id=target_organisation_id and d.idempotency_key=request_idempotency_key;
  if found then
    return jsonb_build_object('delivery_id',prepared_id,'status',prepared_status,'should_send',false);
  end if;

  select d.id,d.status into prepared_id,prepared_status from public.crm_quote_deliveries d
    where d.organisation_id=target_organisation_id and d.quote_id=target_quote_id
      and d.status in ('queued','unknown') order by d.created_at desc limit 1;
  if found then
    return jsonb_build_object('delivery_id',prepared_id,'status',prepared_status,'should_send',false);
  end if;

  select o.name into organisation_name from public.organisations o where o.id=target_organisation_id;
  select coalesce(jsonb_agg(jsonb_build_object(
      'name',li.name,'description',left(li.description,500),'quantity',li.quantity,
      'unit_price',li.unit_price,'discount_percent',li.discount_percent,
      'tax_rate',li.tax_rate,'line_total',li.line_total
    ) order by li.created_at,li.id),'[]'::jsonb)
    into items from public.crm_quote_line_items li
    where li.organisation_id=target_organisation_id and li.quote_id=target_quote_id;

  insert into public.crm_quote_deliveries(
    organisation_id,quote_id,requested_by,idempotency_key,recipient_email,status
  ) values (
    target_organisation_id,target_quote_id,auth.uid(),request_idempotency_key,recipient,'queued'
  ) returning id into prepared_id;
  select coalesce((select p.quote_number_prefix from public.crm_organisation_preferences p where p.organisation_id=target_organisation_id),'CRM-Q-')
      || lpad(quote_row.quote_number::text,coalesce((select p.number_padding from public.crm_organisation_preferences p where p.organisation_id=target_organisation_id),6),'0')
    into display_quote_number;
  return jsonb_build_object(
    'delivery_id',prepared_id,'status','queued','should_send',true,
    'recipient_email',recipient,'recipient_name',recipient_name,
    'organisation_name',organisation_name,
    'quote',jsonb_build_object(
      'quote_number',display_quote_number,'title',quote_row.title,'currency',quote_row.currency,
      'valid_until',quote_row.valid_until,'subtotal',quote_row.subtotal,
      'discount_amount',quote_row.discount_amount,'tax_amount',quote_row.tax_amount,
      'total_amount',quote_row.total_amount,'terms',quote_row.terms
    ),'items',items
  );
end
$$;
revoke all on function public.crm_prepare_quote_delivery(uuid,uuid,uuid) from public,anon;
grant execute on function public.crm_prepare_quote_delivery(uuid,uuid,uuid) to authenticated;

create or replace function public.crm_finalize_quote_delivery(
  target_delivery_id uuid,
  delivery_status text,
  sending_provider text,
  external_message_id text,
  failure_message text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  delivery_row public.crm_quote_deliveries%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only the trusted delivery service can finalize a quotation email' using errcode='42501';
  end if;
  if delivery_status not in ('sent','failed','not_sent','unknown')
    or (failure_message is not null and char_length(failure_message)>1000) then
    raise exception 'Invalid quotation delivery result' using errcode='22023';
  end if;
  update public.crm_quote_deliveries d set
    status=delivery_status,provider_name=sending_provider,
    provider_message_id=external_message_id,delivery_error=failure_message
    where d.id=target_delivery_id and d.status='queued'
    returning d.* into delivery_row;
  if not found then
    select * into delivery_row from public.crm_quote_deliveries d where d.id=target_delivery_id;
    if not found then raise exception 'Quotation delivery not found' using errcode='P0002'; end if;
    return jsonb_build_object('id',delivery_row.id,'status',delivery_row.status);
  end if;
  if delivery_status='sent' then
    update public.crm_quotes set status='sent'
      where organisation_id=delivery_row.organisation_id and id=delivery_row.quote_id and status='draft';
  end if;
  return jsonb_build_object('id',delivery_row.id,'status',delivery_row.status);
end
$$;
revoke all on function public.crm_finalize_quote_delivery(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.crm_finalize_quote_delivery(uuid,text,text,text,text) to service_role;
