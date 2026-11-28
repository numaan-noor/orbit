-- Historical won revenue and sales-cycle reporting based on immutable stage transitions.
alter table public.crm_opportunity_stage_history
  add column opportunity_amount numeric(14,2),
  add column opportunity_currency text;
update public.crm_opportunity_stage_history history
set opportunity_amount = opportunity.amount,
    opportunity_currency = opportunity.currency
from public.crm_opportunities opportunity
where opportunity.organisation_id = history.organisation_id
  and opportunity.id = history.opportunity_id;
alter table public.crm_opportunity_stage_history
  alter column opportunity_amount set not null,
  alter column opportunity_currency set not null;
create index crm_opportunity_stage_history_reporting_idx
  on public.crm_opportunity_stage_history(organisation_id, opportunity_id, changed_at)
  include (to_stage_id, opportunity_amount, opportunity_currency);

create or replace function private.crm_record_stage_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or old.stage_id is distinct from new.stage_id then
    insert into public.crm_opportunity_stage_history(
      organisation_id, opportunity_id, from_stage_id, to_stage_id, changed_by,
      opportunity_amount, opportunity_currency
    ) values (
      new.organisation_id, new.id, case when tg_op='INSERT' then null else old.stage_id end,
      new.stage_id, auth.uid(), new.amount, new.currency
    );
  end if;
  return new;
end $$;
revoke all on function private.crm_record_stage_change() from public, anon, authenticated;

create or replace function public.crm_sales_trends(
  target_organisation_id uuid,
  range_start date,
  range_end date,
  bucket_size text default 'month'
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
    raise exception 'Organisation membership required' using errcode = '42501';
  end if;
  if not (
    private.has_crm_permission(target_organisation_id, 'reports.view_all')
    or private.has_crm_permission(target_organisation_id, 'reports.view_self')
    or private.has_crm_permission(target_organisation_id, 'reports.marketing')
  ) then
    raise exception 'CRM reporting permission required' using errcode = '42501';
  end if;
  if range_start is null or range_end is null or range_end < range_start or range_end - range_start > 366 then
    raise exception 'Choose a date range of at most 367 days' using errcode = '22023';
  end if;
  if bucket_size not in ('month', 'quarter') then
    raise exception 'Choose month or quarter trend intervals' using errcode = '22023';
  end if;

  scope_all := private.has_crm_permission(target_organisation_id, 'reports.view_all');
  start_at := range_start::timestamptz;
  end_at := (range_end + 1)::timestamptz;

  with first_wins as (
    select distinct on (opportunity.id)
      opportunity.id as opportunity_id,
      history.opportunity_amount as amount,
      history.opportunity_currency as currency,
      opportunity.created_at,
      history.changed_at
    from public.crm_opportunities opportunity
    join public.crm_opportunity_stage_history history
      on history.organisation_id = opportunity.organisation_id
      and history.opportunity_id = opportunity.id
    join public.crm_pipeline_stages won_stage
      on won_stage.organisation_id = history.organisation_id
      and won_stage.id = history.to_stage_id
    where opportunity.organisation_id = target_organisation_id
      and won_stage.is_won
      and (scope_all or opportunity.owner_id = auth.uid() or opportunity.created_by = auth.uid()
        or private.crm_user_is_team_member(target_organisation_id, opportunity.assigned_team_id))
    order by opportunity.id, history.changed_at, history.id
  )
  select jsonb_build_object(
    'average_sales_cycle_days', (
      select round(avg(extract(epoch from (win.changed_at - win.created_at)) / 86400)::numeric, 1)
      from first_wins win
      where win.changed_at >= start_at and win.changed_at < end_at
    ),
    'revenue_trends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', trend.period,
        'currency', trend.currency,
        'revenue', trend.revenue,
        'deals_won', trend.deals_won
      ) order by trend.period, trend.currency)
      from (
        select
          date_trunc(bucket_size, win.changed_at at time zone 'UTC')::date as period,
          win.currency,
          sum(win.amount) as revenue,
          count(*)::integer as deals_won
        from first_wins win
        where win.changed_at >= start_at and win.changed_at < end_at
        group by 1, win.currency
      ) trend
    ), '[]'::jsonb)
  ) into result;

  return result;
end
$$;

revoke all on function public.crm_sales_trends(uuid, date, date, text) from public, anon;
grant execute on function public.crm_sales_trends(uuid, date, date, text) to authenticated;
