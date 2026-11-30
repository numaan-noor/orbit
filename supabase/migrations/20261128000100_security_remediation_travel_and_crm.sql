-- Corrective security & integrity migration:
-- 1. Isolate confidential Travel quotation financials from non-admin members.
-- 2. Support active tenant-customised lead statuses in CRM automation validation and execution.
-- 3. Enforce tenant/creator immutability, campaign link edit safety, active territory checks, and storage path hardening.

-- ============================================================================
-- 1. Travel quotation financial confidentiality
-- ============================================================================

create table if not exists public.travel_quotation_financials (
  quotation_id uuid primary key,
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  internal_cost numeric(12, 2) not null check (internal_cost >= 0),
  profit_amount numeric(12, 2) not null,
  cost_line_items jsonb not null check (jsonb_typeof(cost_line_items) = 'array'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, quotation_id),
  foreign key (organisation_id, quotation_id)
    references public.travel_quotations(organisation_id, id) on delete cascade
);

create index if not exists travel_quotation_financials_org_idx
  on public.travel_quotation_financials(organisation_id, created_at desc);

alter table public.travel_quotation_financials enable row level security;
revoke all on public.travel_quotation_financials from public, anon, authenticated;
grant select on public.travel_quotation_financials to authenticated;

drop policy if exists "Organisation admins read travel quotation financials"
  on public.travel_quotation_financials;
create policy "Organisation admins read travel quotation financials"
  on public.travel_quotation_financials for select to authenticated
  using (private.is_organisation_admin(organisation_id));

create or replace function private.protect_tenant_ownership()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) ->> 'organisation_id') is distinct from (to_jsonb(old) ->> 'organisation_id') then
    raise exception 'Organisation ownership cannot be changed' using errcode = '42501';
  end if;
  if to_jsonb(old) ? 'created_by'
    and (to_jsonb(new) ->> 'created_by') is distinct from (to_jsonb(old) ->> 'created_by') then
    raise exception 'Record creator cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_tenant_ownership() from public, anon, authenticated;

drop trigger if exists travel_enquiries_protect_ownership on public.travel_enquiries;
create trigger travel_enquiries_protect_ownership
  before update on public.travel_enquiries
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_quotations_protect_ownership on public.travel_quotations;
create trigger travel_quotations_protect_ownership
  before update on public.travel_quotations
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_quotation_financials_protect_ownership on public.travel_quotation_financials;
create trigger travel_quotation_financials_protect_ownership
  before update on public.travel_quotation_financials
  for each row execute function private.protect_tenant_ownership();

drop trigger if exists travel_quotation_financials_touch_updated_at on public.travel_quotation_financials;
create trigger travel_quotation_financials_touch_updated_at
  before update on public.travel_quotation_financials
  for each row execute function private.touch_updated_at();

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'travel_quotations'
      and column_name = 'internal_cost'
  ) then
    insert into public.travel_quotation_financials (
      quotation_id, organisation_id, internal_cost, profit_amount,
      cost_line_items, created_by, created_at, updated_at
    )
    select
      q.id, q.organisation_id, q.internal_cost, q.profit_amount,
      q.line_items, q.created_by, q.created_at, q.updated_at
    from public.travel_quotations q
    on conflict (quotation_id) do nothing;

    update public.travel_quotations q
    set line_items = coalesce(
      (
        select jsonb_agg(item.value - 'unit_cost' order by item.ordinality)
        from jsonb_array_elements(q.line_items) with ordinality as item(value, ordinality)
      ),
      '[]'::jsonb
    );

    alter table public.travel_quotations
      drop column if exists internal_cost,
      drop column if exists profit_amount;
  end if;
end
$$;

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
  sanitized_items jsonb := '[]'::jsonb;
  cost_items jsonb := '[]'::jsonb;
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
    sanitized_items := sanitized_items || jsonb_build_array(
      jsonb_build_object(
        'description', item_description,
        'quantity', item_quantity,
        'unit_price', item_price
      )
    );
    cost_items := cost_items || jsonb_build_array(
      jsonb_build_object(
        'description', item_description,
        'quantity', item_quantity,
        'unit_cost', item_cost,
        'unit_price', item_price
      )
    );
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
    subtotal, discount_amount, total_amount, valid_until, created_by
  ) values (
    target_organisation_id, target_enquiry_id, new_quotation_number, 'INR', sanitized_items, quotation_days,
    coalesce(quotation_inclusions, ''), coalesce(quotation_exclusions, ''), coalesce(quotation_terms, ''),
    calculated_subtotal, discount, calculated_total, valid_through, current_user_id
  ) returning id into new_quotation_id;

  insert into public.travel_quotation_financials (
    quotation_id, organisation_id, internal_cost, profit_amount, cost_line_items, created_by
  ) values (
    new_quotation_id, target_organisation_id, calculated_cost, calculated_total - calculated_cost,
    cost_items, current_user_id
  );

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

create or replace function public.get_travel_quotation_financials(
  target_organisation_id uuid,
  target_quotation_id uuid default null
)
returns table (
  quotation_id uuid,
  quotation_number text,
  status text,
  currency text,
  subtotal numeric,
  discount_amount numeric,
  total_amount numeric,
  internal_cost numeric,
  profit_amount numeric,
  cost_line_items jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_organisation_admin(target_organisation_id) then
    raise exception 'Organisation administrator access required' using errcode = '42501';
  end if;
  return query
  select
    q.id,
    q.quotation_number,
    q.status,
    q.currency,
    q.subtotal,
    q.discount_amount,
    q.total_amount,
    f.internal_cost,
    f.profit_amount,
    f.cost_line_items,
    q.created_at
  from public.travel_quotations q
  join public.travel_quotation_financials f
    on f.organisation_id = q.organisation_id and f.quotation_id = q.id
  where q.organisation_id = target_organisation_id
    and (target_quotation_id is null or q.id = target_quotation_id)
  order by q.created_at desc;
end;
$$;
revoke all on function public.get_travel_quotation_financials(uuid, uuid) from public, anon;
grant execute on function public.get_travel_quotation_financials(uuid, uuid) to authenticated;

-- ============================================================================
-- 2. Custom lead status validation & execution in CRM automation
-- ============================================================================

create or replace function private.crm_validate_automation_rule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  action_type text;
  condition_field text;
  allowed_actions text[];
  allowed_conditions text[];
begin
  if tg_op = 'UPDATE' and new.organisation_id is distinct from old.organisation_id then
    raise exception 'Automation rule organisation ownership cannot be changed' using errcode = '42501';
  end if;
  if jsonb_typeof(new.conditions) <> 'array' or jsonb_typeof(new.actions) <> 'array' then
    raise exception 'Conditions and actions must be JSON arrays' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(new.conditions) loop
    condition_field := item ->> 'field';
    allowed_conditions := case
      when new.trigger_event like 'lead.%' then array['source','status','amount','owner_id','assigned_team_id','industry']
      when new.trigger_event like 'opportunity.%' then array['source','amount','stage_id','owner_id','assigned_team_id','industry']
      when new.trigger_event like 'ticket.%' then array['status','owner_id']
      when new.trigger_event = 'quote.accepted' then array['status','amount','stage_id','owner_id']
      else array['owner_id']
    end;
    if condition_field is null or (
      not (condition_field = any(allowed_conditions))
      and not (condition_field ~ '^custom_fields\.[a-z][a-z0-9_]{1,39}$' and (new.trigger_event like 'lead.%' or new.trigger_event like 'opportunity.%'))
    ) then
      raise exception 'Unsupported automation condition field' using errcode = '22023';
    end if;
    if coalesce(item ->> 'operator', '') not in ('equals','not_equals','contains','greater_than','less_than')
      or length(coalesce(item ->> 'value', '')) > 200 then
      raise exception 'Invalid automation condition' using errcode = '22023';
    end if;
    if item ->> 'operator' in ('greater_than','less_than')
      and condition_field not in ('amount','custom_fields')
      and condition_field !~ '^custom_fields\.' then
      raise exception 'Numeric comparisons require a numeric field' using errcode = '22023';
    end if;
    if condition_field = 'status'
      and new.trigger_event like 'lead.%'
      and item ->> 'operator' in ('equals', 'not_equals')
      and not exists (
        select 1 from public.crm_lead_statuses s
        where s.organisation_id = new.organisation_id
          and s.status_key = item ->> 'value'
          and s.is_active
      ) then
      raise exception 'Invalid or inactive lead status in automation condition' using errcode = '22023';
    end if;
  end loop;

  for item in select value from jsonb_array_elements(new.actions) loop
    action_type := item ->> 'type';
    if coalesce(action_type, '') not in (
      'assign_employee','assign_team','update_status','update_stage',
      'create_task','create_reminder','add_tag','send_notification','record_activity'
    ) then
      raise exception 'Unsupported automation action' using errcode = '22023';
    end if;
    if action_type in ('create_task','create_reminder','record_activity')
      and length(btrim(coalesce(item ->> 'subject', ''))) not between 1 and 180 then
      raise exception 'Activity actions need a subject of at most 180 characters' using errcode = '22023';
    end if;
    if action_type = 'add_tag'
      and length(btrim(coalesce(item ->> 'value', ''))) not between 1 and 40 then
      raise exception 'Automation tags need 1 to 40 characters' using errcode = '22023';
    end if;
    if action_type = 'update_status'
      and length(btrim(coalesce(item ->> 'value', ''))) not between 1 and 40 then
      raise exception 'Status actions need a value' using errcode = '22023';
    end if;
    if action_type = 'update_status' and new.trigger_event like 'lead.%'
      and not exists (
        select 1 from public.crm_lead_statuses s
        where s.organisation_id = new.organisation_id
          and s.status_key = item ->> 'value'
          and s.is_active
      ) then
      raise exception 'Invalid or inactive lead status for automation' using errcode = '22023';
    end if;
    if action_type = 'update_status' and new.trigger_event like 'ticket.%'
      and item ->> 'value' not in ('open','in_progress','waiting_customer','escalated','resolved','closed') then
      raise exception 'Invalid ticket status for automation' using errcode = '22023';
    end if;
    if length(coalesce(item ->> 'body', '')) > 1000 then
      raise exception 'Automation action details cannot exceed 1000 characters' using errcode = '22023';
    end if;
    allowed_actions := case
      when new.trigger_event like 'lead.%' then array['assign_employee','assign_team','update_status','create_task','create_reminder','add_tag','send_notification','record_activity']
      when new.trigger_event like 'opportunity.%' then array['assign_employee','assign_team','update_stage','create_task','create_reminder','send_notification','record_activity']
      when new.trigger_event like 'ticket.%' then array['assign_employee','update_status','create_task','create_reminder','send_notification','record_activity']
      else array['create_task','create_reminder','send_notification','record_activity']
    end;
    if not action_type = any(allowed_actions) then
      raise exception 'This action is not supported for the selected trigger' using errcode = '22023';
    end if;
    if action_type = 'assign_employee' and (
      coalesce(item ->> 'user_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (
        select 1 from public.organisation_memberships m
        where m.organisation_id = new.organisation_id and m.user_id = (item ->> 'user_id')::uuid
      )
    ) then
      raise exception 'Assigned employee must be a member of this organisation' using errcode = '22023';
    end if;
    if action_type = 'assign_team' and (
      coalesce(item ->> 'team_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (
        select 1 from public.crm_teams t
        where t.organisation_id = new.organisation_id and t.id = (item ->> 'team_id')::uuid
      )
    ) then
      raise exception 'Assigned team must belong to this organisation' using errcode = '22023';
    end if;
    if action_type = 'send_notification' and nullif(item ->> 'user_id', '') is not null and (
      item ->> 'user_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (
        select 1 from public.organisation_memberships m
        where m.organisation_id = new.organisation_id and m.user_id = (item ->> 'user_id')::uuid
      )
    ) then
      raise exception 'Notification recipient must belong to this organisation' using errcode = '22023';
    end if;
    if action_type = 'update_stage' and (
      coalesce(item ->> 'stage_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (
        select 1 from public.crm_pipeline_stages s
        where s.organisation_id = new.organisation_id and s.id = (item ->> 'stage_id')::uuid
      )
    ) then
      raise exception 'Selected stage must belong to this organisation' using errcode = '22023';
    end if;
    if action_type in ('create_task','create_reminder')
      and coalesce(item ->> 'due_in_days', '1') !~ '^[0-9]{1,3}$' then
      raise exception 'Due days must be a whole number between 0 and 365' using errcode = '22023';
    end if;
    if action_type in ('create_task','create_reminder')
      and coalesce((item ->> 'due_in_days')::integer, 1) not between 0 and 365 then
      raise exception 'Due days must be between 0 and 365' using errcode = '22023';
    end if;
  end loop;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.crm_validate_automation_rule() from public, anon, authenticated;

create or replace function private.crm_dispatch_automation(
  target_organisation_id uuid,
  target_event text,
  target_type text,
  target_id uuid,
  before_data jsonb,
  after_data jsonb,
  target_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rule_row record;
  run_id uuid;
  condition_row jsonb;
  action_row jsonb;
  actual text;
  expected text;
  matches boolean;
  all_match boolean;
  recipient uuid;
  activity_kind text;
begin
  if pg_trigger_depth() > 1 then return; end if;
  for rule_row in
    select r.* from public.crm_automation_rules r
    where r.organisation_id = target_organisation_id
      and r.trigger_event = target_event
      and r.is_active
    order by r.created_at, r.id
  loop
    all_match := true;
    for condition_row in select value from jsonb_array_elements(rule_row.conditions) loop
      if condition_row ->> 'field' like 'custom_fields.%' then
        actual := after_data -> 'custom_fields' ->> split_part(condition_row ->> 'field', '.', 2);
      elsif condition_row ->> 'field' = 'amount' then
        actual := coalesce(after_data ->> 'amount', after_data ->> 'estimated_value', after_data ->> 'total_amount');
      elsif condition_row ->> 'field' = 'owner_id' then
        actual := coalesce(after_data ->> 'owner_id', after_data ->> 'assigned_to');
      elsif condition_row ->> 'field' = 'industry' and target_type = 'crm_opportunities' then
        select a.industry into actual
        from public.crm_opportunities o
        left join public.crm_accounts a on a.organisation_id = o.organisation_id and a.id = o.account_id
        where o.organisation_id = target_organisation_id and o.id = target_id;
      elsif condition_row ->> 'field' = 'stage_id' and target_type = 'crm_quotes' then
        select o.stage_id::text into actual
        from public.crm_quotes q
        join public.crm_opportunities o on o.organisation_id = q.organisation_id and o.id = q.opportunity_id
        where q.organisation_id = target_organisation_id and q.id = target_id;
      else
        actual := after_data ->> (condition_row ->> 'field');
      end if;
      expected := condition_row ->> 'value';
      matches := case condition_row ->> 'operator'
        when 'equals' then coalesce(lower(actual) = lower(expected), false)
        when 'not_equals' then coalesce(lower(actual) <> lower(expected), false)
        when 'contains' then coalesce(position(lower(expected) in lower(actual)) > 0, false)
        when 'greater_than' then case
          when coalesce(actual, '') ~ '^-?[0-9]+(\.[0-9]+)?$' and coalesce(expected, '') ~ '^-?[0-9]+(\.[0-9]+)?$'
            then actual::numeric > expected::numeric
          else false
        end
        when 'less_than' then case
          when coalesce(actual, '') ~ '^-?[0-9]+(\.[0-9]+)?$' and coalesce(expected, '') ~ '^-?[0-9]+(\.[0-9]+)?$'
            then actual::numeric < expected::numeric
          else false
        end
        else false
      end;
      if not matches then
        all_match := false;
        exit;
      end if;
    end loop;
    if not all_match then continue; end if;

    insert into public.crm_automation_runs(
      organisation_id, rule_id, trigger_event, subject_type, subject_id, event_key, event_data
    ) values (
      target_organisation_id, rule_row.id, target_event, target_type, target_id,
      target_key, coalesce(after_data, '{}'::jsonb)
    )
    on conflict (organisation_id, rule_id, event_key) do nothing
    returning id into run_id;
    if run_id is null then continue; end if;

    begin
      for action_row in select value from jsonb_array_elements(rule_row.actions) loop
        case action_row ->> 'type'
          when 'assign_employee' then
            recipient := nullif(action_row ->> 'user_id', '')::uuid;
            if recipient is null or not exists (
              select 1 from public.organisation_memberships m
              where m.organisation_id = target_organisation_id and m.user_id = recipient
            ) then
              raise exception 'Assigned employee is not a member of this organisation' using errcode = '22023';
            end if;
            if target_type = 'crm_leads' then
              update public.crm_leads set owner_id = recipient where organisation_id = target_organisation_id and id = target_id;
            elsif target_type = 'crm_opportunities' then
              update public.crm_opportunities set owner_id = recipient where organisation_id = target_organisation_id and id = target_id;
            elsif target_type = 'crm_tickets' then
              update public.crm_tickets set assigned_to = recipient where organisation_id = target_organisation_id and id = target_id;
            else
              raise exception 'Employee assignment is not supported for this record' using errcode = '22023';
            end if;
          when 'assign_team' then
            if target_type not in ('crm_leads','crm_opportunities') or not exists (
              select 1 from public.crm_teams t
              where t.organisation_id = target_organisation_id and t.id = nullif(action_row ->> 'team_id', '')::uuid
            ) then
              raise exception 'Team assignment needs a team in this organisation' using errcode = '22023';
            end if;
            if target_type = 'crm_leads' then
              update public.crm_leads set assigned_team_id = (action_row ->> 'team_id')::uuid
              where organisation_id = target_organisation_id and id = target_id;
            else
              update public.crm_opportunities set assigned_team_id = (action_row ->> 'team_id')::uuid
              where organisation_id = target_organisation_id and id = target_id;
            end if;
          when 'update_status' then
            if target_type = 'crm_leads' then
              if not exists (
                select 1 from public.crm_lead_statuses s
                where s.organisation_id = target_organisation_id
                  and s.status_key = action_row ->> 'value'
                  and s.is_active
              ) then
                raise exception 'Lead status is invalid or inactive for this organisation' using errcode = '23514';
              end if;
              update public.crm_leads set status = action_row ->> 'value'
              where organisation_id = target_organisation_id and id = target_id;
            elsif target_type = 'crm_tickets' then
              if coalesce(action_row ->> 'value', '') not in ('open','in_progress','waiting_customer','escalated','resolved','closed') then
                raise exception 'Ticket status is invalid for this organisation' using errcode = '23514';
              end if;
              update public.crm_tickets set status = action_row ->> 'value'
              where organisation_id = target_organisation_id and id = target_id;
            else
              raise exception 'Status update is not supported for this record' using errcode = '22023';
            end if;
          when 'update_stage' then
            if target_type <> 'crm_opportunities' or not exists (
              select 1 from public.crm_pipeline_stages s
              join public.crm_opportunities o on o.organisation_id = s.organisation_id and o.pipeline_id = s.pipeline_id
              where o.organisation_id = target_organisation_id
                and o.id = target_id
                and s.id = nullif(action_row ->> 'stage_id', '')::uuid
            ) then
              raise exception 'Stage must belong to this opportunity pipeline' using errcode = '22023';
            end if;
            update public.crm_opportunities set stage_id = (action_row ->> 'stage_id')::uuid
            where organisation_id = target_organisation_id and id = target_id;
          when 'add_tag' then
            if target_type <> 'crm_leads' then
              raise exception 'Tags are currently supported on leads only' using errcode = '22023';
            end if;
            update public.crm_leads
            set tags = array(select distinct unnest(tags || array[btrim(action_row ->> 'value')]))
            where organisation_id = target_organisation_id and id = target_id;
          when 'create_task','create_reminder','record_activity' then
            activity_kind := case
              when target_type = 'crm_activities'
                and nullif(after_data ->> 'lead_id', '') is null
                and nullif(after_data ->> 'contact_id', '') is null
                and nullif(after_data ->> 'account_id', '') is null
                and nullif(after_data ->> 'opportunity_id', '') is null then 'other'
              else case action_row ->> 'type'
                when 'create_task' then 'task'
                when 'create_reminder' then 'reminder'
                else 'note'
              end
            end;
            insert into public.crm_activities(
              organisation_id, activity_type, subject, body, due_at, assigned_to,
              lead_id, contact_id, account_id, opportunity_id, created_by
            )
            values (
              target_organisation_id,
              activity_kind,
              btrim(action_row ->> 'subject'),
              coalesce(action_row ->> 'body', ''),
              case
                when action_row ->> 'type' in ('create_task','create_reminder')
                  then now() + make_interval(days => least(greatest(coalesce((action_row ->> 'due_in_days')::integer, 1), 0), 365))
                else null
              end,
              coalesce(nullif(action_row ->> 'user_id', '')::uuid, nullif(after_data ->> 'owner_id', '')::uuid),
              case when target_type = 'crm_leads' then target_id else nullif(after_data ->> 'lead_id', '')::uuid end,
              nullif(after_data ->> 'contact_id', '')::uuid,
              nullif(after_data ->> 'account_id', '')::uuid,
              case when target_type = 'crm_opportunities' then target_id else nullif(after_data ->> 'opportunity_id', '')::uuid end,
              coalesce(nullif(after_data ->> 'created_by', '')::uuid, nullif(after_data ->> 'owner_id', '')::uuid)
            );
          when 'send_notification' then
            recipient := coalesce(
              nullif(action_row ->> 'user_id', '')::uuid,
              nullif(after_data ->> 'owner_id', '')::uuid,
              nullif(after_data ->> 'assigned_to', '')::uuid,
              nullif(after_data ->> 'created_by', '')::uuid
            );
            if recipient is not null and exists (
              select 1 from public.organisation_memberships m
              where m.organisation_id = target_organisation_id and m.user_id = recipient
            ) then
              insert into public.crm_notifications(
                organisation_id, recipient_user_id, notification_type, title, body, subject_type, subject_id
              )
              values (
                target_organisation_id,
                recipient,
                'automation.' || target_event,
                left(coalesce(action_row ->> 'subject', rule_row.name), 180),
                left(coalesce(action_row ->> 'body', 'Automation rule executed.'), 1000),
                target_type,
                target_id
              );
            end if;
          else
            raise exception 'Unsupported automation action' using errcode = '22023';
        end case;
      end loop;
      update public.crm_automation_runs set status = 'succeeded', completed_at = now() where id = run_id;
    exception when others then
      update public.crm_automation_runs
      set status = 'failed', error_message = left(sqlerrm, 1000), completed_at = now()
      where id = run_id;
    end;
  end loop;
end;
$$;
revoke all on function private.crm_dispatch_automation(uuid,text,text,uuid,jsonb,jsonb,text) from public, anon, authenticated;

-- ============================================================================
-- 3. Tenant ownership immutability, campaign edit safety, territory active check, storage path hardening
-- ============================================================================

create or replace function private.crm_touch_and_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
  org uuid;
  actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) ->> 'organisation_id') is distinct from (to_jsonb(old) ->> 'organisation_id') then
      raise exception 'Organisation ownership cannot be changed' using errcode = '42501';
    end if;
    if to_jsonb(old) ? 'created_by'
      and (to_jsonb(new) ->> 'created_by') is distinct from (to_jsonb(old) ->> 'created_by') then
      raise exception 'Record creator cannot be changed' using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;
  if tg_op = 'DELETE' then
    rid := old.id;
    org := old.organisation_id;
  else
    rid := new.id;
    org := new.organisation_id;
  end if;
  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values (org, actor, 'crm.' || lower(tg_table_name) || '.' || lower(tg_op), tg_table_name, rid);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.crm_touch_and_audit() from public, anon, authenticated;

create or replace function private.crm_validate_lead_campaign_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.campaign_id is not null
    and (tg_op = 'INSERT' or new.campaign_id is distinct from old.campaign_id)
    and not private.has_crm_permission(new.organisation_id, 'campaigns.view_all') then
    raise exception 'Campaign access is required to attribute a lead to that campaign' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.crm_validate_lead_campaign_access() from public, anon, authenticated;

create or replace function private.crm_apply_territory_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_id uuid;
  row_data jsonb;
  old_data jsonb;
  territory_id uuid;
  assigned_team_id uuid;
  force_match boolean;
  explicit_territory boolean;
begin
  org_id := (to_jsonb(new) ->> 'organisation_id')::uuid;
  row_data := to_jsonb(new) || jsonb_build_object('_table', tg_table_name);
  if tg_op = 'UPDATE' then old_data := to_jsonb(old); end if;
  force_match := tg_op = 'INSERT' or (tg_op = 'UPDATE' and (
    row_data ->> 'country' is distinct from old_data ->> 'country'
    or row_data ->> 'state' is distinct from old_data ->> 'state'
    or row_data ->> 'city' is distinct from old_data ->> 'city'
    or row_data ->> 'industry' is distinct from old_data ->> 'industry'
    or row_data ->> 'company_size' is distinct from old_data ->> 'company_size'
  ));
  explicit_territory := (tg_op = 'INSERT' and nullif(row_data ->> 'territory_id', '') is not null)
    or (tg_op = 'UPDATE' and row_data ->> 'territory_id' is distinct from old_data ->> 'territory_id');

  if explicit_territory then
    territory_id := nullif(row_data ->> 'territory_id', '')::uuid;
    if territory_id is not null and not exists (
      select 1 from public.crm_territories t
      where t.organisation_id = org_id and t.id = territory_id and t.is_active
    ) then
      raise exception 'Choose an active sales territory for this organisation' using errcode = '23514';
    end if;
  elsif force_match and nullif(row_data ->> 'account_id', '') is null then
    territory_id := private.crm_territory_for_record(org_id, row_data);
  elsif nullif(row_data ->> 'account_id', '') is not null then
    territory_id := private.crm_territory_for_record(org_id, row_data);
  else
    territory_id := nullif(row_data ->> 'territory_id', '')::uuid;
  end if;

  assigned_team_id := nullif(row_data ->> 'assigned_team_id', '')::uuid;
  if territory_id is not null then
    select t.team_id into assigned_team_id
    from public.crm_territories t
    where t.organisation_id = org_id and t.id = territory_id;
  elsif tg_op = 'UPDATE' and old_data ->> 'territory_id' is not null and row_data ->> 'territory_id' is null then
    assigned_team_id := null;
  end if;
  new := jsonb_populate_record(new, jsonb_build_object('territory_id', territory_id, 'assigned_team_id', assigned_team_id));
  return new;
end;
$$;
revoke all on function private.crm_apply_territory_assignment() from public, anon, authenticated;

create or replace function private.crm_storage_record_access(object_name text, require_edit boolean default false)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  folders text[];
  organisation_id uuid;
  record_id uuid;
  file_segment text;
begin
  if object_name is null
    or position('..' in object_name) > 0
    or position(chr(92) in object_name) > 0 then
    return false;
  end if;
  folders := storage.foldername(object_name);
  file_segment := btrim(split_part(object_name, '/', 4));
  if coalesce(array_length(folders, 1), 0) <> 3
    or file_segment = ''
    or split_part(object_name, '/', 5) <> ''
    or folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or folders[3] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  organisation_id := folders[1]::uuid;
  record_id := folders[3]::uuid;
  return private.crm_can_access_record(organisation_id, folders[2], record_id, require_edit);
end;
$$;
revoke all on function private.crm_storage_record_access(text, boolean) from public, anon;
grant execute on function private.crm_storage_record_access(text, boolean) to authenticated;

create or replace function private.crm_validate_attachment_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  object_metadata jsonb;
  object_size bigint;
  object_mime text;
begin
  if new.storage_path !~ ('^' || new.organisation_id::text || '/' || new.record_type || '/' || new.record_id::text || '/[^/]+$')
    or position('..' in new.storage_path) > 0
    or position(chr(92) in new.storage_path) > 0
    or new.content_type not in (
      'application/pdf','image/jpeg','image/png','text/plain','application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    or position('/' in new.file_name) > 0
    or position(chr(92) in new.file_name) > 0 then
    raise exception 'Attachment path, filename or content type is invalid' using errcode = '22023';
  end if;
  select o.metadata into object_metadata from storage.objects o
  where o.bucket_id = 'crm-attachments' and o.name = new.storage_path;
  if not found then
    raise exception 'Upload the attachment before creating its CRM record' using errcode = '23503';
  end if;
  object_size := nullif(object_metadata ->> 'size', '')::bigint;
  object_mime := object_metadata ->> 'mimetype';
  if object_size is distinct from new.file_size_bytes or object_mime is distinct from new.content_type then
    raise exception 'Attachment metadata must match the stored object' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.crm_validate_attachment_metadata() from public, anon, authenticated;

-- ============================================================================
-- 6. Lead conversion compatibility when lead custom fields differ from contacts
-- ============================================================================

create or replace function public.crm_convert_lead(
  target_lead_id uuid,
  account_name text,
  opportunity_title text,
  opportunity_amount numeric,
  opportunity_currency text default 'INR',
  opportunity_close_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.crm_leads;
  pipeline uuid;
  stage uuid;
  account uuid;
  contact uuid;
  opportunity uuid;
  contact_custom_fields jsonb;
begin
  select * into l from public.crm_leads
  where id = target_lead_id
    and private.is_organisation_member(organisation_id)
  for update;
  if not found then
    raise exception 'Lead not found in an accessible organisation' using errcode = '42501';
  end if;
  if not private.has_crm_permission(l.organisation_id, 'leads.convert') then
    raise exception 'CRM permission to convert leads required' using errcode = '42501';
  end if;
  if l.status = 'converted' or l.converted_contact_id is not null then
    raise exception 'Lead was already converted' using errcode = '23505';
  end if;
  if l.status = 'disqualified' then
    raise exception 'Disqualified leads cannot be converted' using errcode = '22023';
  end if;
  if not (
    private.has_crm_permission(l.organisation_id, 'leads.edit_all')
    or (
      private.has_crm_permission(l.organisation_id, 'leads.edit_own')
      and (
        l.owner_id = auth.uid()
        or l.created_by = auth.uid()
        or private.crm_user_is_team_member(l.organisation_id, l.assigned_team_id)
      )
    )
  ) then
    raise exception 'CRM permission to convert this lead required' using errcode = '42501';
  end if;
  if char_length(btrim(opportunity_title)) not between 2 and 180
    or opportunity_amount is null
    or opportunity_amount < 0
    or opportunity_amount::text in ('NaN', 'Infinity', '-Infinity')
    or opportunity_currency !~ '^[A-Z]{3}$' then
    raise exception 'Invalid opportunity details' using errcode = '22023';
  end if;

  select id into pipeline from public.crm_pipelines
  where organisation_id = l.organisation_id and is_default;
  select id into stage from public.crm_pipeline_stages
  where organisation_id = l.organisation_id and pipeline_id = pipeline
  order by position
  limit 1;
  if pipeline is null or stage is null then
    raise exception 'No sales pipeline is configured' using errcode = '55000';
  end if;

  if nullif(btrim(account_name), '') is not null then
    insert into public.crm_accounts(
      organisation_id, name, website, industry, company_size,
      country, state, city, address, owner_id, created_by
    ) values (
      l.organisation_id, btrim(account_name), l.website, l.industry, l.company_size,
      l.country, l.state, l.city, l.address, coalesce(l.owner_id, auth.uid()), auth.uid()
    ) returning id into account;
  end if;

  select coalesce(jsonb_object_agg(kv.key, kv.value), '{}'::jsonb)
  into contact_custom_fields
  from jsonb_each(coalesce(l.custom_fields, '{}'::jsonb)) kv
  where exists (
    select 1
    from public.crm_custom_field_definitions d
    where d.organisation_id = l.organisation_id
      and d.entity_type = 'contact'
      and d.field_key = kv.key
      and d.is_active
  );

  insert into public.crm_contacts(
    organisation_id, account_id, first_name, last_name, job_title, email, phone, alternate_phone,
    country, state, city, address, tags, custom_fields, notes, owner_id, created_by
  ) values (
    l.organisation_id, account, l.first_name, l.last_name, l.job_title, l.email, l.phone, l.alternate_phone,
    l.country, l.state, l.city, l.address, l.tags, contact_custom_fields, l.notes,
    coalesce(l.owner_id, auth.uid()), auth.uid()
  ) returning id into contact;

  insert into public.crm_opportunities(
    organisation_id, pipeline_id, stage_id, account_id, contact_id, title,
    amount, currency, expected_close_date, owner_id, assigned_team_id, source, created_by
  ) values (
    l.organisation_id, pipeline, stage, account, contact, btrim(opportunity_title),
    opportunity_amount, opportunity_currency, opportunity_close_date,
    coalesce(l.owner_id, auth.uid()), l.assigned_team_id, l.source, auth.uid()
  ) returning id into opportunity;

  update public.crm_leads
  set
    status = 'converted',
    converted_contact_id = contact,
    converted_account_id = account,
    converted_opportunity_id = opportunity,
    updated_at = now()
  where id = l.id;

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    l.organisation_id,
    auth.uid(),
    'crm.lead.converted',
    'crm_lead',
    l.id,
    jsonb_build_object('contact_id', contact, 'account_id', account, 'opportunity_id', opportunity)
  );

  return jsonb_build_object(
    'contact_id', contact,
    'account_id', account,
    'opportunity_id', opportunity
  );
end;
$$;
revoke all on function public.crm_convert_lead(uuid, text, text, numeric, text, date) from public, anon;
grant execute on function public.crm_convert_lead(uuid, text, text, numeric, text, date) to authenticated;

-- ============================================================================
-- 7. Service-role batch runner for scheduled overdue CRM automations
-- ============================================================================

create or replace function public.crm_process_all_overdue_automations()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_row record;
  org_count integer := 0;
  dispatched_count integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the trusted scheduler service can run batch overdue automations' using errcode = '42501';
  end if;

  for org_row in
    select distinct r.organisation_id
    from public.crm_automation_rules r
    where r.is_active
      and r.trigger_event = 'task.overdue'
      and exists (
        select 1
        from public.crm_activities a
        where a.organisation_id = r.organisation_id
          and a.activity_type in ('task', 'reminder')
          and a.completed_at is null
          and a.due_at < now()
      )
    order by r.organisation_id
  loop
    dispatched_count := dispatched_count + public.crm_process_overdue_automations(org_row.organisation_id);
    org_count := org_count + 1;
  end loop;

  return jsonb_build_object(
    'organisations_processed', org_count,
    'tasks_dispatched', dispatched_count
  );
end;
$$;
revoke all on function public.crm_process_all_overdue_automations() from public, anon, authenticated;
grant execute on function public.crm_process_all_overdue_automations() to service_role;
