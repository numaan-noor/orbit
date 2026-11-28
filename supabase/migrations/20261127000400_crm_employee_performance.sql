-- Employee sales reporting stays inside the caller's organisation and CRM report scope.
create or replace function public.crm_employee_performance(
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

  scope_all := private.has_crm_permission(target_organisation_id, 'reports.view_all');
  start_at := range_start::timestamptz;
  end_at := (range_end + 1)::timestamptz;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', member.user_id,
      'name', coalesce(
        nullif(btrim(coalesce(user_row.raw_user_meta_data->>'full_name', '')), ''),
        nullif(btrim(concat_ws(' ', user_row.raw_user_meta_data->>'first_name', user_row.raw_user_meta_data->>'last_name')), ''),
        'Employee ' || left(member.user_id::text, 8)
      ),
      'leads_created', lead_stats.leads_created,
      'leads_converted', lead_stats.leads_converted,
      'opportunities_created', opportunity_stats.opportunities_created,
      'opportunities_won', opportunity_stats.opportunities_won,
      'won_revenue', opportunity_stats.won_revenue
    ) order by coalesce(
      nullif(btrim(coalesce(user_row.raw_user_meta_data->>'full_name', '')), ''),
      nullif(btrim(concat_ws(' ', user_row.raw_user_meta_data->>'first_name', user_row.raw_user_meta_data->>'last_name')), ''),
      'Employee ' || left(member.user_id::text, 8)
    )
  ), '[]'::jsonb)
  into result
  from public.organisation_memberships member
  join auth.users user_row on user_row.id = member.user_id
  left join lateral (
    select
      count(*)::integer as leads_created,
      count(*) filter (where lead.status = 'converted')::integer as leads_converted
    from public.crm_leads lead
    where lead.organisation_id = target_organisation_id
      and coalesce(lead.owner_id, lead.created_by) = member.user_id
      and lead.created_at >= start_at and lead.created_at < end_at
      and (scope_all or lead.owner_id = auth.uid() or lead.created_by = auth.uid()
        or private.crm_user_is_team_member(target_organisation_id, lead.assigned_team_id))
  ) lead_stats on true
  left join lateral (
    select
      count(*) filter (where opportunity.created_at >= start_at and opportunity.created_at < end_at)::integer as opportunities_created,
      count(*) filter (where stage.is_won and opportunity.updated_at >= start_at and opportunity.updated_at < end_at)::integer as opportunities_won,
      coalesce((
        select jsonb_object_agg(revenue.currency, revenue.amount order by revenue.currency)
        from (
          select won.currency, sum(won.amount) as amount
          from public.crm_opportunities won
          join public.crm_pipeline_stages won_stage
            on won_stage.organisation_id = won.organisation_id and won_stage.id = won.stage_id
          where won.organisation_id = target_organisation_id
            and coalesce(won.owner_id, won.created_by) = member.user_id
            and won_stage.is_won
            and won.updated_at >= start_at and won.updated_at < end_at
            and (scope_all or won.owner_id = auth.uid() or won.created_by = auth.uid()
              or private.crm_user_is_team_member(target_organisation_id, won.assigned_team_id))
          group by won.currency
        ) revenue
      ), '{}'::jsonb) as won_revenue
    from public.crm_opportunities opportunity
    join public.crm_pipeline_stages stage
      on stage.organisation_id = opportunity.organisation_id and stage.id = opportunity.stage_id
    where opportunity.organisation_id = target_organisation_id
      and coalesce(opportunity.owner_id, opportunity.created_by) = member.user_id
      and (opportunity.created_at >= start_at and opportunity.created_at < end_at
        or stage.is_won and opportunity.updated_at >= start_at and opportunity.updated_at < end_at)
      and (scope_all or opportunity.owner_id = auth.uid() or opportunity.created_by = auth.uid()
        or private.crm_user_is_team_member(target_organisation_id, opportunity.assigned_team_id))
  ) opportunity_stats on true
  where member.organisation_id = target_organisation_id
    and (scope_all or member.user_id = auth.uid());

  return jsonb_build_object('employees', result);
end
$$;

revoke all on function public.crm_employee_performance(uuid, date, date) from public, anon;
grant execute on function public.crm_employee_performance(uuid, date, date) to authenticated;
