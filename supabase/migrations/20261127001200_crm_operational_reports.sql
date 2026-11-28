-- Aggregate activity and support metrics in PostgreSQL after applying the caller's record scope.
create or replace function public.crm_operational_metrics(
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
  if range_start is null or range_end is null or range_end < range_start or range_end - range_start > 366 then
    raise exception 'Choose a date range of at most 367 days' using errcode='22023';
  end if;

  start_at := range_start::timestamptz;
  end_at := (range_end + 1)::timestamptz;

  with accessible_activities as (
    select activity.*
    from public.crm_activities activity
    where activity.organisation_id=target_organisation_id
      and activity.created_at>=start_at and activity.created_at<end_at
      and (private.has_crm_permission(target_organisation_id,'activities.view_all')
        or (private.has_crm_permission(target_organisation_id,'activities.view_own')
          and (activity.assigned_to=auth.uid() or activity.created_by=auth.uid())))
  ),
  accessible_tickets as (
    select ticket.*
    from public.crm_tickets ticket
    where ticket.organisation_id=target_organisation_id
      and ticket.created_at>=start_at and ticket.created_at<end_at
      and (private.has_crm_permission(target_organisation_id,'tickets.view_all')
        or (ticket.created_by=auth.uid() and private.has_crm_permission(target_organisation_id,'tickets.create'))
        or (private.has_crm_permission(target_organisation_id,'tickets.view_own')
          and private.crm_user_is_team_member(target_organisation_id,ticket.assigned_team_id)))
  ),
  accessible_open_opportunities as (
    select opportunity.amount,opportunity.currency,stage.probability,
      greatest(0,current_date-opportunity.created_at::date)::integer as age_days
    from public.crm_opportunities opportunity
    join public.crm_pipeline_stages stage
      on stage.organisation_id=opportunity.organisation_id
      and stage.pipeline_id=opportunity.pipeline_id and stage.id=opportunity.stage_id
    where opportunity.organisation_id=target_organisation_id
      and not stage.is_won and not stage.is_lost
      and (private.has_crm_permission(target_organisation_id,'opportunities.view_all')
        or (private.has_crm_permission(target_organisation_id,'opportunities.view_own')
          and (opportunity.owner_id=auth.uid() or opportunity.created_by=auth.uid()
            or private.crm_user_is_team_member(target_organisation_id,opportunity.assigned_team_id))))
  )
  select jsonb_build_object(
    'activities', jsonb_build_object(
      'total',(select count(*)::integer from accessible_activities),
      'by_type',coalesce((select jsonb_agg(jsonb_build_object('type',activity_type,'count',count) order by activity_type)
        from (select activity_type,count(*)::integer as count from accessible_activities group by activity_type) grouped),'[]'::jsonb)
    ),
    'tasks', jsonb_build_object(
      'total',(select count(*)::integer from accessible_activities where activity_type='task'),
      'completed',(select count(*)::integer from accessible_activities where activity_type='task' and completed_at is not null),
      'completion_rate',coalesce((select round(100.0*count(*) filter(where completed_at is not null)/nullif(count(*),0),1)
        from accessible_activities where activity_type='task'),0),
      'overdue_open',(select count(*)::integer from accessible_activities where activity_type='task' and completed_at is null and due_at<now()),
      'average_completion_hours',(select round(avg(extract(epoch from (completed_at-created_at))/3600)::numeric,1)
        from accessible_activities where activity_type='task' and completed_at is not null and completed_at>=created_at)
    ),
    'tickets', jsonb_build_object(
      'total',(select count(*)::integer from accessible_tickets),
      'by_status',coalesce((select jsonb_agg(jsonb_build_object('status',status,'count',count) order by status)
        from (select status,count(*)::integer as count from accessible_tickets group by status) grouped),'[]'::jsonb),
      'by_category',coalesce((select jsonb_agg(jsonb_build_object('category',category,'count',count) order by category)
        from (select category,count(*)::integer as count from accessible_tickets group by category) grouped),'[]'::jsonb),
      'average_first_response_minutes',(select round(avg(extract(epoch from (first_response_at-created_at))/60)::numeric,1)
        from accessible_tickets where first_response_at>=created_at),
      'average_resolution_hours',(select round(avg(extract(epoch from (resolved_at-created_at))/3600)::numeric,1)
        from accessible_tickets where resolved_at>=created_at)
    ),
    'deal_aging',coalesce((
      select jsonb_agg(jsonb_build_object(
        'bucket',age.bucket,
        'currency',age.currency,
        'opportunity_count',age.opportunity_count,
        'amount',age.amount,
        'weighted_amount',age.weighted_amount
      ) order by age.bucket_order,age.currency)
      from (
        select
          case when age_days<=30 then '0-30 days'
            when age_days<=60 then '31-60 days'
            when age_days<=90 then '61-90 days'
            else '90+ days' end as bucket,
          case when age_days<=30 then 1 when age_days<=60 then 2 when age_days<=90 then 3 else 4 end as bucket_order,
          currency,
          count(*)::integer as opportunity_count,
          sum(amount) as amount,
          sum(amount*probability/100.0) as weighted_amount
        from accessible_open_opportunities
        group by 1,2,currency
      ) age
    ),'[]'::jsonb)
  ) into result;
  return result;
end
$$;

revoke all on function public.crm_operational_metrics(uuid,date,date) from public,anon;
grant execute on function public.crm_operational_metrics(uuid,date,date) to authenticated;
