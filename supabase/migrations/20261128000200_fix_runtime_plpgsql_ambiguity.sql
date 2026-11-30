-- Fix PL/pgSQL column/variable ambiguity discovered during live PostgreSQL 17 pgTAP execution
-- and clean up pipeline stage array initialization lint.

create or replace function private.crm_validate_team_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_team_id uuid;
  v_old_team_id uuid;
  v_record_id uuid;
  v_territory_id uuid;
  v_expected_territory uuid;
begin
  v_org_id := (to_jsonb(new) ->> 'organisation_id')::uuid;
  v_record_id := (to_jsonb(new) ->> 'id')::uuid;
  v_team_id := nullif(to_jsonb(new) ->> 'assigned_team_id', '')::uuid;
  v_territory_id := nullif(to_jsonb(new) ->> 'territory_id', '')::uuid;
  if tg_op = 'UPDATE' then
    v_old_team_id := nullif(to_jsonb(old) ->> 'assigned_team_id', '')::uuid;
  end if;
  if v_territory_id is not null then
    v_expected_territory := private.crm_territory_for_record(
      v_org_id,
      to_jsonb(new) || jsonb_build_object('_table', tg_table_name)
    );
  end if;
  if v_team_id is not null
    and (tg_op = 'INSERT' or v_team_id is distinct from v_old_team_id)
    and not private.has_crm_permission(v_org_id, 'leads.assign')
    and not private.crm_user_is_team_member(v_org_id, v_team_id)
    and not (
      v_expected_territory = v_territory_id
      and exists (
        select 1
        from public.crm_territories t
        where t.organisation_id = v_org_id
          and t.id = v_territory_id
          and t.team_id = v_team_id
      )
    )
    and not exists (
      select 1
      from public.crm_automation_runs r
      where r.organisation_id = v_org_id
        and r.subject_type = tg_table_name
        and r.subject_id = v_record_id
        and r.status = 'running'
    ) then
    raise exception 'CRM permission to assign records to a team is required' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.crm_validate_team_assignment() from public, anon, authenticated;

create or replace function public.save_crm_pipeline_stages(
  target_organisation_id uuid,
  target_pipeline_id uuid,
  stage_config jsonb,
  pipeline_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  item_id uuid;
  item_name text;
  item_position integer := 0;
  offset_position integer;
  probability_value integer;
  won_value boolean;
  lost_value boolean;
  new_ids uuid[] := array[]::uuid[];
  final_stages jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not private.has_crm_permission(target_organisation_id, 'pipelines.manage') then
    raise exception 'Pipeline management permission required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.crm_pipelines
    where id = target_pipeline_id and organisation_id = target_organisation_id
  ) then
    raise exception 'Pipeline not found' using errcode = '42501';
  end if;
  if pipeline_name is not null then
    if char_length(btrim(pipeline_name)) not between 2 and 80 then
      raise exception 'Pipeline name must be 2-80 characters' using errcode = '22023';
    end if;
    update public.crm_pipelines set name = btrim(pipeline_name)
    where id = target_pipeline_id and organisation_id = target_organisation_id;
  end if;
  if stage_config is null
    or jsonb_typeof(stage_config) is distinct from 'array'
    or jsonb_array_length(stage_config) not between 2 and 12 then
    raise exception 'A pipeline must have 2-12 stages' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(stage_config) as cfg(value)
    where jsonb_typeof(cfg.value) is distinct from 'object'
      or jsonb_typeof(cfg.value -> 'name') is distinct from 'string'
      or char_length(btrim(cfg.value ->> 'name')) not between 2 and 80
      or jsonb_typeof(cfg.value -> 'probability') is distinct from 'number'
      or (cfg.value ->> 'probability')::numeric not between 0 and 100
      or (cfg.value ->> 'probability')::numeric <> trunc((cfg.value ->> 'probability')::numeric)
      or (cfg.value ? 'id' and jsonb_typeof(cfg.value -> 'id') is distinct from 'string')
      or (cfg.value ? 'is_won' and jsonb_typeof(cfg.value -> 'is_won') is distinct from 'boolean')
      or (cfg.value ? 'is_lost' and jsonb_typeof(cfg.value -> 'is_lost') is distinct from 'boolean')
  ) then
    raise exception 'Every stage needs a name and probability from 0 to 100' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(stage_config) cfg(value) where coalesce((cfg.value ->> 'is_won')::boolean, false)) <> 1
    or (select count(*) from jsonb_array_elements(stage_config) cfg(value) where coalesce((cfg.value ->> 'is_lost')::boolean, false)) <> 1
    or exists (
      select 1 from jsonb_array_elements(stage_config) cfg(value)
      where coalesce((cfg.value ->> 'is_won')::boolean, false)
        and coalesce((cfg.value ->> 'is_lost')::boolean, false)
    ) then
    raise exception 'A pipeline must have exactly one won stage and one lost stage' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(stage_config) cfg(value)
    where cfg.value ? 'id'
      and not exists (
        select 1 from public.crm_pipeline_stages s
        where s.organisation_id = target_organisation_id
          and s.pipeline_id = target_pipeline_id
          and s.id = (cfg.value ->> 'id')::uuid
      )
  ) then
    raise exception 'A stage id does not belong to this pipeline' using errcode = '42501';
  end if;
  if exists (
    select 1 from (
      select lower(btrim(value ->> 'name')) as stage_name, count(*) as n
      from jsonb_array_elements(stage_config) cfg(value)
      group by lower(btrim(value ->> 'name'))
    ) names where n > 1
  ) then
    raise exception 'Stage names must be unique within a pipeline' using errcode = '22023';
  end if;
  if exists (
    select 1 from (
      select value ->> 'id' as stage_id, count(*) as n
      from jsonb_array_elements(stage_config) cfg(value)
      where value ? 'id'
      group by value ->> 'id'
    ) ids where n > 1
  ) then
    raise exception 'A stage can only appear once in the pipeline' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.crm_pipeline_stages s
    where s.organisation_id = target_organisation_id
      and s.pipeline_id = target_pipeline_id
      and not exists (
        select 1 from jsonb_array_elements(stage_config) cfg(value)
        where cfg.value ? 'id' and (cfg.value ->> 'id')::uuid = s.id
      )
      and (
        exists (select 1 from public.crm_opportunities o where o.organisation_id = s.organisation_id and o.stage_id = s.id)
        or exists (select 1 from public.crm_opportunity_stage_history h where h.organisation_id = s.organisation_id and (h.from_stage_id = s.id or h.to_stage_id = s.id))
      )
  ) then
    raise exception 'A stage with opportunity history cannot be removed' using errcode = '23503';
  end if;

  select coalesce(max(position), 0) + count(*) + 1 into offset_position
  from public.crm_pipeline_stages
  where organisation_id = target_organisation_id and pipeline_id = target_pipeline_id;

  update public.crm_pipeline_stages set position = position + offset_position
  where organisation_id = target_organisation_id and pipeline_id = target_pipeline_id;

  for item in select value from jsonb_array_elements(stage_config) loop
    item_name := btrim(item ->> 'name');
    probability_value := (item ->> 'probability')::integer;
    won_value := coalesce((item ->> 'is_won')::boolean, false);
    lost_value := coalesce((item ->> 'is_lost')::boolean, false);
    if item ? 'id' then
      item_id := (item ->> 'id')::uuid;
      update public.crm_pipeline_stages set name = '__editing__' || item_id::text
      where id = item_id and organisation_id = target_organisation_id;
      update public.crm_pipeline_stages
      set name = item_name, position = item_position, probability = probability_value, is_won = won_value, is_lost = lost_value
      where id = item_id and organisation_id = target_organisation_id;
    else
      insert into public.crm_pipeline_stages(organisation_id, pipeline_id, name, position, probability, is_won, is_lost)
      values (target_organisation_id, target_pipeline_id, item_name, item_position, probability_value, won_value, lost_value)
      returning id into item_id;
    end if;
    new_ids := array_append(new_ids, item_id);
    final_stages := final_stages || jsonb_build_array(
      jsonb_build_object(
        'id', item_id,
        'name', item_name,
        'position', item_position,
        'probability', probability_value,
        'is_won', won_value,
        'is_lost', lost_value
      )
    );
    item_position := item_position + 1;
  end loop;

  delete from public.crm_pipeline_stages
  where organisation_id = target_organisation_id and pipeline_id = target_pipeline_id and not (id = any(new_ids));

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id, details)
  values (
    target_organisation_id,
    auth.uid(),
    'crm.pipeline.stages_updated',
    'crm_pipeline',
    target_pipeline_id,
    jsonb_build_object('stage_count', item_position)
  );
  return final_stages;
end;
$$;
revoke all on function public.save_crm_pipeline_stages(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.save_crm_pipeline_stages(uuid, uuid, jsonb, text) to authenticated;
