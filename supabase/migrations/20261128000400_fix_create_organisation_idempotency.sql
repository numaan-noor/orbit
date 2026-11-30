-- Make public.create_organisation idempotent alongside organisations_provision_crm trigger.
create or replace function public.create_organisation(
  organisation_name text,
  organisation_slug text
)
returns public.organisations
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  created_organisation public.organisations;
  normalized_slug text := lower(btrim(organisation_slug));
  app_id uuid;
  default_pipeline_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if char_length(btrim(organisation_name)) not between 2 and 120 then
    raise exception 'Organisation name must be between 2 and 120 characters' using errcode = '22023';
  end if;
  if char_length(normalized_slug) not between 2 and 60
    or normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Invalid organisation URL name' using errcode = '22023';
  end if;

  insert into public.organisations(name, slug, created_by)
  values (btrim(organisation_name), normalized_slug, current_user_id)
  returning * into created_organisation;

  insert into public.organisation_memberships(organisation_id, user_id, role)
  values (created_organisation.id, current_user_id, 'owner')
  on conflict (organisation_id, user_id) do nothing;

  insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
  values (
    created_organisation.id,
    current_user_id,
    'organisation.created',
    'organisation',
    created_organisation.id
  );

  for app_id in
    select id from public.applications where slug in ('travel', 'crm') and is_available
  loop
    insert into public.organisation_applications(organisation_id, application_id, activated_by)
    values (created_organisation.id, app_id, current_user_id)
    on conflict (organisation_id, application_id) do nothing;

    if found then
      insert into public.audit_log(organisation_id, actor_user_id, event_type, subject_type, subject_id)
      values (
        created_organisation.id,
        current_user_id,
        'application.activated',
        'application',
        app_id
      );
    end if;
  end loop;

  insert into public.crm_pipelines(organisation_id, name, is_default)
  values (created_organisation.id, 'Sales pipeline', true)
  on conflict (organisation_id, name) do update set is_default = true
  returning id into default_pipeline_id;

  insert into public.crm_pipeline_stages(
    organisation_id, pipeline_id, name, position, probability, is_won, is_lost
  )
  values
    (created_organisation.id, default_pipeline_id, 'New', 0, 10, false, false),
    (created_organisation.id, default_pipeline_id, 'Qualification', 1, 20, false, false),
    (created_organisation.id, default_pipeline_id, 'Needs Analysis', 2, 35, false, false),
    (created_organisation.id, default_pipeline_id, 'Proposal', 3, 55, false, false),
    (created_organisation.id, default_pipeline_id, 'Negotiation', 4, 75, false, false),
    (created_organisation.id, default_pipeline_id, 'Won', 5, 100, true, false),
    (created_organisation.id, default_pipeline_id, 'Lost', 6, 0, false, true)
  on conflict (pipeline_id, position) do nothing;

  return created_organisation;
end;
$$;
revoke all on function public.create_organisation(text, text) from public, anon;
grant execute on function public.create_organisation(text, text) to authenticated;
