-- Make stage-specific opportunity requirements configurable and enforce them in PostgreSQL.
alter table public.crm_pipeline_stages
  add column required_fields text[] not null default '{}'
  check (required_fields <@ array[
    'title','amount','currency','expected_close_date','account_id','contact_id',
    'source','description','assigned_team_id','territory_id','owner_id'
  ]::text[]);

create or replace function private.crm_validate_opportunity_stage_requirements()
returns trigger language plpgsql security definer set search_path = '' as $$
declare required text[]; lost_stage boolean;
begin
  select s.required_fields,s.is_lost into required,lost_stage
  from public.crm_pipeline_stages s
  where s.organisation_id=new.organisation_id and s.id=new.stage_id
  for share;
  if not found then raise exception 'Opportunity stage is unavailable' using errcode='23503'; end if;
  if ('expected_close_date'=any(required) and new.expected_close_date is null)
    or ('account_id'=any(required) and new.account_id is null)
    or ('contact_id'=any(required) and new.contact_id is null)
    or ('source'=any(required) and nullif(btrim(new.source),'') is null)
    or ('description'=any(required) and nullif(btrim(new.description),'') is null)
    or ('assigned_team_id'=any(required) and new.assigned_team_id is null)
    or ('territory_id'=any(required) and new.territory_id is null)
    or ('owner_id'=any(required) and new.owner_id is null)
    or (lost_stage and nullif(btrim(new.loss_reason),'') is null) then
    raise exception 'This opportunity is missing a field required by its pipeline stage' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function private.crm_validate_opportunity_stage_requirements() from public,anon,authenticated;
create trigger crm_opportunities_validate_stage_requirements
  before insert or update of stage_id,expected_close_date,account_id,contact_id,source,description,assigned_team_id,territory_id,owner_id,loss_reason
  on public.crm_opportunities for each row execute function private.crm_validate_opportunity_stage_requirements();

create or replace function public.set_crm_pipeline_stage_requirements(
  target_organisation_id uuid, target_pipeline_id uuid, stage_config jsonb
)
returns void language plpgsql security definer set search_path = '' as $$
declare item jsonb; existing_count integer; provided_count integer;
begin
  if auth.uid() is null or not private.has_crm_permission(target_organisation_id,'pipelines.manage') then
    raise exception 'Pipeline management permission required' using errcode='42501';
  end if;
  if not exists(select 1 from public.crm_pipelines where id=target_pipeline_id and organisation_id=target_organisation_id) then
    raise exception 'Pipeline not found' using errcode='42501';
  end if;
  if jsonb_typeof(stage_config) is distinct from 'array' or jsonb_array_length(stage_config) not between 2 and 12 then
    raise exception 'Provide requirements for every pipeline stage' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(stage_config) cfg(value)
      where jsonb_typeof(cfg.value) is distinct from 'object'
        or jsonb_typeof(cfg.value->'stage_id') is distinct from 'string'
        or jsonb_typeof(cfg.value->'required_fields') is distinct from 'array'
        or exists(select 1 from jsonb_array_elements_text(cfg.value->'required_fields') f(value)
          where f.value not in ('title','amount','currency','expected_close_date','account_id','contact_id','source','description','assigned_team_id','territory_id','owner_id')))
    or exists(select 1 from (select value->>'stage_id' id,count(*) n from jsonb_array_elements(stage_config) cfg(value) group by value->>'stage_id') ids where n>1) then
    raise exception 'Stage requirements contain an invalid or duplicate value' using errcode='22023';
  end if;
  select count(*) into existing_count from public.crm_pipeline_stages where organisation_id=target_organisation_id and pipeline_id=target_pipeline_id;
  select count(*) into provided_count from jsonb_array_elements(stage_config);
  if existing_count<>provided_count or exists(select 1 from public.crm_pipeline_stages s
      where s.organisation_id=target_organisation_id and s.pipeline_id=target_pipeline_id
        and not exists(select 1 from jsonb_array_elements(stage_config) cfg(value) where (cfg.value->>'stage_id')::uuid=s.id)) then
    raise exception 'Requirements must include each stage in this pipeline exactly once' using errcode='22023';
  end if;
  perform 1 from public.crm_pipeline_stages s
    where s.organisation_id=target_organisation_id and s.pipeline_id=target_pipeline_id
    order by s.id for update;
  for item in select value from jsonb_array_elements(stage_config) loop
    if exists(select 1 from public.crm_opportunities o
      cross join lateral jsonb_array_elements_text(item->'required_fields') f(value)
      where o.organisation_id=target_organisation_id and o.stage_id=(item->>'stage_id')::uuid
        and case f.value
          when 'expected_close_date' then o.expected_close_date is null
          when 'account_id' then o.account_id is null
          when 'contact_id' then o.contact_id is null
          when 'source' then nullif(btrim(o.source),'') is null
          when 'description' then nullif(btrim(o.description),'') is null
          when 'assigned_team_id' then o.assigned_team_id is null
          when 'territory_id' then o.territory_id is null
          when 'owner_id' then o.owner_id is null
          else false
        end) then
      raise exception 'Existing opportunities in a stage must satisfy the new required fields first' using errcode='23514';
    end if;
    update public.crm_pipeline_stages set required_fields=array(select jsonb_array_elements_text(item->'required_fields'))
      where organisation_id=target_organisation_id and pipeline_id=target_pipeline_id and id=(item->>'stage_id')::uuid;
  end loop;
  insert into public.audit_log(organisation_id,actor_user_id,event_type,subject_type,subject_id,details)
  values(target_organisation_id,auth.uid(),'crm.pipeline.requirements_updated','crm_pipeline',target_pipeline_id,
    jsonb_build_object('stage_count',provided_count));
end $$;
revoke all on function public.set_crm_pipeline_stage_requirements(uuid,uuid,jsonb) from public,anon;
grant execute on function public.set_crm_pipeline_stage_requirements(uuid,uuid,jsonb) to authenticated;

create or replace function public.save_crm_pipeline_configuration(
  target_organisation_id uuid, target_pipeline_id uuid, stage_config jsonb, pipeline_name text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved_stages jsonb; requirements jsonb;
begin
  saved_stages:=public.save_crm_pipeline_stages(target_organisation_id,target_pipeline_id,stage_config,pipeline_name);
  select jsonb_agg(jsonb_build_object(
      'stage_id',saved.value->>'id',
      'required_fields',coalesce(config.value->'required_fields','[]'::jsonb)
    ) order by saved.ordinality)
    into requirements
  from jsonb_array_elements(saved_stages) with ordinality as saved(value,ordinality)
  join jsonb_array_elements(stage_config) with ordinality as config(value,ordinality)
    using (ordinality);
  perform public.set_crm_pipeline_stage_requirements(target_organisation_id,target_pipeline_id,requirements);
  return saved_stages;
end $$;
revoke all on function public.save_crm_pipeline_configuration(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.save_crm_pipeline_configuration(uuid,uuid,jsonb,text) to authenticated;
