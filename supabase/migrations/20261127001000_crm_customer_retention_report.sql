-- Customer retention overview from non-cancelled sales orders linked to CRM customers.
create or replace function public.crm_customer_retention(
  target_organisation_id uuid,
  range_start date,
  range_end date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
  scope_all boolean;
  start_at timestamptz;
  end_at timestamptz;
begin
  if auth.uid() is null or not private.is_organisation_member(target_organisation_id) then
    raise exception 'Organisation membership required' using errcode='42501';
  end if;
  if not (
    private.has_crm_permission(target_organisation_id,'reports.view_all')
    or private.has_crm_permission(target_organisation_id,'reports.view_self')
    or private.has_crm_permission(target_organisation_id,'reports.marketing')
  ) then
    raise exception 'CRM reporting permission required' using errcode='42501';
  end if;
  if range_start is null or range_end is null or range_end < range_start or range_end-range_start>366 then
    raise exception 'Choose a date range of at most 367 days' using errcode='22023';
  end if;

  scope_all := private.has_crm_permission(target_organisation_id,'reports.view_all')
    or private.has_crm_permission(target_organisation_id,'reports.marketing');
  start_at := range_start::timestamptz;
  end_at := (range_end+1)::timestamptz;

  with accessible_orders as (
    select
      sales_order.id,
      sales_order.created_at,
      sales_order.status,
      sales_order.currency,
      sales_order.total_amount,
      coalesce('account:'||sales_order.account_id::text,'contact:'||sales_order.contact_id::text) as customer_key
    from public.crm_sales_orders sales_order
    left join public.crm_opportunities opportunity
      on opportunity.organisation_id=sales_order.organisation_id
      and opportunity.id=sales_order.opportunity_id
    where sales_order.organisation_id=target_organisation_id
      and sales_order.status<>'cancelled'
      and (sales_order.account_id is not null or sales_order.contact_id is not null)
      and (scope_all
        or sales_order.owner_id=auth.uid()
        or sales_order.created_by=auth.uid()
        or private.crm_user_is_team_member(target_organisation_id,opportunity.assigned_team_id))
  ), period_customers as (
    select distinct customer_key
    from accessible_orders
    where created_at>=start_at and created_at<end_at
  ), prior_customers as (
    select distinct customer_key
    from accessible_orders
    where created_at<start_at
  ), metrics as (
    select
      count(*)::integer as customers_in_range,
      count(*) filter (where prior.customer_key is not null)::integer as returning_customers
    from period_customers current_customer
    left join prior_customers prior using (customer_key)
  )
  select jsonb_build_object(
    'customers_in_range',metrics.customers_in_range,
    'returning_customers',metrics.returning_customers,
    'new_customers',metrics.customers_in_range-metrics.returning_customers,
    'retention_rate',coalesce(round(100.0*metrics.returning_customers/nullif(metrics.customers_in_range,0),1),0),
    'order_count',(select count(*)::integer from accessible_orders where created_at>=start_at and created_at<end_at),
    'order_value_by_currency',coalesce((
      select jsonb_agg(jsonb_build_object('currency',value.currency,'amount',value.amount) order by value.currency)
      from (
        select currency,sum(total_amount) as amount
        from accessible_orders
        where created_at>=start_at and created_at<end_at
        group by currency
      ) value
    ),'[]'::jsonb)
  ) into result
  from metrics;

  return result;
end
$$;

revoke all on function public.crm_customer_retention(uuid,date,date) from public,anon;
grant execute on function public.crm_customer_retention(uuid,date,date) to authenticated;
